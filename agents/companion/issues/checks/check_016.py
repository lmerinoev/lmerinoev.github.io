"""Issue #16: purge must delete a link that expires exactly now."""
from .probe import run_probe

PROBE = '''
store = Store(":memory:")
store.create("edge", URL, 100, ttl=10)    # expires_at == 110
store.create("live", URL, 100, ttl=11)    # expires_at == 111
store.create("keep", URL, 100)            # never expires
assert store.get("edge").is_expired(110)
purged = store.purge_expired(110)
assert purged == 1, f"purge_expired(110) removed {purged}, expected 1"
assert store.get("edge") is None, "the link expiring at 110 survived"
assert store.get("live") is not None, "a live link was purged"
purged = store.purge_expired(111)
assert purged == 1, f"purge_expired(111) removed {purged}, expected 1"
assert store.purge_expired(10**10) == 0
assert store.get("keep") is not None, "a link without expiry was purged"
'''


def check(repo_dir, log_path=None):
    return run_probe(repo_dir, PROBE)
