"""The HTTP-shaped API as plain functions.

A request is a dict with "method", "path" and optionally "body" (a
dict) and "headers" (a dict). Every handler returns (status, body).
No network is involved, so the whole API can be tested in memory.
"""
import time
from urllib.parse import urlsplit

from . import codes
from .store import CodeTaken

NOT_FOUND = (404, {"error": "not_found"})


def handle(request, store, config, now=None):
    """Route one request to its handler. Returns (status, body)."""
    now = int(time.time()) if now is None else now
    method = request.get("method", "GET")
    parts = [p for p in request.get("path", "/").split("/") if p]
    if method == "POST" and parts == ["links"]:
        return create_link(request, store, config, now)
    if method == "GET" and len(parts) == 1:
        return resolve(store, parts[0], now)
    if method == "GET" and len(parts) == 3:
        if parts[0] == "links" and parts[2] == "stats":
            return link_stats(store, parts[1], now)
    if method == "DELETE" and len(parts) == 2 and parts[0] == "links":
        return delete_link(request, store, config, parts[1])
    return NOT_FOUND


def valid_url(url):
    """True for an absolute http or https URL."""
    if not isinstance(url, str):
        return False
    parts = urlsplit(url)
    return parts.scheme in ("http", "https") and bool(parts.netloc)


def create_link(request, store, config, now):
    body = request.get("body") or {}
    url = body.get("url")
    if not valid_url(url):
        return 400, {"error": "invalid_url"}
    ttl = body.get("ttl", config.default_ttl)
    if not isinstance(ttl, int):
        return 400, {"error": "invalid_ttl"}
    code = body.get("code")
    if code is not None and not codes.is_valid(code):
        return 400, {"error": "invalid_code"}
    try:
        link = insert(store, config, code, url, now, ttl)
    except CodeTaken:
        return 409, {"error": "code_taken"}
    return 201, {
        "code": link.code,
        "url": link.url,
        "short_url": f"{config.base_url}/{link.code}",
        "expires_at": link.expires_at,
    }


def insert(store, config, code, url, now, ttl):
    """Create the link, generating a free code when none is given."""
    if code is not None:
        return store.create(code, url, now, ttl)
    for _ in range(5):
        candidate = codes.generate(config.code_length)
        try:
            return store.create(candidate, url, now, ttl)
        except CodeTaken:
            continue
    raise CodeTaken("no free code found")


def resolve(store, code, now):
    link = store.resolve(code, now)
    if link is None:
        return NOT_FOUND
    return 200, {"code": link.code, "url": link.url}


def link_stats(store, code, now):
    link = store.resolve(code, now)
    if link is None:
        return NOT_FOUND
    return 200, {
        "code": link.code,
        "url": link.url,
        "hits": link.hits,
        "created_at": link.created_at,
        "expires_at": link.expires_at,
        "expired": link.is_expired(now),
    }


def delete_link(request, store, config, code):
    headers = request.get("headers") or {}
    if headers.get("Authorization") != f"Bearer {config.admin_token}":
        return 401, {"error": "unauthorized"}
    if not store.delete(code):
        return NOT_FOUND
    return 204, None
