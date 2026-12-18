EDITS = [
    ("shortlink/store.py",
     "\"DELETE FROM links WHERE expires_at < ?\"",
     "\"DELETE FROM links WHERE expires_at <= ?\""),
]
