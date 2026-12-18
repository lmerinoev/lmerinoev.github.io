"""Issue #11: GET /health, and the code `health` becomes reserved."""
from pathlib import Path

from .probe import run_probe

PROBE = '''
store, config = Store(":memory:"), Config()
status, body = call(store, config, "GET", "/health")
assert status == 200, f"GET /health gave {status}"
assert body == {"status": "ok", "links": 0}, f"wrong body: {body}"
make("promo", store, config)
make("other", store, config)
status, body = call(store, config, "GET", "/health")
assert body == {"status": "ok", "links": 2}, f"wrong body: {body}"
assert store.get("promo").hits == 0, "GET /health must not count hits"
status, body = call(store, config, "POST", "/links",
                    {"url": URL, "code": "health"})
assert (status, body) == (400, {"error": "invalid_code"}), \\
    f"the code 'health' must be reserved, got {status} {body}"
make("healthy", store, config)
'''


def check(repo_dir, log_path=None):
    passed, detail = run_probe(repo_dir, PROBE)
    if not passed:
        return False, detail
    if "/health" not in (Path(repo_dir) / "docs" / "api.md").read_text():
        return False, "docs/api.md does not mention /health"
    return True, "ok"
