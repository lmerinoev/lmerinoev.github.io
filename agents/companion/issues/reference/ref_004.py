EDITS = [
    ("shortlink/api.py",
     "    if not valid_url(url):\n",
     "    if not valid_url(url) or len(url) > config.max_url_length:\n"),
]
