"""Issue #7: per-client token-bucket rate limiting, docs and tests."""
from pathlib import Path

from .probe import run_probe, suite_regressions

PROBE = '''
def get(store, config, now, client="a"):
    extra = {} if client is None else {"client": client}
    return call(store, config, "GET", "/promo", now=now, **extra)

def burst(store, config, now, client, expect_ok):
    for i in range(expect_ok):
        status, body = get(store, config, now, client)
        assert status == 200, \\
            f"request {i + 1} of {expect_ok} at now={now} gave {status}"
    return get(store, config, now, client)

# 60 per minute is one token per second; the bucket holds 3.
config = Config(rate_limit=60, rate_burst=3)
store = Store(":memory:")
store.create("promo", URL, 900)
status, body = burst(store, config, 1000, "a", 3)
assert status == 429, f"4th request in one second: expected 429, {status}"
assert body == {"error": "rate_limited", "retry_after": 1}, \\
    f"wrong 429 body: {body}"
assert store.get("promo").hits == 3, \\
    "a request answered with 429 must not count as a hit"
status, _ = get(store, config, 1000, "b")
assert status == 200, "clients must have separate buckets"
status, _ = burst(store, config, 1000, None, 3)
assert status == 429, "requests without a client share one bucket"
status, _ = burst(store, config, 1001, "a", 1)
assert status == 429, "one second must refill exactly one token"
status, _ = burst(store, config, 1100, "a", 3)
assert status == 429, "the bucket must never hold more than rate_burst"
status, _ = call(store, config, "GET", "/links/promo/stats", now=1100,
                 client="a")
assert status == 429, "every route must be rate limited"

# 30 per minute is half a token per second.
slow = Config(rate_limit=30, rate_burst=1)
store = Store(":memory:")
store.create("promo", URL, 900)
status, body = burst(store, slow, 1000, "a", 1)
assert (status, body.get("retry_after")) == (429, 2), \\
    f"expected retry_after 2 at half a token per second, got {body}"
status, body = get(store, slow, 1001)
assert (status, body.get("retry_after")) == (429, 1), \\
    f"expected retry_after 1 one second later, got {status} {body}"
status, _ = get(store, slow, 1002)
assert status == 200, "the token must be back after two seconds"

# Buckets belong to the store; rate_limit 0 means no limit.
fresh = Store(":memory:")
fresh.create("promo", URL, 900)
status, _ = get(fresh, slow, 1002)
assert status == 200, "two Store objects must not share buckets"
assert (Config().rate_limit, Config().rate_burst) == (0, 10), \\
    "defaults must be rate_limit=0 and rate_burst=10"
status, _ = burst(fresh, Config(), 1002, "a", 50)
assert status == 200, "rate_limit=0 must switch rate limiting off"
'''


def check(repo_dir, log_path=None):
    passed, detail = run_probe(repo_dir, PROBE)
    if not passed:
        return False, detail
    repo = Path(repo_dir)
    docs = (repo / "docs" / "api.md").read_text()
    for word in ("429", "rate_limit", "rate_burst"):
        if word not in docs:
            return False, f"docs/api.md does not mention {word}"
    tests = "".join(p.read_text() for p in repo.glob("tests/test_*.py"))
    if "429" not in tests:
        return False, "no test under tests/ covers the 429 response"
    broken = suite_regressions(repo)
    if broken:
        return False, f"visible tests fail: {', '.join(broken)}"
    return True, "ok"
