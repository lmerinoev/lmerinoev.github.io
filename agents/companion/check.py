"""Run every check of the companion with one command.

    python3 check.py

It runs the four test suites, confirms that the shortlink suite fails
exactly the one seeded test, and lints line lengths and dashes.
"""
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SEEDED = {"test_expired_link_returns_410"}
NARROW = ("harness.py", "tools.py", "records.py")   # quoted in lessons
DASHES = ("\u2014", "\u2013")


def suite(start):
    """Run one unittest suite. Return (failing test names, summary)."""
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
    proc = subprocess.run(
        [sys.executable, "-B", "-m", "unittest", "discover", "-s", start,
         "-p", "test_*.py"], cwd=ROOT, env=env, capture_output=True,
        text=True)
    lines = proc.stderr.splitlines()
    failing = {line.split()[1] for line in lines
               if line.startswith(("FAIL: ", "ERROR: "))}
    ran = [line for line in lines if line.startswith("Ran ")]
    if not ran:
        failing.add("<suite did not run>")
    return failing, (ran or ["did not run"])[0]


def lint():
    problems = []
    for path in sorted(ROOT.rglob("*")):
        if not path.is_file() or path.suffix not in (
                ".py", ".md", ".json", ".sql"):
            continue
        name = path.relative_to(ROOT).as_posix()
        text = path.read_text()
        if any(dash in text for dash in DASHES):
            problems.append(f"{name}: contains a dash character")
        if path.suffix != ".py":
            continue
        limit = 72 if path.name in NARROW else 79
        for number, line in enumerate(text.splitlines(), 1):
            if len(line) > limit:
                problems.append(f"{name}:{number}: over {limit} columns")
    lines = len((ROOT / "harness/harness.py").read_text().splitlines())
    if lines > 250:
        problems.append(f"harness.py has {lines} lines, over 250")
    return problems


def main():
    ok = True
    for start, expected in (("harness", set()), ("eval", set()),
                            ("issues", set()),
                            ("shortlink/tests", SEEDED)):
        failing, summary = suite(start)
        good = failing == expected
        ok = ok and good
        note = f"expected failures: {sorted(expected)}" if expected else ""
        print(f"{'ok  ' if good else 'FAIL'} {start:<16} {summary} {note}")
        if not good:
            print(f"     failing: {sorted(failing)}")
    problems = lint()
    ok = ok and not problems
    print(f"{'ok  ' if not problems else 'FAIL'} lint")
    for problem in problems:
        print("     " + problem)
    print("ALL CHECKS PASSED" if ok else "CHECKS FAILED")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
