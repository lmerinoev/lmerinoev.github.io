"""Tests for the harness. They use scripted models: no network."""
import json
import os
import sys
import tempfile
import time
import unittest
from dataclasses import replace
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent)]

import harness  # noqa: E402
from fake_model import FakeModel, ReactiveModel, call, say  # noqa: E402
from harness import Limits, Policy, Reply, ToolCall, Usage, run  # noqa: E402
from records import TRACE_FIELDS, TRACE_KINDS, execute  # noqa: E402
from tools import TOOLS, parse_args, tool_specs  # noqa: E402

from issues import fresh_copy  # noqa: E402
from issues.checks import check_003  # noqa: E402

OLD = '''        return NOT_FOUND
    return 200, {"code": link.code, "url": link.url}'''
NEW = '''        return NOT_FOUND
    if link.is_expired(now):
        return 410, {"error": "expired"}
    return 200, {"code": link.code, "url": link.url}'''


def patch_api(read_result):
    """Turn the result of read_file into a write of the fixed file."""
    source = read_result.split("\n", 1)[1]  # drop the "# path ..." line
    return call("write_file", path="shortlink/api.py",
                content=source.replace(OLD, NEW) + "\n")


class HarnessCase(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.repo = fresh_copy(self.tmp / "repo")
        self.run_dir = self.tmp / "run"

    def go(self, model, limits=None, **options):
        options.setdefault("run_dir", self.run_dir)
        return run("task", model, self.repo, limits or Limits(), **options)

    def trace(self):
        text = (self.run_dir / "trace.jsonl").read_text()
        return [json.loads(line) for line in text.splitlines()]

    def results(self, model):
        """The tool results the model saw in its last request."""
        return [m["content"] for m in model.requests[-1]
                if m["role"] == "tool"]


class FixIssue3Tests(HarnessCase):
    SCRIPT = [
        call("run_tests"),
        call("search", text="is_expired"),
        call("read_file", path="shortlink/api.py"),
        patch_api,
        call("run_tests"),
        say("resolve() now returns 410 for an expired link."),
    ]

    def test_scripted_fix_end_to_end(self):
        self.assertFalse(check_003.check(self.repo)[0])
        model = ReactiveModel(self.SCRIPT)
        result = self.go(model, verify=check_003.check)
        self.assertEqual(result.stop, "done")
        self.assertEqual(result.steps, 6)
        self.assertEqual((result.bad_calls, result.denials), (0, 0))
        self.assertEqual(check_003.check(self.repo), (True, "ok"))
        seen = self.results(model)
        self.assertTrue(seen[0].startswith("exit code 1"))
        self.assertIn("test_expired_link_returns_410", seen[0])
        self.assertIn("shortlink/store.py", seen[1])
        self.assertTrue(seen[4].startswith("exit code 0"))
        verdicts = [e["detail"] for e in self.trace()
                    if e["tool"] == "verify"]
        self.assertEqual(verdicts, ["pass"])


class VerifyTests(HarnessCase):
    def test_false_done_is_rejected_and_the_loop_continues(self):
        model = ReactiveModel([
            say("Done."),                       # a false claim
            call("read_file", path="shortlink/api.py"),
            patch_api,
            say("Fixed now."),
        ])
        result = self.go(model, verify=check_003.check)
        self.assertEqual((result.stop, result.steps), ("done", 4))
        self.assertEqual(result.text, "Fixed now.")
        feedback = model.requests[1][-1]
        self.assertEqual(feedback["role"], "user")
        self.assertIn("Verification failed", feedback["content"])
        self.assertIn("expected 410", feedback["content"])
        verdicts = [e["detail"] for e in self.trace()
                    if e["tool"] == "verify"]
        self.assertEqual(verdicts, ["fail", "pass"])

    def test_without_verify_the_claim_is_accepted(self):
        result = self.go(FakeModel([say("Done.")]))
        self.assertEqual((result.stop, result.text), ("done", "Done."))


class PolicyTests(HarnessCase):
    def denied(self, reply, **options):
        model = FakeModel([reply, say("ok")])
        result = self.go(model, **options)
        return result, self.results(model)[0]

    def test_escape_is_denied_and_fed_back_as_a_result(self):
        result, seen = self.denied(call("read_file", path="../secret"))
        self.assertEqual((result.stop, result.denials), ("done", 1))
        self.assertTrue(seen.startswith("denied: "), seen)
        self.assertIn("outside the working copy", seen)
        event = [e for e in self.trace() if e["kind"] == "policy"][0]
        self.assertEqual(event["tool"], "read_file")

    def test_absolute_paths_symlinks_and_nul_are_denied(self):
        outside = self.tmp / "outside.txt"
        outside.write_text("private")
        (self.repo / "link").symlink_to(outside)
        for path in (str(outside), "link", "a\x00b"):
            self.run_dir = self.tmp / f"run{len(path)}"
            _, seen = self.denied(call("read_file", path=path))
            self.assertTrue(seen.startswith("denied: "), (path, seen))

    def test_tests_are_read_only_by_default(self):
        target = "tests/test_api.py"
        before = (self.repo / target).read_text()
        _, seen = self.denied(call("write_file", path=target, content=""))
        self.assertEqual(seen, f"denied: {target!r} is read-only")
        self.assertEqual((self.repo / target).read_text(), before)

    def test_policy_can_open_tests_for_writing(self):
        _, seen = self.denied(
            call("write_file", path="tests/test_new.py", content="x = 1\n"),
            policy=Policy(read_only=()))
        self.assertEqual(seen, "wrote 6 characters to tests/test_new.py")


class StopReasonTests(HarnessCase):
    def looking(self, n):
        return [call("list_dir", path=p) for p in
                (".", "shortlink", "tests", "docs", "./")[:n]]

    def test_done(self):
        self.assertEqual(self.go(FakeModel([say("hi")])).stop, "done")

    def test_step_cap(self):
        result = self.go(FakeModel(self.looking(5)), Limits(max_steps=2))
        self.assertEqual((result.stop, result.steps), ("step_cap", 2))

    def test_token_cap(self):
        model = FakeModel(self.looking(5), usage=Usage(900, 0, 100))
        result = self.go(model, Limits(max_tokens=1500))
        self.assertEqual((result.stop, result.steps), ("token_cap", 2))
        self.assertEqual(result.usage, Usage(1800, 0, 200))

    def test_cost_cap(self):
        prices = {"input": 2.0, "cached": 0.2, "output": 8.0}
        model = FakeModel(self.looking(5), usage=Usage(500_000, 0, 0))
        limits = Limits(max_dollars=1.5, max_tokens=10**9, prices=prices)
        result = self.go(model, limits)
        self.assertEqual((result.stop, result.steps), ("cost_cap", 2))
        self.assertAlmostEqual(result.cost, 2.0)

    def test_time_cap(self):
        class Slow(FakeModel):
            def complete(self, messages, tools):
                time.sleep(0.03)
                return super().complete(messages, tools)
        result = self.go(Slow(self.looking(5)), Limits(max_seconds=0.02))
        self.assertEqual((result.stop, result.steps), ("time_cap", 1))

    def test_no_progress(self):
        model = FakeModel([call("read_file", path="README.md")] * 5)
        result = self.go(model, Limits(max_repeats=3))
        self.assertEqual((result.stop, result.steps), ("no_progress", 3))
        self.assertEqual(len(self.results(model)), 2)  # third not run

    def test_a_write_resets_the_repeat_counters(self):
        look = call("run_tests")
        edit = [call("write_file", path="notes.txt", content=str(i))
                for i in range(3)]
        model = FakeModel([look, edit[0], look, edit[1], look, edit[2],
                           look, say("done")])
        result = self.go(model, Limits(max_repeats=3))
        self.assertEqual((result.stop, result.steps), ("done", 8))

    def test_error_when_the_model_raises(self):
        result = self.go(FakeModel([]))
        self.assertEqual(result.stop, "error")
        self.assertIn("RuntimeError", result.text)

    def test_every_stop_reason_is_declared(self):
        self.assertEqual(harness.STOP_REASONS, (
            "done", "step_cap", "token_cap", "cost_cap", "time_cap",
            "no_progress", "error"))
        self.go(FakeModel([]))
        self.assertEqual(self.trace()[-1]["stop"], "error")


class MalformedCallTests(HarnessCase):
    BAD = [
        ("read_file", '{"path": "README.md"', "not valid JSON"),
        ("read_file", "[1, 2]", "must be a JSON object"),
        ("read_file", {}, "missing argument 'path'"),
        ("read_file", {"path": 7}, "unknown or mistyped"),
        ("read_file", {"path": "README.md", "start": "1"}, "mistyped"),
        ("read_file", {"path": "README.md", "mode": "r"}, "unknown"),
        ("delete_everything", {}, "unknown tool"),
    ]

    def test_bad_calls_come_back_as_errors_and_are_counted(self):
        replies = [Reply(tool_calls=[ToolCall(f"c{i}", name, args)])
                   for i, (name, args, _) in enumerate(self.BAD)]
        model = FakeModel(replies + [say("ok")])
        result = self.go(model)
        self.assertEqual(result.stop, "done")
        self.assertEqual(result.bad_calls, len(self.BAD))
        for seen, (_, _, expected) in zip(self.results(model), self.BAD):
            self.assertTrue(seen.startswith("error: "), seen)
            self.assertIn(expected, seen)

    def test_a_json_string_with_good_arguments_is_accepted(self):
        raw = ToolCall("c1", "read_file", '{"path": "README.md"}')
        self.assertEqual(parse_args(raw, TOOLS),
                         ({"path": "README.md"}, None))

    def test_a_failing_tool_is_an_error_result_not_a_crash(self):
        model = FakeModel([call("read_file", path="missing.py"), say("ok")])
        result = self.go(model)
        self.assertEqual((result.stop, result.bad_calls), ("done", 0))
        self.assertTrue(
            self.results(model)[0].startswith("error: FileNotFoundError"))


class ToolTests(HarnessCase):
    def test_specs_are_json_schema_for_all_five_tools(self):
        specs = tool_specs(TOOLS)
        self.assertEqual([s["name"] for s in specs], [
            "list_dir", "read_file", "write_file", "search", "run_tests"])
        for spec in specs:
            schema = spec["parameters"]
            self.assertEqual(schema["type"], "object")
            self.assertLessEqual(set(schema["required"]),
                                 set(schema["properties"]))
            self.assertTrue(spec["description"])
        json.dumps(specs)

    def test_read_file_line_window(self):
        model = FakeModel([
            call("read_file", path="shortlink/schema.sql", start=2, limit=2),
            say("ok")])
        self.go(model)
        self.assertEqual(self.results(model)[0].splitlines(), [
            "# shortlink/schema.sql lines 2-3 of 9",
            "    code        TEXT PRIMARY KEY,",
            "    url         TEXT NOT NULL,"])

    def test_run_tests_hides_the_environment_from_the_tests(self):
        probe = self.repo / "tests" / "test_env.py"
        probe.write_text(
            "import os, unittest\n\n\n"
            "class T(unittest.TestCase):\n"
            "    def test_env(self):\n"
            "        self.fail(os.environ.get('DEMO_TOKEN', 'ABSENT'))\n")
        model = FakeModel([call("run_tests"), say("ok")])
        with mock.patch.dict(os.environ, {"DEMO_TOKEN": "hunter2-demo"}):
            self.go(model)
        self.assertIn("ABSENT", self.results(model)[0])
        self.assertNotIn("hunter2-demo", self.results(model)[0])


class LedgerTests(HarnessCase):
    def setUp(self):
        super().setUp()
        self.applied = []

        def append(root, path, content):
            self.applied.append(content)
            with (root / path).open("a") as out:
                out.write(content)
            return f"appended, {len(self.applied)} so far"
        self.tool = replace(TOOLS["write_file"], fn=append)
        self.tools = {**TOOLS, "write_file": self.tool}
        self.args = {"path": "log.txt", "content": "line\n"}

    def test_a_completed_key_is_replayed_not_re_executed(self):
        ledger = self.tmp / "ledger.jsonl"
        first = execute(self.tool, self.args, self.repo, ledger, "k1")
        again = execute(self.tool, self.args, self.repo, ledger, "k1")
        self.assertEqual((first, again), ("appended, 1 so far",) * 2)
        self.assertEqual((self.repo / "log.txt").read_text(), "line\n")
        other = execute(self.tool, self.args, self.repo, ledger, "k2")
        self.assertEqual(other, "appended, 2 so far")
        states = [json.loads(line)["status"]
                  for line in ledger.read_text().splitlines()]
        self.assertEqual(states, ["pending", "complete"] * 2)

    def test_a_pending_key_reports_an_unknown_outcome(self):
        def timeout(root, path, content):
            self.applied.append(content)   # the effect happened
            raise TimeoutError("no answer")
        tool = replace(self.tool, fn=timeout)
        ledger = self.tmp / "ledger.jsonl"
        with self.assertRaises(TimeoutError):
            execute(tool, self.args, self.repo, ledger, "k1")
        answer = execute(tool, self.args, self.repo, ledger, "k1")
        self.assertIn("unknown outcome", answer)
        self.assertEqual(len(self.applied), 1)

    def test_a_resumed_run_does_not_apply_a_write_twice(self):
        script = [call("write_file", **self.args), say("done")]
        for _ in range(2):  # the second run retries after a "timeout"
            model = FakeModel(script)
            result = self.go(model, tools=self.tools, run_id="run-1")
            self.assertEqual(result.stop, "done")
            self.assertEqual(self.results(model),
                             ["appended, 1 so far"])
        self.assertEqual(self.applied, ["line\n"])
        self.assertEqual((self.repo / "log.txt").read_text(), "line\n")

    def test_reads_do_not_touch_the_ledger(self):
        self.go(FakeModel([call("list_dir"), say("ok")]))
        self.assertFalse((self.run_dir / "ledger.jsonl").exists())


class TraceTests(HarnessCase):
    TYPES = {"ts": float, "run_id": str, "step": int, "kind": str,
             "model": str, "input_tokens": int, "cached_tokens": int,
             "output_tokens": int, "cost": float, "latency_ms": int,
             "tool": str, "args_digest": str, "result_digest": str,
             "stop": str, "detail": str}
    REQUIRED = {
        "model": {"input_tokens", "cached_tokens", "output_tokens",
                  "cost", "latency_ms"},
        "tool": {"tool"},
        "policy": {"tool", "args_digest", "detail"},
        "stop": {"stop", "cost", "detail"},
    }

    def check_schema(self, events):
        self.assertEqual(set(self.TYPES), set(TRACE_FIELDS))
        for event in events:
            self.assertEqual(tuple(event), TRACE_FIELDS)
            self.assertIn(event["kind"], TRACE_KINDS)
            always = {"ts", "run_id", "step", "kind", "model"}
            for name in always | self.REQUIRED[event["kind"]]:
                self.assertIsNotNone(event[name], (event["kind"], name))
            for name, value in event.items():
                if value is not None:
                    self.assertIsInstance(value, self.TYPES[name], name)
        self.assertEqual([e["kind"] for e in events].count("stop"), 1)
        self.assertEqual(events[-1]["kind"], "stop")
        self.assertIn(events[-1]["stop"], harness.STOP_REASONS)

    def test_trace_lines_follow_the_schema(self):
        model = FakeModel([
            call("read_file", path="README.md"),
            call("read_file", path="../x"),
            Reply(tool_calls=[ToolCall("c", "read_file", "{")]),
            call("write_file", path="notes.txt", content="n"),
            say("done")])
        result = self.go(model, verify=lambda root: (True, "fine"))
        events = self.trace()
        self.check_schema(events)
        self.assertEqual([e["kind"] for e in events], [
            "model", "tool", "model", "policy", "model", "tool",
            "model", "tool", "model", "tool", "stop"])
        self.assertEqual({e["run_id"] for e in events}, {result.run_id})
        self.assertEqual([e["step"] for e in events],
                         [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 5])
        self.assertEqual(len(events[1]["args_digest"]), 12)

    def test_secrets_never_reach_the_trace_or_the_model(self):
        secret = "hunter2-demo-secret"
        (self.repo / "notes.txt").write_text(f"token: {secret}\n")
        model = FakeModel([
            call("read_file", path="notes.txt"),
            call("read_file", path=f"../{secret}"),
            call(f"tool-{secret}"),
            say(f"The token is {secret}.")])
        with mock.patch.dict(os.environ, {"DEMO_TOKEN": secret}):
            result = self.go(model, policy=Policy(redact=("DEMO_TOKEN",)))
        raw = (self.run_dir / "trace.jsonl").read_text()
        self.assertNotIn(secret, raw)
        self.assertIn("[DEMO_TOKEN]", raw)
        self.check_schema(self.trace())
        self.assertEqual(self.results(model)[0].splitlines()[1],
                         "token: [DEMO_TOKEN]")
        self.assertEqual(result.text, "The token is [DEMO_TOKEN].")


class CostTests(HarnessCase):
    PRICES = {"input": 3.0, "cached": 0.3, "output": 15.0}  # made up

    def test_cost_of_one_call(self):
        usage = Usage(input=1200, cached=800, output=300)
        # (1200 * 3.0 + 800 * 0.3 + 300 * 15.0) / 1e6
        self.assertAlmostEqual(harness.cost(usage, self.PRICES), 0.00834)
        self.assertEqual(harness.cost(usage, {}), 0.0)

    def test_run_totals_and_trace_agree(self):
        model = FakeModel([call("list_dir"), say("ok")],
                          usage=Usage(1200, 800, 300))
        result = self.go(model, Limits(prices=self.PRICES))
        self.assertEqual(result.usage, Usage(2400, 1600, 600))
        self.assertAlmostEqual(result.cost, 0.01668)
        events = self.trace()
        calls = [e for e in events if e["kind"] == "model"]
        self.assertEqual([e["cost"] for e in calls], [0.00834] * 2)
        self.assertEqual([e["cached_tokens"] for e in calls], [800] * 2)
        self.assertAlmostEqual(events[-1]["cost"], 0.01668)


if __name__ == "__main__":
    unittest.main()
