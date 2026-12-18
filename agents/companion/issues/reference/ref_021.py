EDITS = [
    ("shortlink/api.py",
     "f\"{config.base_url}/{link.code}\"",
     "f\"{config.base_url.rstrip('/')}/{link.code}\""),
]
