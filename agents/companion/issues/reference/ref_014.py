EDITS = [
    ("shortlink/api.py",
     "    body = request.get(\"body\") or {}\n",
     "    body = request.get(\"body\")\n"
     "    if body is None:\n"
     "        body = {}\n"
     "    if not isinstance(body, dict):\n"
     "        return 400, {\"error\": \"invalid_body\"}\n"),
]
