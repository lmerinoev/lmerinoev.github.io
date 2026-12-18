import io
import json
import os
import tempfile
import unittest

import support  # noqa: F401
from shortlink import cli

URL = support.URL


class CliTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = os.path.join(tmp.name, "links.db")

    def run_cli(self, *argv, now=1000):
        out = io.StringIO()
        code = cli.main(["--db", self.db, *argv], out=out, now=now)
        return code, json.loads(out.getvalue())

    def test_add_then_resolve(self):
        code, body = self.run_cli("add", URL, "--code", "promo")
        self.assertEqual(code, 0)
        self.assertEqual(body["code"], "promo")
        code, body = self.run_cli("resolve", "promo")
        self.assertEqual((code, body["url"]), (0, URL))

    def test_stats_show_hits(self):
        self.run_cli("add", URL, "--code", "promo")
        self.run_cli("resolve", "promo")
        _, body = self.run_cli("stats", "promo")
        self.assertEqual(body["hits"], 1)

    def test_unknown_code_prints_the_error(self):
        _, body = self.run_cli("resolve", "nope")
        self.assertEqual(body, {"error": "not_found"})

    def test_expire_then_purge(self):
        self.run_cli("add", URL, "--code", "promo", now=1000)
        _, body = self.run_cli("expire", "promo", now=1100)
        self.assertEqual(body, {"expired": "promo"})
        _, body = self.run_cli("purge", now=1200)
        self.assertEqual(body, {"purged": 1})


if __name__ == "__main__":
    unittest.main()
