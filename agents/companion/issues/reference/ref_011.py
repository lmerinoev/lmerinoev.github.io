EDITS = [
    ("shortlink/api.py",
     "    if method == \"GET\" and len(parts) == 1:\n",
     "    if method == \"GET\" and parts == [\"health\"]:\n"
     "        links = store.stats(now)[\"links\"]\n"
     "        return 200, {\"status\": \"ok\", \"links\": links}\n"
     "    if method == \"GET\" and len(parts) == 1:\n"),
    ("shortlink/codes.py",
     "    if not MIN_LENGTH <= len(code) <= MAX_LENGTH:\n",
     "    if code == \"health\":\n"
     "        return False\n"
     "    if not MIN_LENGTH <= len(code) <= MAX_LENGTH:\n"),
    ("docs/api.md",
     "## DELETE /links/{code}\n",
     "## GET /health\n\n"
     "- `200` with `{\"status\": \"ok\", \"links\": n}`, where `n` is the\n"
     "  number of stored links. The code `health` is reserved.\n\n"
     "## DELETE /links/{code}\n"),
]
