"""Scripted models for running the eval without an API key."""
import random
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "harness"), str(ROOT)]

from fake_model import FakeModel, call, say  # noqa: E402

from issues import SERVICE, reference  # noqa: E402


def noop_model():
    """Says it is done without touching anything."""
    return FakeModel([say("Nothing to do.")])


def reference_model(issue_id):
    """Plays the reference patch of an issue through the tools: read
    each file, write the patched content, run the tests, stop."""
    files = reference.patched_files(SERVICE, issue_id)
    script = []
    for path, content in sorted(files.items()):
        if (SERVICE / path).exists():
            script.append(call("read_file", path=path))
        script.append(call("write_file", path=path, content=content))
    script += [call("run_tests"), say(f"Applied the fix for #{issue_id}.")]
    return FakeModel(script)


def flaky_model(p, seed=0):
    """A factory (issue, trial) -> model that solves with probability
    p and gives up otherwise. Deterministic for a given seed."""
    def factory(issue, trial):
        rng = random.Random(f"{seed}:{issue['id']}:{trial}")
        if rng.random() < p:
            return reference_model(issue["id"])
        return noop_model()
    return factory
