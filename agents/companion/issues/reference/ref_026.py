AUTH = "headers.get(\"Authorization\")"
EDITS = [
    ("shortlink/api.py",
     f"    if {AUTH} != f\"Bearer {{config.admin_token}}\":\n",
     "    expected = f\"Bearer {config.admin_token}\"\n"
     f"    if not config.admin_token or {AUTH} != expected:\n"),
]
