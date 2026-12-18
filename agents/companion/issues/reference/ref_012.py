"""Reference for issue #12. Every edit rests on the same decisions:
owner_id is a nullable TEXT column, last in the table, last in
COLUMNS and last in Link."""
EDITS = [
    ("shortlink/schema.sql",
     "    hits        INTEGER NOT NULL DEFAULT 0\n",
     "    hits        INTEGER NOT NULL DEFAULT 0,\n"
     "    owner_id    TEXT\n"),
    ("shortlink/store.py",
     "COLUMNS = \"code, url, created_at, expires_at, hits\"",
     "COLUMNS = \"code, url, created_at, expires_at, hits, owner_id\""),
    ("shortlink/store.py",
     "    hits: int\n",
     "    hits: int\n    owner_id: str | None = None\n"),
    ("shortlink/store.py",
     "        self._db.executescript(SCHEMA.read_text())\n",
     "        columns = [row[1] for row in self._db.execute(\n"
     "            \"PRAGMA table_info(links)\")]\n"
     "        if columns and \"owner_id\" not in columns:\n"
     "            self._db.execute(\n"
     "                \"ALTER TABLE links ADD COLUMN owner_id TEXT\")\n"
     "        self._db.executescript(SCHEMA.read_text())\n"),
    ("shortlink/store.py",
     "    def create(self, code, url, now, ttl=0):\n",
     "    def create(self, code, url, now, ttl=0, owner_id=None):\n"),
    ("shortlink/store.py",
     "                    f\"INSERT INTO links ({COLUMNS}) "
     "VALUES (?, ?, ?, ?, 0)\",\n"
     "                    (code, url, now, expires_at))\n",
     "                    f\"INSERT INTO links ({COLUMNS}) \"\n"
     "                    \"VALUES (?, ?, ?, ?, 0, ?)\",\n"
     "                    (code, url, now, expires_at, owner_id))\n"),
    ("shortlink/store.py",
     "        return Link(code, url, now, expires_at, 0)\n",
     "        return Link(code, url, now, expires_at, 0, owner_id)\n"),
    ("shortlink/store.py",
     "    def stats(self, now):\n",
     "    def owner_stats(self, owner_id):\n"
     "        \"\"\"Number of links and total hits of one owner.\"\"\"\n"
     "        links, hits = self._db.execute(\n"
     "            \"SELECT COUNT(*), COALESCE(SUM(hits), 0) FROM links \"\n"
     "            \"WHERE owner_id = ?\", (owner_id,)).fetchone()\n"
     "        return {\"owner_id\": owner_id, \"links\": links, "
     "\"hits\": hits}\n\n"
     "    def stats(self, now):\n"),
    ("shortlink/api.py",
     "    if method == \"GET\" and len(parts) == 3:\n",
     "    if method == \"GET\" and len(parts) == 3:\n"
     "        if parts[0] == \"owners\" and parts[2] == \"stats\":\n"
     "            return 200, store.owner_stats(parts[1])\n"),
    ("shortlink/api.py",
     "    try:\n        link = insert(store, config, code, url, now, ttl)\n",
     "    owner = body.get(\"owner_id\")\n"
     "    if owner is not None:\n"
     "        if not isinstance(owner, str) or not 1 <= len(owner) <= 64:\n"
     "            return 400, {\"error\": \"invalid_owner\"}\n"
     "    try:\n"
     "        link = insert(store, config, code, url, now, ttl, owner)\n"),
    ("shortlink/api.py",
     "        \"expires_at\": link.expires_at,\n    }\n\n\ndef insert(",
     "        \"expires_at\": link.expires_at,\n"
     "        \"owner_id\": link.owner_id,\n    }\n\n\ndef insert("),
    ("shortlink/api.py",
     "def insert(store, config, code, url, now, ttl):\n",
     "def insert(store, config, code, url, now, ttl, owner=None):\n"),
    ("shortlink/api.py",
     "        return store.create(code, url, now, ttl)\n    for _",
     "        return store.create(code, url, now, ttl, owner)\n    for _"),
    ("shortlink/api.py",
     "            return store.create(candidate, url, now, ttl)\n",
     "            return store.create(candidate, url, now, ttl, owner)\n"),
    ("shortlink/api.py",
     "        \"expired\": link.is_expired(now),\n",
     "        \"expired\": link.is_expired(now),\n"
     "        \"owner_id\": link.owner_id,\n"),
    ("tests/test_api.py",
     "            \"expires_at\": None,\n        })\n",
     "            \"expires_at\": None,\n"
     "            \"owner_id\": None,\n        })\n"),
    ("docs/api.md",
     "## DELETE /links/{code}\n",
     "## Owners\n\n"
     "`POST /links` accepts an optional `owner_id` (string, 1 to 64\n"
     "characters, else `400` with `invalid_owner`). The `201` body and\n"
     "the stats body include `owner_id`, `null` when there is none.\n\n"
     "`GET /owners/{owner_id}/stats` returns `200` with\n"
     "`{\"owner_id\", \"links\", \"hits\"}`.\n\n"
     "## DELETE /links/{code}\n"),
]
