"""Issue #3: an expired link must answer 410, not 200."""
from .probe import run_probe

PROBE = '''
store, config = Store(":memory:"), Config()
make("promo", store, config, now=1000, ttl=60)   # expires_at == 1060
status, body = call(store, config, "GET", "/promo", now=1059)
assert (status, body.get("url")) == (200, URL), \\
    f"a link must resolve until it expires, got {status} at now=1059"
for now in (1060, 1061, 999999):
    status, body = call(store, config, "GET", "/promo", now=now)
    assert status == 410, f"expected 410 at now={now}, got {status}"
    assert body == {"error": "expired"}, f"wrong 410 body: {body}"
make("keep", store, config, now=1000)            # no ttl
status, _ = call(store, config, "GET", "/keep", now=10**10)
assert status == 200, "a link without ttl must never expire"
status, _ = call(store, config, "GET", "/nope")
assert status == 404, f"unknown code must stay 404, got {status}"
'''


def check(repo_dir, log_path=None):
    return run_probe(repo_dir, PROBE)
