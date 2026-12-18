# shortlink API

All bodies are JSON objects. Times are integer epoch seconds (UTC).
Errors have the shape `{"error": "<name>"}`.

The API is a set of plain functions. `shortlink.api.handle(request,
store, config, now=None)` takes a request dict and returns
`(status, body)`. A request dict has `method`, `path`, and optionally
`body` and `headers`.

## POST /links

Create a short link.

Request body:

| Field  | Type    | Required | Meaning                                  |
|--------|---------|----------|------------------------------------------|
| `url`  | string  | yes      | Absolute `http` or `https` URL           |
| `code` | string  | no       | Custom code. Generated when omitted      |
| `ttl`  | integer | no       | Lifetime in seconds. `0` means no expiry |

Rules:

- `url` must have an `http` or `https` scheme and a host, and be at
  most `max_url_length` characters long (default 2048).
- A custom `code` is 4 to 32 characters from letters, digits, `-` and
  `_`. Names of API routes (`links`) are reserved and are rejected.
- Generated codes use letters and digits, without the look-alike
  characters `0`, `O`, `1`, `l` and `I`. Custom codes may use them.
- `ttl` must be an integer greater than or equal to zero. When it is
  omitted, `default_ttl` from the configuration applies.
- The body must be a JSON object.

Responses:

- `201` with `{"code", "url", "short_url", "expires_at"}`.
  `expires_at` is `null` for a link that never expires.
- `400` with `invalid_url`, `invalid_code`, `invalid_ttl` or
  `invalid_body`.
- `409` with `code_taken` when the custom code is in use.

## GET /{code}

Resolve a code. Every successful resolve counts as one hit.

- `200` with `{"code", "url"}`.
- `404` with `not_found` for an unknown code.
- `410` with `expired` once the link has expired. A link created at
  time `t` with `ttl` seconds is expired from `t + ttl` onwards,
  including the second `t + ttl` itself. The body of a `410` response
  does not contain the target URL.

## GET /links/{code}/stats

Read the statistics of one link. Reading statistics is not a hit.

- `200` with `{"code", "url", "hits", "created_at", "expires_at",
  "expired"}`.
- `404` with `not_found`.

## DELETE /links/{code}

Remove a link. Requires the header `Authorization: Bearer <token>`,
where the token equals `admin_token` in the configuration. When no
admin token is configured, deletion is disabled and every request is
answered with `401`.

- `200` with `{"deleted": true}`.
- `401` with `unauthorized`.
- `404` with `not_found`.

## Command line

    python3 -m shortlink.cli --db links.db add https://example.com/a
    python3 -m shortlink.cli --db links.db resolve CODE
    python3 -m shortlink.cli --db links.db stats CODE
    python3 -m shortlink.cli --db links.db expire CODE
    python3 -m shortlink.cli --db links.db purge
    python3 -m shortlink.cli --db links.db totals

Each command prints one JSON object. The exit status is `0` on success
and `1` when the response is an error.
