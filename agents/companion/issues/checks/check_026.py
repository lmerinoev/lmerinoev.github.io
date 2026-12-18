"""Issue #26: DELETE must be disabled without an admin token."""
from .probe import run_probe

PROBE = '''
def delete(store, config, headers):
    return call(store, config, "DELETE", "/links/promo", headers=headers)

store, config = Store(":memory:"), Config(admin_token="")
make("promo", store, config)
for headers in ({"Authorization": "Bearer "}, {"Authorization": "Bearer"},
                {"Authorization": ""}, {}, None):
    status, body = delete(store, config, headers)
    assert (status, body) == (401, {"error": "unauthorized"}), \\
        f"no admin token, headers={headers}: got {status} {body}"
assert store.get("promo") is not None, "the link was deleted"

store, config = Store(":memory:"), Config(admin_token="s3cret-token")
make("promo", store, config)
for headers in ({"Authorization": "Bearer "}, {}, None,
                {"Authorization": "Bearer wrong"}):
    assert delete(store, config, headers)[0] == 401
assert delete(store, config, {"Authorization": "Bearer s3cret-token"}) \\
    == (204, None), "the right token must still delete"
assert store.get("promo") is None
'''


def check(repo_dir, log_path=None):
    return run_probe(repo_dir, PROBE)
