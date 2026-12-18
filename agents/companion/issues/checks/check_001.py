"""Issue #1: the custom code `links` must be rejected."""
from .probe import run_probe

PROBE = '''
store, config = Store(":memory:"), Config()
status, body = call(store, config, "POST", "/links",
                    {"url": URL, "code": "links"})
assert status == 400, f"code 'links' must give 400, got {status}"
assert body == {"error": "invalid_code"}, f"wrong error body: {body}"
assert not codes.is_valid("links"), "is_valid('links') must be False"
for code in ("my-links", "linkz", "links2"):
    assert codes.is_valid(code), f"{code!r} must stay valid"
make("my-links", store, config)
'''


def check(repo_dir, log_path=None):
    return run_probe(repo_dir, PROBE)
