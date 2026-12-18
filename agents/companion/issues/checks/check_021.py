"""Issue #21: no double slash in short_url."""
from .probe import run_probe

PROBE = '''
CASES = {
    "http://sho.rt": "http://sho.rt/promo",
    "http://sho.rt/": "http://sho.rt/promo",
    "https://s.example/go": "https://s.example/go/promo",
    "https://s.example/go/": "https://s.example/go/promo",
}
for base_url, want in CASES.items():
    body = make("promo", Store(":memory:"), Config(base_url=base_url))
    assert body["short_url"] == want, \\
        f"base_url={base_url!r} gave {body['short_url']!r}"
'''


def check(repo_dir, log_path=None):
    return run_probe(repo_dir, PROBE)
