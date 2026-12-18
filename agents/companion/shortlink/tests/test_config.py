import unittest

import support  # noqa: F401
from shortlink.config import Config, from_env


class ConfigTests(unittest.TestCase):
    def test_defaults(self):
        config = Config()
        self.assertEqual(config.code_length, 6)
        self.assertEqual(config.default_ttl, 0)
        self.assertEqual(config.max_url_length, 2048)
        self.assertEqual(config.admin_token, "")

    def test_from_env_with_nothing_set(self):
        config = from_env({})
        self.assertEqual(config.db_path, "shortlink.db")
        self.assertEqual(config.base_url, "http://sho.rt")

    def test_from_env_reads_variables(self):
        config = from_env({
            "SHORTLINK_DB": "/tmp/x.db",
            "SHORTLINK_BASE_URL": "https://s.example",
            "SHORTLINK_CODE_LENGTH": "8",
            "SHORTLINK_DEFAULT_TTL": "3600",
            "SHORTLINK_ADMIN_TOKEN": "abc",
        })
        self.assertEqual(config.db_path, "/tmp/x.db")
        self.assertEqual(config.base_url, "https://s.example")
        self.assertEqual(config.code_length, 8)
        self.assertEqual(config.default_ttl, 3600)
        self.assertEqual(config.admin_token, "abc")


if __name__ == "__main__":
    unittest.main()
