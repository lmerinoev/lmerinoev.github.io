"""Command-line client for a local shortlink database.

Usage: python3 -m shortlink.cli [--db PATH] COMMAND [ARGS]
Commands: add URL [--code CODE] [--ttl SECONDS], resolve CODE,
stats CODE, expire CODE, purge, totals.
"""
import argparse
import json
import sys
import time

from . import api
from .config import from_env
from .store import Store


def build_parser():
    parser = argparse.ArgumentParser(prog="shortlink")
    parser.add_argument("--db", help="database file (default: from env)")
    commands = parser.add_subparsers(dest="command", required=True)
    add = commands.add_parser("add", help="create a short link")
    add.add_argument("url")
    add.add_argument("--code")
    add.add_argument("--ttl", type=int)
    for name in ("resolve", "stats", "expire"):
        commands.add_parser(name).add_argument("code")
    commands.add_parser("purge", help="delete expired links")
    commands.add_parser("totals", help="counts for the whole store")
    return parser


def run_command(args, store, config, now):
    """Return (status, body) for one parsed command."""
    if args.command == "add":
        body = {"url": args.url}
        if args.code:
            body["code"] = args.code
        if args.ttl is not None:
            body["ttl"] = args.ttl
        request = {"method": "POST", "path": "/links", "body": body}
        return api.handle(request, store, config, now)
    if args.command == "resolve":
        request = {"method": "GET", "path": f"/{args.code}"}
        return api.handle(request, store, config, now)
    if args.command == "stats":
        request = {"method": "GET", "path": f"/links/{args.code}/stats"}
        return api.handle(request, store, config, now)
    if args.command == "expire":
        if store.expire(args.code, now):
            return 200, {"expired": args.code}
        return api.NOT_FOUND
    if args.command == "purge":
        return 200, {"purged": store.purge_expired(now)}
    return 200, store.stats(now)


def main(argv=None, out=None, now=None):
    args = build_parser().parse_args(argv)
    config = from_env()
    store = Store(args.db or config.db_path)
    now = int(time.time()) if now is None else now
    status, body = run_command(args, store, config, now)
    store.close()
    print(json.dumps(body), file=out or sys.stdout)
    return 0


if __name__ == "__main__":
    sys.exit(main())
