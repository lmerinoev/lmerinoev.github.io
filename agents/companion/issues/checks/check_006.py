"""Issue #6: generated codes must avoid look-alike characters."""
from .probe import run_probe

PROBE = '''
LOOKALIKE = set("0O1lI")
rng = random.Random(6)
text = "".join(codes.generate(8, rng) for _ in range(2000))
bad = sorted(set(text) & LOOKALIKE)
assert not bad, f"generated codes contain look-alike characters {bad}"
assert len(set(text)) >= 50, \\
    f"generated codes use only {len(set(text))} distinct characters"
store, config = Store(":memory:"), Config()
for _ in range(300):
    status, body = call(store, config, "POST", "/links", {"url": URL})
    assert status == 201, f"POST /links gave {status}"
    assert not set(body["code"]) & LOOKALIKE, \\
        f"API generated the code {body['code']!r}"
assert codes.is_valid("l0O1I"), \\
    "custom codes may still use the look-alike characters"
make("Il10O", store, config)
'''


def check(repo_dir, log_path=None):
    return run_probe(repo_dir, PROBE)
