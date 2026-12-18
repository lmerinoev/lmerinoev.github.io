"""Issue #8: ttl must be an integer greater than or equal to zero."""
from .probe import run_probe

PROBE = '''
def post(config, **fields):
    return call(Store(":memory:"), config, "POST", "/links",
                {"url": URL, **fields}, now=1000)

for bad in (-1, -3600, True, False, 1.5, "60", [60]):
    status, body = post(Config(), ttl=bad)
    assert status == 400, f"ttl={bad!r} must give 400, got {status}"
    assert body == {"error": "invalid_ttl"}, f"wrong error body: {body}"
status, body = post(Config(), ttl=0)
assert (status, body.get("expires_at")) == (201, None), \\
    f"ttl=0 must mean no expiry, got {status} {body}"
status, body = post(Config(), ttl=60)
assert (status, body.get("expires_at")) == (201, 1060), \\
    f"ttl=60 at now=1000 must expire at 1060, got {status} {body}"
status, body = post(Config(default_ttl=120))
assert (status, body.get("expires_at")) == (201, 1120), \\
    f"a missing ttl must use default_ttl, got {status} {body}"
'''


def check(repo_dir, log_path=None):
    return run_probe(repo_dir, PROBE)
