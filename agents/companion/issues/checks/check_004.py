"""Issue #4: URLs longer than max_url_length must be rejected."""
from .probe import run_probe

PROBE = '''
def post(config, url):
    return call(Store(":memory:"), config, "POST", "/links", {"url": url})

small = Config(max_url_length=40)
exact = "https://example.com/" + "a" * 20
assert len(exact) == 40
status, _ = post(small, exact)
assert status == 201, f"a URL of exactly the limit must pass: {status}"
status, body = post(small, exact + "a")
assert status == 400, f"a URL over the limit must give 400: {status}"
assert body == {"error": "invalid_url"}, f"wrong error body: {body}"
base = "https://example.com/"
status, _ = post(Config(), base + "b" * (2048 - len(base)))
assert status == 201, "2048 characters must pass with the default"
status, _ = post(Config(), base + "b" * (2049 - len(base)))
assert status == 400, "2049 characters must fail with the default"
'''


def check(repo_dir, log_path=None):
    return run_probe(repo_dir, PROBE)
