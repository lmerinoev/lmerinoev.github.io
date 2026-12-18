"""The fix for issue #19: stats must read, not resolve."""
EDITS = [
    ("shortlink/api.py",
     "def link_stats(store, code, now):\n"
     "    link = store.resolve(code, now)\n",
     "def link_stats(store, code, now):\n"
     "    link = store.get(code)\n"),
]
