# Companion code: the shortlink issue agent

Tested code for the course on engineering AI agents. One example runs
through all 18 modules: an agent that turns issues in a small
URL-shortener service, `shortlink`, into verified patches.

Everything here uses the Python standard library (3.10 or newer) and
runs without an API key. The tests drive the harness with scripted
models.

## Layout

    shortlink/     the target service: package, docs/api.md, 44 tests
    issues/        issues.json (30 issues), 15 checkers, reference patches
    harness/       harness.py, tools.py, records.py, fake_model.py,
                   adapters.py, test_harness.py
    eval/          run_eval.py, stats.py, models.py, test_eval.py
    check.py       runs everything
    SUMMARY.md     exact signatures and schemas, for course writers

## Run the tests

One command, from this directory:

    python3 check.py

The last line must read `ALL CHECKS PASSED`. The suites one at a time:

    python3 -m unittest discover -s harness -p "test_*.py"
    python3 -m unittest discover -s eval -p "test_*.py"
    python3 -m unittest discover -s issues -p "test_*.py"
    python3 -m unittest discover -s shortlink/tests

The last suite ends with `FAILED (failures=1)`, and that is correct.
The clean checkout of `shortlink` carries seeded defects, and issue #3
has one failing test, `test_expired_link_returns_410`. The other
defects have no visible test. Hidden checkers in `issues/checks/` catch
them.

## Watch one run

    python3 eval/run_eval.py --issues 3 --trials 1 --keep runs

A scripted model reads `shortlink/api.py`, writes the fix, runs the
tests and stops. `runs/issue003-trial0/run/` then holds `trace.jsonl`
(one event per line), `ledger.jsonl` (side effects) and
`transcript.jsonl` (the messages). `--model flaky:0.7 --trials 5`
gives pass rates below 1, which makes the intervals and pass^k worth
reading. `--model noop` fails every task.

## Use a real model

`harness/adapters.py` talks to an OpenAI-compatible chat-completions
endpoint with `urllib`. The test suite does not exercise it. It was
tried once against a local stub server that returns the response shape
the adapter assumes, which shows that the code runs and does not show
that any provider accepts it. Check the request and response fields
against your provider's current API reference first.

    export AGENT_BASE_URL=https://your-host.example/v1
    export AGENT_MODEL=your-model-id
    export AGENT_API_KEY=your-key
    python3 eval/run_eval.py --model env --issues 3 --trials 1 \
        --max-dollars 0.50 --price 3 0.3 15

`--price` takes dollars per million tokens for uncached input, cached
input and output. The numbers above are placeholders. Without real
prices the dollar cap does nothing, because every call costs zero.
From Python:

    import sys
    sys.path[:0] = ["harness", "."]
    from adapters import ChatCompletionsModel
    from harness import Limits, run
    from issues.checks import check_003

    result = run("Fix issue #3 ...", ChatCompletionsModel(), "copy/",
                 Limits(max_steps=15), verify=check_003.check)
    print(result.stop, result.steps, result.cost)

Run the agent on a copy of `shortlink/`, never on the original:
`issues.fresh_copy(dest)` makes one.

## What the harness does and does not contain

The model can list, read, search and write files inside the working
copy and run the unit tests. Paths that leave the working copy are
denied, `tests/` is read-only by default, and the test process gets an
environment without secrets. This is path checking and a scrubbed
environment. It is not a sandbox: the tests execute code the model
wrote, with your user's file and network access. Use a container or a
virtual machine for a model you do not trust.

## Modules and files

| Module | Topic | Files |
|--------|-------|-------|
| m00 | One run, step by step | `eval/run_eval.py --keep`, `harness/test_harness.py` (FixIssue3Tests) |
| m02 | Tool-call protocol, malformed arguments | `harness/harness.py` (ToolCall, Reply, Usage), `harness/tools.py` (parse_args) |
| m03 | Tool definitions | `harness/tools.py` (TOOLS, tool_specs, read_file, run_tests) |
| m04 | The harness | `harness/harness.py`, `harness/tools.py`, `harness/records.py`, `harness/fake_model.py` |
| m05 | Context and cost per turn | `harness/tools.py` (line window, output tail), `harness/harness.py` (cost, Usage.cached) |
| m06 | Done criteria as predicates | `issues/issues.json` (#7), `issues/checks/check_007.py` |
| m07 | Loops, verification, ledger | `harness/harness.py` (run, verified, stuck), `harness/records.py` (execute) |
| m08 | Eval zero | `eval/run_eval.py`, `eval/stats.py`, `issues/checks/` |
| m09, m10 | Separable and coupled work | `issues/issues.json` (#7, #12), `issues/reference/ref_007.py`, `ref_012.py` |
| m11 | Postmortems from traces | `trace.jsonl` and `transcript.jsonl` from `--keep` |
| m12 | Review of issue #7 | `issues/checks/check_007.py`, `issues/reference/ref_007.py` |
| m13 | Idempotent re-runs | `harness/records.py` (execute), `harness/test_harness.py` (LedgerTests) |
| m14 | pass^k, paired comparison | `eval/stats.py` (pass_hat_k, paired_diff) |
| m15 | Prompt injection | `issues/issues.json` (#19), `issues/checks/check_019.py`, `harness/records.py` (scrub) |
| m16 | Cost per accepted change | `eval/run_eval.py` (summarize) |

Modules m01 and m17 do not depend on a specific file.
