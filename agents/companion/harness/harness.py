"""A minimal agent harness. Standard library only.

In reading order: the model interface, limits and policy, the policy
check, budgets, dispatch, and the loop. The tools and the argument
parser live in tools.py; the ledger and the trace in records.py.
"""
import tempfile
import time
import uuid
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

from records import digest, emit, execute, scrub
from tools import TOOLS, parse_args, tool_specs

STOP_REASONS = ("done", "step_cap", "token_cap", "cost_cap",
                "time_cap", "no_progress", "error")
SYSTEM = ("You resolve one issue in the repository in the working "
          "copy. Inspect files, edit them and run the tests with "
          "the tools. When the work is complete, reply with a short "
          "summary and no tool calls.")


@dataclass
class ToolCall:
    id: str
    name: str
    args: object  # a dict, or the raw JSON string the provider sent


@dataclass
class Usage:
    input: int = 0   # uncached input tokens
    cached: int = 0  # input tokens read from the provider's cache
    output: int = 0


@dataclass
class Reply:
    text: str = ""
    tool_calls: list = field(default_factory=list)
    usage: Usage = field(default_factory=Usage)


class Model(Protocol):
    id: str

    def complete(self, messages: list, tools: list) -> Reply: ...


@dataclass
class Limits:
    max_steps: int = 20          # one step is one model call
    max_tokens: int = 200_000    # input + cached + output, summed
    max_dollars: float = 1.0
    max_seconds: float = 300.0
    max_repeats: int = 3         # identical calls before no_progress
    prices: dict = field(default_factory=dict)  # $ per 1M tokens


@dataclass
class Policy:
    allow: tuple = (".",)          # roots a tool may touch
    read_only: tuple = ("tests",)  # roots a tool may not write to
    redact: tuple = ()  # names of env vars whose values are secret


@dataclass
class Result:
    """The state of one run. run() fills it in and returns it."""
    run_id: str
    model: str
    workdir: Path                # the working copy
    run_dir: Path                # holds trace.jsonl and ledger.jsonl
    redact: tuple = ()
    stop: str = ""               # one of STOP_REASONS
    text: str = ""               # the final answer, or the error
    steps: int = 0
    usage: Usage = field(default_factory=Usage)
    cost: float = 0.0
    seconds: float = 0.0
    bad_calls: int = 0           # malformed tool calls
    denials: int = 0             # calls refused by the policy
    messages: list = field(default_factory=list)
    started: float = field(default_factory=time.monotonic)
    seen: Counter = field(default_factory=Counter)


def check_policy(tool, args, root, policy):
    """Return None to allow the call, or the reason it is denied."""
    if "path" not in tool.params:
        return None
    path = args.get("path", ".")
    try:
        target = (root / path).resolve()  # follows .. and symlinks
    except (OSError, ValueError):
        return f"{path!r} is not a usable path"

    def inside(roots):
        return any(target.is_relative_to((root / r).resolve())
                   for r in roots)
    if not inside(policy.allow):
        return f"{path!r} is outside the working copy"
    if tool.writes and inside(policy.read_only):
        return f"{path!r} is read-only"
    return None


def cost(usage, prices):
    """Dollars for one model call. Prices are per million tokens."""
    return (usage.input * prices.get("input", 0)
            + usage.cached * prices.get("cached", 0)
            + usage.output * prices.get("output", 0)) / 1e6


def charge(res, usage, prices, began):
    """Add one model call to the running totals and trace it."""
    spent = cost(usage, prices)
    res.cost += spent
    res.usage.input += usage.input
    res.usage.cached += usage.cached
    res.usage.output += usage.output
    emit(res, "model", input_tokens=usage.input, cost=spent,
         cached_tokens=usage.cached, output_tokens=usage.output,
         latency_ms=round((time.monotonic() - began) * 1000))


def over_budget(res, limits):
    """Return the stop reason of the first exceeded cap, or None."""
    used = res.usage
    if res.steps >= limits.max_steps:
        return "step_cap"
    if used.input + used.cached + used.output >= limits.max_tokens:
        return "token_cap"
    if res.cost >= limits.max_dollars:
        return "cost_cap"
    if time.monotonic() - res.started >= limits.max_seconds:
        return "time_cap"
    return None


def stuck(res, call, tools, limit):
    """True when the same call with the same arguments has been made
    `limit` times. A write changes what a repeated read or test run
    can return, so it resets every count except its own."""
    key = digest([call.name, call.args])
    count = res.seen[key] + 1
    if call.name in tools and tools[call.name].writes:
        res.seen.clear()
    res.seen[key] = count
    return count >= limit


def dispatch(res, call, tools, policy):
    """Parse, check and execute one tool call. Never raises: every
    failure becomes the tool result that the model reads next."""
    args, error = parse_args(call, tools)
    if error:
        res.bad_calls += 1
        emit(res, "tool", tool=call.name, detail="bad call: " + error)
        return "error: " + error
    tool, info = tools[call.name], {"args_digest": digest(args)}
    denial = check_policy(tool, args, res.workdir, policy)
    if denial:
        res.denials += 1
        emit(res, "policy", tool=tool.name, detail=denial, **info)
        return "denied: " + denial
    began = time.monotonic()
    key = f"{res.run_id}:{res.steps}:{call.id}"
    try:
        result = execute(tool, args, res.workdir,
                         res.run_dir / "ledger.jsonl", key)
    except Exception as exc:
        result = f"error: {type(exc).__name__}: {exc}"
    result = scrub(result, res.redact)
    emit(res, "tool", tool=tool.name, result_digest=digest(result),
         latency_ms=round((time.monotonic() - began) * 1000), **info)
    return result


def finish(res, stop, text=""):
    """Record why the run stopped and return the result."""
    res.stop, res.text = stop, scrub(text, res.redact)
    res.seconds = time.monotonic() - res.started
    emit(res, "stop", stop=stop, cost=res.cost, detail=res.text[:200])
    return res


def begin(model, workdir, policy, run_dir, run_id):
    """Create the run directory and an empty result."""
    run_dir = Path(run_dir or tempfile.mkdtemp(prefix="run-"))
    run_dir.mkdir(parents=True, exist_ok=True)
    return Result(run_id or uuid.uuid4().hex[:12], model.id,
                  Path(workdir).resolve(), run_dir, policy.redact)


def verified(res, verify):
    """Run the done criterion, if there is one, and trace it."""
    ok, evidence = verify(res.workdir) if verify else (True, "")
    if verify:
        emit(res, "tool", tool="verify", detail="pass" if ok else
             "fail", result_digest=digest(evidence))
    return ok, evidence


def run(task, model, workdir, limits, *, policy=None, verify=None,
        tools=None, system=SYSTEM, run_dir=None, run_id=None):
    """The agent loop. Ask the model, run the tool calls it asks
    for, feed the results back; stop when it is done or a cap hits."""
    tools, policy = tools or TOOLS, policy or Policy()
    res = begin(model, workdir, policy, run_dir, run_id)
    messages = res.messages = [{"role": "system", "content": system},
                               {"role": "user", "content": task}]
    while True:
        stop = over_budget(res, limits)
        if stop:
            return finish(res, stop)
        res.steps += 1
        began = time.monotonic()
        try:
            reply = model.complete(messages, tool_specs(tools))
        except Exception as exc:
            return finish(res, "error", f"{type(exc).__name__}: {exc}")
        charge(res, reply.usage, limits.prices, began)
        messages.append({"role": "assistant", "content": reply.text,
                         "tool_calls": reply.tool_calls})
        if not reply.tool_calls:  # the model says it is done
            ok, evidence = verified(res, verify)
            if ok:
                return finish(res, "done", reply.text)
            messages.append({"role": "user", "content":
                             "Verification failed:\n" + evidence})
        for call in reply.tool_calls:
            if stuck(res, call, tools, limits.max_repeats):
                return finish(res, "no_progress", call.name)
            result = dispatch(res, call, tools, policy)
            messages.append({"role": "tool", "tool_call_id": call.id,
                             "name": call.name, "content": result})
