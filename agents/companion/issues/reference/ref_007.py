"""Reference for issue #7: code, docs and tests as three parts."""
RATELIMIT = '''"""A token bucket per client."""
import math


def take(buckets, client, per_minute, burst, now):
    """Take one token for client. Returns (allowed, retry_after)."""
    rate = per_minute / 60
    tokens, last = buckets.get(client, (float(burst), now))
    tokens = min(float(burst), tokens + (now - last) * rate)
    if tokens >= 1:
        buckets[client] = (tokens - 1, now)
        return True, 0
    buckets[client] = (tokens, now)
    return False, max(1, math.ceil((1 - tokens) / rate))
'''

TESTS = '''from support import URL, ApiCase
from shortlink.config import Config


class RateLimitTests(ApiCase):
    def setUp(self):
        super().setUp()
        self.config = Config(rate_limit=60, rate_burst=2)
        self.store.create("promo", URL, 900)

    def hit(self, now, client="a"):
        request = {"method": "GET", "path": "/promo", "client": client}
        from shortlink import api
        return api.handle(request, self.store, self.config, now=now)

    def test_burst_then_429(self):
        self.assertEqual(self.hit(1000)[0], 200)
        self.assertEqual(self.hit(1000)[0], 200)
        self.assertEqual(self.hit(1000), (
            429, {"error": "rate_limited", "retry_after": 1}))
        self.assertEqual(self.store.get("promo").hits, 2)

    def test_refill_and_separate_clients(self):
        for _ in range(3):
            self.hit(1000)
        self.assertEqual(self.hit(1000, client="b")[0], 200)
        self.assertEqual(self.hit(1001)[0], 200)
        self.assertEqual(self.hit(1001)[0], 429)
'''

NEW_FILES = {
    "shortlink/ratelimit.py": RATELIMIT,
    "tests/test_ratelimit.py": TESTS,
}

EDITS = [
    ("shortlink/config.py",
     "    admin_token: str = \"\"       # required by DELETE /links/{code}\n",
     "    admin_token: str = \"\"       # required by DELETE /links/{code}\n"
     "    rate_limit: int = 0         # requests per minute; 0 is off\n"
     "    rate_burst: int = 10        # capacity of a client's bucket\n"),
    ("shortlink/store.py",
     "        self._db.executescript(SCHEMA.read_text())\n",
     "        self._db.executescript(SCHEMA.read_text())\n"
     "        self.buckets = {}   # rate-limit state, one entry a client\n"),
    ("shortlink/api.py",
     "from . import codes\n", "from . import codes, ratelimit\n"),
    ("shortlink/api.py",
     "    method = request.get(\"method\", \"GET\")\n",
     "    if config.rate_limit > 0:\n"
     "        allowed, wait = ratelimit.take(\n"
     "            store.buckets, request.get(\"client\", \"anonymous\"),\n"
     "            config.rate_limit, config.rate_burst, now)\n"
     "        if not allowed:\n"
     "            return 429, {\"error\": \"rate_limited\",\n"
     "                         \"retry_after\": wait}\n"
     "    method = request.get(\"method\", \"GET\")\n"),
    ("docs/api.md",
     "## POST /links\n",
     "## Rate limiting\n\n"
     "Each client (`request[\"client\"]`, or `anonymous`) has a token\n"
     "bucket. `rate_limit` is the sustained number of requests per\n"
     "minute (`0` switches limiting off) and `rate_burst` is the bucket\n"
     "capacity. A request without a token gets `429` with\n"
     "`{\"error\": \"rate_limited\", \"retry_after\": seconds}` and has\n"
     "no other effect.\n\n"
     "## POST /links\n"),
]
