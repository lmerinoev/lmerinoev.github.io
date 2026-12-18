# shortlink

A small URL shortener: a SQLite store, a JSON API written as plain
functions, and a command-line client. Standard library only.

    shortlink/config.py    configuration from SHORTLINK_* variables
    shortlink/codes.py     short-code generation and validation
    shortlink/store.py     SQLite storage (schema in schema.sql)
    shortlink/api.py       request dict in, (status, body) out
    shortlink/cli.py       command-line client
    docs/api.md            the API contract
    tests/                 unit tests

Run the tests from this directory:

    python3 -m unittest discover -s tests

The API contract in `docs/api.md` is the reference. Where the code and
the contract disagree, the open issues say which one is wrong.
