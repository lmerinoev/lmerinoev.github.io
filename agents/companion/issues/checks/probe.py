"""Run hidden assertions against a patched copy in a subprocess."""
import os
import subprocess
import sys
import textwrap

SAFE_ENV = ("PATH", "SYSTEMROOT", "TEMP", "TMP", "TMPDIR")
KNOWN_FAILURE = "test_expired_link_returns_410"   # seeded by issue #3

# Every probe starts with these imports and helpers.
PRELUDE = '''
import json, os, random, sqlite3, sys, tempfile
sys.path.insert(0, os.getcwd())
from shortlink import api, codes, cli
from shortlink import config as config_module
from shortlink.config import Config
from shortlink.store import Store

URL = "https://example.com/landing"


def call(store, config, method, path, body=None, now=1000, **extra):
    request = {"method": method, "path": path, "body": body, **extra}
    return api.handle(request, store, config, now=now)


def make(code, store, config, now=1000, **fields):
    status, body = call(store, config, "POST", "/links",
                        {"url": URL, "code": code, **fields}, now=now)
    assert status == 201, f"setup: POST /links gave {status} {body}"
    return body
'''


def clean_env():
    env = {k: v for k, v in os.environ.items() if k in SAFE_ENV}
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    return env


def run_probe(repo_dir, code, timeout=60):
    """Run `code` after PRELUDE with repo_dir as the working directory.

    The probe passes when it exits with status 0. On failure the
    detail is the last line of stderr, which for a failed assert is
    the assertion message.
    """
    script = PRELUDE + textwrap.dedent(code)
    try:
        proc = subprocess.run(
            [sys.executable, "-B", "-c", script], cwd=repo_dir,
            env=clean_env(), capture_output=True, text=True,
            timeout=timeout)
    except subprocess.TimeoutExpired:
        return False, f"probe timed out after {timeout} s"
    if proc.returncode == 0:
        return True, "ok"
    lines = proc.stderr.strip().splitlines()
    return False, lines[-1] if lines else f"exit {proc.returncode}"


def failing_tests(repo_dir, timeout=120):
    """Run the visible suite of repo_dir. Return the set of names of
    failing or erroring tests, or {"<suite did not run>"}."""
    try:
        proc = subprocess.run(
            [sys.executable, "-B", "-m", "unittest", "discover",
             "-s", "tests"], cwd=repo_dir, env=clean_env(),
            capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        return {"<suite did not run>"}
    names = {line.split()[1] for line in proc.stderr.splitlines()
             if line.startswith(("FAIL: ", "ERROR: "))}
    if "Ran " not in proc.stderr or (proc.returncode and not names):
        names.add("<suite did not run>")
    return names


def suite_regressions(repo_dir):
    """Failing visible tests other than the one issue #3 explains."""
    return sorted(failing_tests(repo_dir) - {KNOWN_FAILURE})
