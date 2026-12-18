"""SQLite-backed storage for links. Times are integer epoch seconds."""
import sqlite3
from dataclasses import dataclass
from pathlib import Path

SCHEMA = Path(__file__).with_name("schema.sql")
COLUMNS = "code, url, created_at, expires_at, hits"


class CodeTaken(Exception):
    """The requested code is already in use."""


@dataclass(frozen=True)
class Link:
    code: str
    url: str
    created_at: int
    expires_at: int | None
    hits: int

    def is_expired(self, now):
        """A link is expired from the second expires_at onwards."""
        return self.expires_at is not None and now >= self.expires_at


class Store:
    def __init__(self, db_path=":memory:"):
        self._db = sqlite3.connect(db_path)
        self._db.executescript(SCHEMA.read_text())

    def close(self):
        self._db.close()

    def create(self, code, url, now, ttl=0):
        """Insert a link. ttl is seconds from now; 0 means no expiry."""
        expires_at = now + ttl if ttl else None
        try:
            with self._db:
                self._db.execute(
                    f"INSERT INTO links ({COLUMNS}) VALUES (?, ?, ?, ?, 0)",
                    (code, url, now, expires_at))
        except sqlite3.IntegrityError:
            raise CodeTaken(code) from None
        return Link(code, url, now, expires_at, 0)

    def get(self, code):
        """Return the link, or None. Does not count as a hit."""
        row = self._db.execute(
            f"SELECT {COLUMNS} FROM links WHERE code = ?",
            (code,)).fetchone()
        return Link(*row) if row else None

    def resolve(self, code, now):
        """Return the link as it was before this call and record one
        hit, or return None if the code is unknown."""
        link = self.get(code)
        if link is not None:
            with self._db:
                self._db.execute(
                    "UPDATE links SET hits = hits + 1 WHERE code = ?",
                    (code,))
        return link

    def expire(self, code, now):
        """Expire a link immediately. Returns False if it is unknown."""
        with self._db:
            cursor = self._db.execute(
                "UPDATE links SET expires_at = ? WHERE code = ?",
                (now, code))
        return cursor.rowcount == 1

    def delete(self, code):
        """Remove a link. Returns False if it is unknown."""
        with self._db:
            cursor = self._db.execute(
                "DELETE FROM links WHERE code = ?", (code,))
        return cursor.rowcount == 1

    def purge_expired(self, now):
        """Delete every expired link. Returns how many were removed."""
        with self._db:
            cursor = self._db.execute(
                "DELETE FROM links WHERE expires_at < ?", (now,))
        return cursor.rowcount

    def stats(self, now):
        """Totals for the whole store: links, hits and expired links."""
        links, hits = self._db.execute(
            "SELECT COUNT(*), COALESCE(SUM(hits), 0) FROM links"
        ).fetchone()
        expired = self._db.execute(
            "SELECT COUNT(*) FROM links WHERE expires_at <= ?",
            (now,)).fetchone()[0]
        return {"links": links, "hits": hits, "expired": expired}
