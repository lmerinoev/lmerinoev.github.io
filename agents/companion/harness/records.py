"""What the harness writes to disk: the side-effect ledger and the
trace. Both are JSONL files in the run directory, one event a line.
"""
import hashlib
import json
import os
import time

TRACE_KINDS = ("model", "tool", "policy", "stop")
TRACE_FIELDS = (
    "ts", "run_id", "step", "kind", "model", "input_tokens",
    "cached_tokens", "output_tokens", "cost", "latency_ms", "tool",
    "args_digest", "result_digest", "stop", "detail")


def digest(value):
    """A short stable fingerprint of any JSON-serialisable value."""
    blob = json.dumps(value, sort_keys=True, default=str)
    return hashlib.sha256(blob.encode()).hexdigest()[:12]


def scrub(text, names):
    """Replace the value of each named environment variable."""
    for name in names:
        if os.environ.get(name):
            text = text.replace(os.environ[name], f"[{name}]")
    return text


def emit(res, kind, **fields):
    """Append one event to the trace. Secrets never reach the file."""
    event = dict.fromkeys(TRACE_FIELDS)
    event.update(ts=round(time.time(), 3), run_id=res.run_id,
                 step=res.steps, kind=kind, model=res.model, **fields)
    for name, value in event.items():
        if isinstance(value, str):
            event[name] = scrub(value, res.redact)
    with (res.run_dir / "trace.jsonl").open("a") as out:
        out.write(json.dumps(event) + "\n")


# The ambiguous timeout: when a call with a side effect times out,
# the caller cannot tell whether the effect happened. So the ledger
# records the intent before the call and the outcome after it. A
# retry with the same key then finds one of three states: absent
# (never started: run it), complete (do not run it again: return the
# recorded result) or pending (started, outcome unknown: say so).
def execute(tool, args, root, ledger, key):
    """Run a tool. A side effect happens at most once per key."""
    if not tool.writes:
        return tool.fn(root, **args)
    lines = ledger.read_text().splitlines() if ledger.exists() else []
    entries = [e for e in map(json.loads, lines) if e["key"] == key]
    if entries and entries[-1]["status"] == "complete":
        return entries[-1]["result"]
    if entries:
        return ("error: an earlier attempt at this call has an "
                "unknown outcome. Inspect the state, then decide.")
    record = {"key": key, "tool": tool.name, "args": digest(args)}
    with ledger.open("a") as out:
        out.write(json.dumps({**record, "status": "pending"}) + "\n")
        out.flush()
        result = tool.fn(root, **args)
        done = {**record, "status": "complete", "result": result}
        out.write(json.dumps(done) + "\n")
    return result
