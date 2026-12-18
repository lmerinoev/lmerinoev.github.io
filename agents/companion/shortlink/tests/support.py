"""Shared helpers for the tests. Also puts the repository root on the
import path, so the tests run from any working directory."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from shortlink import api  # noqa: E402
from shortlink.config import Config  # noqa: E402
from shortlink.store import Store  # noqa: E402

URL = "https://example.com/a/long/path?q=1"
TOKEN = "test-admin-token"


class ApiCase(unittest.TestCase):
    """A fresh in-memory store and a config for every test."""

    def setUp(self):
        self.store = Store(":memory:")
        self.config = Config(admin_token=TOKEN)
        self.addCleanup(self.store.close)

    def call(self, method, path, body=None, now=1000, headers=None):
        request = {"method": method, "path": path}
        if body is not None:
            request["body"] = body
        if headers is not None:
            request["headers"] = headers
        return api.handle(request, self.store, self.config, now=now)

    def post(self, body, now=1000):
        return self.call("POST", "/links", body, now=now)

    def get(self, path, now=1000):
        return self.call("GET", path, now=now)
