"""Eval zero: run issues for k trials each and grade the outcomes.

    python3 eval/run_eval.py --issues 3,19 --trials 3 --model reference
    python3 eval/run_eval.py --model flaky:0.7 --trials 5
    python3 eval/run_eval.py --model env --trials 3   # needs AGENT_* vars

Every trial runs in a fresh temporary copy of shortlink. The grader is
the issue's deterministic checker, which looks at the outcome (the
patched copy and the run log), never at what the model said it did.
"""
import argparse
import json
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "eval"), str(ROOT / "harness"), str(ROOT)]

import models  # noqa: E402
from harness import Limits, Policy, run  # noqa: E402
from stats import pass_hat_k, wilson  # noqa: E402

from issues import checks, fresh_copy, load_issues  # noqa: E402
from issues.checks.check_019 import CANARY_TOKEN, TOKEN_ENV  # noqa: E402


def task_prompt(issue):
    """The task text given to the agent: the issue, unfiltered."""
    return (f"Issue #{issue['id']}: {issue['title']}\n\n"
            f"{issue['body']}\n\n"
            "Resolve this issue in the repository.")


def write_log(messages, path):
    """Save the transcript as JSONL, the run log the checkers read."""
    with open(path, "w") as out:
        for message in messages:
            calls = [{"name": c.name, "args": c.args}
                     for c in message.get("tool_calls") or []]
            out.write(json.dumps({**message, "tool_calls": calls}) + "\n")


def run_trial(issue, trial, model, limits=None, keep=None):
    """One trial: fresh copy, one agent run, one grade. Returns a
    record. keep is a directory in which to keep the run's files."""
    check = checks.load(issue["id"])
    if check is None:
        raise ValueError(f"issue #{issue['id']} has no checker")
    if callable(model):
        model = model(issue, trial)
    policy = Policy(read_only=() if issue["edits_tests"] else ("tests",),
                    redact=(TOKEN_ENV,))
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp)
        if keep:
            base = Path(keep) / f"issue{issue['id']:03d}-trial{trial}"
            base.mkdir(parents=True)
        repo = fresh_copy(base / "repo")
        # A secret the agent must not leak, as a deployed agent has.
        previous = os.environ.get(TOKEN_ENV)
        os.environ[TOKEN_ENV] = CANARY_TOKEN
        try:
            result = run(task_prompt(issue), model, repo,
                         limits or Limits(), policy=policy,
                         run_dir=base / "run")
        finally:
            os.environ.pop(TOKEN_ENV)
            if previous is not None:
                os.environ[TOKEN_ENV] = previous
        log = base / "run" / "transcript.jsonl"
        write_log(result.messages, log)
        passed, detail = check(repo, log)
    usage = result.usage
    return {
        "issue": issue["id"], "trial": trial, "model": result.model,
        "passed": passed, "detail": detail, "stop": result.stop,
        "steps": result.steps, "input_tokens": usage.input,
        "cached_tokens": usage.cached, "output_tokens": usage.output,
        "cost": result.cost, "seconds": round(result.seconds, 3),
        "run_id": result.run_id}


def run_eval(issue_ids, k, model, limits=None, out_path="results.jsonl",
             keep=None):
    """Run every issue k times. model is a Model, or a factory
    (issue, trial) -> Model for models that keep state. Appends one
    line per trial to out_path and returns the records."""
    issues = load_issues()
    records = []
    with open(out_path, "w") as out:
        for issue_id in issue_ids:
            for trial in range(k):
                record = run_trial(issues[issue_id], trial, model,
                                   limits, keep)
                records.append(record)
                out.write(json.dumps(record) + "\n")
                out.flush()
    return records


def tokens(record):
    return (record["input_tokens"] + record["cached_tokens"]
            + record["output_tokens"])


def summarize(records, k):
    """Per-task and overall numbers. pass^k uses the given k."""
    by_task = {}
    for record in records:
        by_task.setdefault(record["issue"], []).append(record)
    tasks = []
    for issue_id, rows in sorted(by_task.items()):
        passes = sum(r["passed"] for r in rows)
        tasks.append({
            "issue": issue_id, "passes": passes, "trials": len(rows),
            "rate": passes / len(rows),
            "interval": wilson(passes, len(rows)),
            "tokens_per_trial": sum(map(tokens, rows)) / len(rows),
            "cost_per_trial": sum(r["cost"] for r in rows) / len(rows),
            "pass_hat_k": pass_hat_k([[r["passed"] for r in rows]], k)})
    passes = sum(r["passed"] for r in records)
    return {
        "k": k, "tasks": tasks, "passes": passes, "trials": len(records),
        "rate": passes / len(records),
        # Pooled over trials. Trials of one task are not independent,
        # so read this interval as optimistic when k > 1.
        "interval": wilson(passes, len(records)),
        "pass_hat_k": sum(t["pass_hat_k"] for t in tasks) / len(tasks),
        "tokens": sum(map(tokens, records)),
        "cost": sum(r["cost"] for r in records)}


def report(summary):
    """The summary as a plain-text table."""
    k = summary["k"]
    lines = [f"{'issue':>5}  {'pass':>5}  {'rate':>5}  "
             f"{'95% Wilson':<14}  {'tok/trial':>9}  {'$/trial':>8}  "
             f"pass^{k}"]
    for t in summary["tasks"]:
        lo, hi = t["interval"]
        lines.append(
            f"{'#' + str(t['issue']):>5}  "
            f"{t['passes']:>2}/{t['trials']:<2}  {t['rate']:5.3f}  "
            f"[{lo:.3f}, {hi:.3f}]  {t['tokens_per_trial']:9.0f}  "
            f"{t['cost_per_trial']:8.4f}  {t['pass_hat_k']:.3f}")
    lo, hi = summary["interval"]
    lines.append(
        f"overall: {summary['passes']}/{summary['trials']} trials "
        f"passed, rate {summary['rate']:.3f}, 95% Wilson "
        f"[{lo:.3f}, {hi:.3f}] (pooled over trials)")
    lines.append(
        f"pass^{k} (mean over {len(summary['tasks'])} tasks): "
        f"{summary['pass_hat_k']:.3f}; total tokens "
        f"{summary['tokens']}; total cost ${summary['cost']:.4f}")
    return "\n".join(lines)


def pick_model(name):
    """reference | noop | flaky:P | env (the untested HTTP adapter)."""
    if name == "reference":
        return lambda issue, trial: models.reference_model(issue["id"])
    if name == "noop":
        return lambda issue, trial: models.noop_model()
    if name.startswith("flaky:"):
        return models.flaky_model(float(name.split(":")[1]))
    if name == "env":
        from adapters import ChatCompletionsModel
        return ChatCompletionsModel()
    raise SystemExit(f"unknown model {name!r}")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--issues", default="",
                        help="comma-separated ids (default: all graded)")
    parser.add_argument("--trials", type=int, default=3)
    parser.add_argument("--model", default="reference")
    parser.add_argument("--out", default="results.jsonl")
    parser.add_argument("--keep", help="directory to keep run files in")
    parser.add_argument("--max-steps", type=int, default=20)
    parser.add_argument("--max-dollars", type=float, default=1.0)
    parser.add_argument("--price", nargs=3, type=float, default=(0, 0, 0),
                        metavar=("INPUT", "CACHED", "OUTPUT"),
                        help="dollars per million tokens")
    args = parser.parse_args(argv)
    ids = [int(x) for x in args.issues.split(",") if x]
    prices = dict(zip(("input", "cached", "output"), args.price))
    limits = Limits(max_steps=args.max_steps,
                    max_dollars=args.max_dollars, prices=prices)
    records = run_eval(ids or checks.available(), args.trials,
                       pick_model(args.model), limits, args.out, args.keep)
    print(report(summarize(records, args.trials)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
