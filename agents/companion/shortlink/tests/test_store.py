import os
import tempfile
import unittest

import support  # noqa: F401
from shortlink.store import CodeTaken, Link, Store

URL = support.URL


class StoreTests(unittest.TestCase):
    def setUp(self):
        self.store = Store(":memory:")
        self.addCleanup(self.store.close)

    def test_create_returns_the_link(self):
        link = self.store.create("abcd", URL, now=100)
        self.assertEqual(link, Link("abcd", URL, 100, None, 0))

    def test_duplicate_code_raises(self):
        self.store.create("abcd", URL, now=100)
        with self.assertRaises(CodeTaken):
            self.store.create("abcd", "https://example.com/b", now=101)

    def test_get_round_trip(self):
        created = self.store.create("abcd", URL, now=100, ttl=60)
        self.assertEqual(self.store.get("abcd"), created)

    def test_resolve_counts_hits(self):
        self.store.create("abcd", URL, now=100)
        self.store.resolve("abcd", now=101)
        self.store.resolve("abcd", now=102)
        self.assertEqual(self.store.get("abcd").hits, 2)

    def test_resolve_unknown_is_none(self):
        self.assertIsNone(self.store.resolve("nope", now=100))

    def test_expire_now(self):
        self.store.create("abcd", URL, now=100)
        self.assertTrue(self.store.expire("abcd", now=150))
        self.assertTrue(self.store.get("abcd").is_expired(150))

    def test_delete(self):
        self.store.create("abcd", URL, now=100)
        self.assertTrue(self.store.delete("abcd"))
        self.assertIsNone(self.store.get("abcd"))
        self.assertFalse(self.store.delete("abcd"))

    def test_purge_removes_only_expired_links(self):
        self.store.create("old1", URL, now=100, ttl=10)
        self.store.create("live", URL, now=100, ttl=1000)
        self.store.create("keep", URL, now=100)
        self.assertEqual(self.store.purge_expired(now=500), 1)
        self.assertIsNone(self.store.get("old1"))
        self.assertIsNotNone(self.store.get("live"))
        self.assertIsNotNone(self.store.get("keep"))

    def test_stats_totals(self):
        self.store.create("old1", URL, now=100, ttl=10)
        self.store.create("keep", URL, now=100)
        self.store.resolve("keep", now=101)
        self.assertEqual(self.store.stats(now=500),
                         {"links": 2, "hits": 1, "expired": 1})


class LinkTests(unittest.TestCase):
    def test_link_without_expiry_never_expires(self):
        self.assertFalse(Link("abcd", URL, 100, None, 0).is_expired(10**12))

    def test_expiry_boundary(self):
        link = Link("abcd", URL, 100, 160, 0)
        self.assertFalse(link.is_expired(159))
        self.assertTrue(link.is_expired(160))


class PersistenceTests(unittest.TestCase):
    def test_links_survive_reopening_the_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "links.db")
            first = Store(path)
            first.create("abcd", URL, now=100)
            first.close()
            second = Store(path)
            self.addCleanup(second.close)
            self.assertEqual(second.get("abcd").url, URL)


if __name__ == "__main__":
    unittest.main()
