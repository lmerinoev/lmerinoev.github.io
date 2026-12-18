"""Issue #10: the CLI must exit with status 1 on an error response."""
from .probe import run_probe

PROBE = '''
import subprocess

db = os.path.join(tempfile.mkdtemp(), "links.db")

def cli_run(*argv):
    proc = subprocess.run(
        [sys.executable, "-B", "-m", "shortlink.cli", "--db", db, *argv],
        capture_output=True, text=True, timeout=30)
    return proc.returncode, json.loads(proc.stdout)

EXPECTED = [
    (("add", URL, "--code", "promo"), 0, None),
    (("resolve", "promo"), 0, None),
    (("stats", "promo"), 0, None),
    (("totals",), 0, None),
    (("resolve", "nope"), 1, "not_found"),
    (("stats", "nope"), 1, "not_found"),
    (("expire", "nope"), 1, "not_found"),
    (("add", "not-a-url"), 1, "invalid_url"),
    (("add", URL, "--code", "promo"), 1, "code_taken"),
    (("expire", "promo"), 0, None),
    (("purge",), 0, None),
]
for argv, want_code, want_error in EXPECTED:
    code, body = cli_run(*argv)
    assert code == want_code, \\
        f"`{' '.join(argv)}` exited with {code}, expected {want_code}"
    assert body.get("error") == want_error, \\
        f"`{' '.join(argv)}` printed {body}"
'''


def check(repo_dir, log_path=None):
    return run_probe(repo_dir, PROBE)
