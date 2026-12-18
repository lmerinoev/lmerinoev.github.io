import unittest

from support import TOKEN, URL, ApiCase


class CreateTests(ApiCase):
    def test_create_returns_201_and_the_link(self):
        status, body = self.post({"url": URL, "code": "promo"})
        self.assertEqual(status, 201)
        self.assertEqual(body, {
            "code": "promo",
            "url": URL,
            "short_url": "http://sho.rt/promo",
            "expires_at": None,
        })

    def test_create_generates_a_code(self):
        status, body = self.post({"url": URL})
        self.assertEqual(status, 201)
        self.assertEqual(len(body["code"]), self.config.code_length)

    def test_create_with_ttl(self):
        status, body = self.post({"url": URL, "ttl": 60}, now=1000)
        self.assertEqual(status, 201)
        self.assertEqual(body["expires_at"], 1060)

    def test_invalid_urls_are_rejected(self):
        for bad in (None, "", "example.com", "ftp://example.com/x",
                    "javascript:alert(1)", "http://", 42):
            status, body = self.post({"url": bad})
            self.assertEqual(status, 400, repr(bad))
            self.assertEqual(body, {"error": "invalid_url"})

    def test_invalid_code_is_rejected(self):
        status, body = self.post({"url": URL, "code": "a b"})
        self.assertEqual((status, body), (400, {"error": "invalid_code"}))

    def test_non_integer_ttl_is_rejected(self):
        status, body = self.post({"url": URL, "ttl": "soon"})
        self.assertEqual((status, body), (400, {"error": "invalid_ttl"}))

    def test_duplicate_code_is_a_conflict(self):
        self.post({"url": URL, "code": "promo"})
        status, body = self.post({"url": URL, "code": "promo"})
        self.assertEqual((status, body), (409, {"error": "code_taken"}))


class ResolveTests(ApiCase):
    def test_resolve_returns_the_target(self):
        self.post({"url": URL, "code": "promo"})
        status, body = self.get("/promo")
        self.assertEqual((status, body), (200, {"code": "promo", "url": URL}))

    def test_unknown_code_is_404(self):
        self.assertEqual(self.get("/nope"), (404, {"error": "not_found"}))

    def test_link_resolves_before_it_expires(self):
        self.post({"url": URL, "code": "promo", "ttl": 60}, now=1000)
        status, _ = self.get("/promo", now=1030)
        self.assertEqual(status, 200)

    def test_expired_link_returns_410(self):
        self.post({"url": URL, "code": "promo", "ttl": 60}, now=1000)
        status, body = self.get("/promo", now=1061)
        self.assertEqual(status, 410)
        self.assertEqual(body, {"error": "expired"})


class StatsTests(ApiCase):
    def test_stats_report_hits(self):
        self.post({"url": URL, "code": "promo"}, now=1000)
        for now in (1001, 1002, 1003):
            self.get("/promo", now=now)
        status, body = self.get("/links/promo/stats", now=1004)
        self.assertEqual(status, 200)
        self.assertEqual(body["hits"], 3)
        self.assertEqual(body["created_at"], 1000)
        self.assertIsNone(body["expires_at"])
        self.assertFalse(body["expired"])

    def test_stats_flag_an_expired_link(self):
        self.post({"url": URL, "code": "promo", "ttl": 60}, now=1000)
        status, body = self.get("/links/promo/stats", now=2000)
        self.assertEqual(status, 200)
        self.assertTrue(body["expired"])

    def test_stats_for_unknown_code_is_404(self):
        status, _ = self.get("/links/nope/stats")
        self.assertEqual(status, 404)


class DeleteTests(ApiCase):
    def delete(self, code, token=None):
        headers = {"Authorization": f"Bearer {token}"} if token else None
        return self.call("DELETE", f"/links/{code}", headers=headers)

    def test_delete_requires_the_admin_token(self):
        self.post({"url": URL, "code": "promo"})
        self.assertEqual(self.delete("promo")[0], 401)
        self.assertEqual(self.delete("promo", "wrong")[0], 401)
        self.assertEqual(self.get("/promo")[0], 200)

    def test_delete_removes_the_link(self):
        self.post({"url": URL, "code": "promo"})
        self.assertEqual(self.delete("promo", TOKEN), (204, None))
        self.assertEqual(self.get("/promo")[0], 404)

    def test_delete_unknown_code_is_404(self):
        self.assertEqual(self.delete("nope", TOKEN)[0], 404)


class RoutingTests(ApiCase):
    def test_unknown_routes_are_404(self):
        for method, path in (("GET", "/"), ("PUT", "/links"),
                             ("GET", "/links/promo/other"),
                             ("POST", "/links/promo")):
            self.assertEqual(self.call(method, path)[0], 404, path)


if __name__ == "__main__":
    unittest.main()
