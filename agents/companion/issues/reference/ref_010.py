EDITS = [
    ("shortlink/cli.py",
     "    return 0\n\n\nif __name__",
     "    return 1 if status >= 400 else 0\n\n\nif __name__"),
]
