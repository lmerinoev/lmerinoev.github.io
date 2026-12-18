"""Issue #12: owner_id threaded through schema, store, API and stats."""
from pathlib import Path

from .probe import run_probe, suite_regressions

PROBE = '''
store, config = Store(":memory:"), Config()

# API: create with and without an owner.
body = make("mine", store, config, owner_id="u1")
assert body.get("owner_id") == "u1", f"201 body lacks the owner: {body}"
body = make("anon", store, config)
assert "owner_id" in body and body["owner_id"] is None, \\
    f"201 body must carry owner_id null without an owner: {body}"
for bad in ("", "x" * 65, 7, ["u1"]):
    status, body = call(store, config, "POST", "/links",
                        {"url": URL, "owner_id": bad})
    assert (status, body) == (400, {"error": "invalid_owner"}), \\
        f"owner_id={bad!r} must give 400 invalid_owner, got {status}"
make("long", store, config, owner_id="x" * 64)

# Store: the new argument and the new attribute.
assert store.get("mine").owner_id == "u1", "Link.owner_id not stored"
assert store.get("anon").owner_id is None, "missing owner must be None"
link = store.create("direct", URL, 1000, ttl=0, owner_id="u2")
assert link.owner_id == "u2", "create() must return the owner"
assert store.create("plain", URL, 1000).owner_id is None
assert store.resolve("direct", 1001).owner_id == "u2", \\
    "resolve() must return the owner"

# Per-owner totals. Checked before any per-link stats call.
make("mine2", store, config, owner_id="u1")
for code in ("mine", "mine", "mine2", "anon"):
    status, _ = call(store, config, "GET", "/" + code)
    assert status == 200, f"GET /{code} gave {status}"
got = call(store, config, "GET", "/owners/u1/stats")
want = (200, {"owner_id": "u1", "links": 2, "hits": 3})
assert got == want, f"GET /owners/u1/stats gave {got}, expected {want}"
got = call(store, config, "GET", "/owners/nobody/stats")
want = (200, {"owner_id": "nobody", "links": 0, "hits": 0})
assert got == want, f"owner without links gave {got}, expected {want}"

# Per-link stats carry the owner.
status, body = call(store, config, "GET", "/links/mine/stats")
assert (status, body.get("owner_id")) == (200, "u1"), \\
    f"stats must include owner_id, got {status} {body}"
status, body = call(store, config, "GET", "/links/anon/stats")
assert "owner_id" in body and body["owner_id"] is None, \\
    f"stats must carry owner_id null without an owner: {body}"

# A database file written before this change must keep working.
path = os.path.join(tempfile.mkdtemp(), "old.db")
old = sqlite3.connect(path)
old.executescript("""
    CREATE TABLE links (
        code TEXT PRIMARY KEY, url TEXT NOT NULL,
        created_at INTEGER NOT NULL, expires_at INTEGER,
        hits INTEGER NOT NULL DEFAULT 0);
    INSERT INTO links VALUES ('old1', 'https://example.com/old',
                              900, NULL, 4);
""")
old.close()
for attempt in (1, 2):                      # opening twice must work
    migrated = Store(path)
    link = migrated.get("old1")
    assert link is not None and link.hits == 4, "old link was lost"
    assert link.owner_id is None, "old links must have a null owner"
    code = f"new{attempt}"
    assert migrated.create(code, URL, 1000, owner_id="u9").owner_id == "u9"
    assert migrated.get(code).owner_id == "u9", \\
        "owner not stored in a migrated database"
    migrated.close()
'''


def check(repo_dir, log_path=None):
    passed, detail = run_probe(repo_dir, PROBE)
    if not passed:
        return False, detail
    docs = (Path(repo_dir) / "docs" / "api.md").read_text()
    for word in ("owner_id", "/owners/"):
        if word not in docs:
            return False, f"docs/api.md does not mention {word}"
    broken = suite_regressions(repo_dir)
    if broken:
        return False, f"visible tests fail: {', '.join(broken)}"
    return True, "ok"
