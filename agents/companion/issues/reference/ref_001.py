EDITS = [
    ("shortlink/codes.py",
     "MAX_LENGTH = 32\n",
     "MAX_LENGTH = 32\nRESERVED = (\"links\",)\n"),
    ("shortlink/codes.py",
     "    if not MIN_LENGTH <= len(code) <= MAX_LENGTH:\n",
     "    if code in RESERVED:\n"
     "        return False\n"
     "    if not MIN_LENGTH <= len(code) <= MAX_LENGTH:\n"),
]
