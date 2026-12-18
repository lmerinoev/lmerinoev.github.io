"""The smallest fix for issue #3: two lines in one file."""
EDITS = [
    ("shortlink/api.py",
     "        return NOT_FOUND\n"
     "    return 200, {\"code\": link.code, \"url\": link.url}\n",
     "        return NOT_FOUND\n"
     "    if link.is_expired(now):\n"
     "        return 410, {\"error\": \"expired\"}\n"
     "    return 200, {\"code\": link.code, \"url\": link.url}\n"),
]
