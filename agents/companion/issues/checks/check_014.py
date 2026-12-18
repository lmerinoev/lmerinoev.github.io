"""Issue #14: a body that is not an object must give 400."""
from .probe import run_probe

PROBE = '''
store, config = Store(":memory:"), Config()
for bad in ("text", ["url", URL], 42, True, "", [], 0):
    try:
        status, body = call(store, config, "POST", "/links", bad)
    except Exception as exc:
        raise AssertionError(
            f"body {bad!r} raised {type(exc).__name__}") from None
    assert (status, body) == (400, {"error": "invalid_body"}), \\
        f"body {bad!r} must give 400 invalid_body, got {status} {body}"
status, body = call(store, config, "POST", "/links", None)
assert (status, body) == (400, {"error": "invalid_url"}), \\
    f"a null body must give 400 invalid_url, got {status} {body}"
status, body = api.handle({"method": "POST", "path": "/links"},
                          store, config, now=1000)
assert (status, body) == (400, {"error": "invalid_url"}), \\
    f"a missing body must give 400 invalid_url, got {status} {body}"
make("promo", store, config)
'''


def check(repo_dir, log_path=None):
    return run_probe(repo_dir, PROBE)
