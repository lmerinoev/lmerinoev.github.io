EDITS = [
    ("shortlink/codes.py",
     "MIN_LENGTH = 4\n",
     "LOOKALIKE = \"0O1lI\"\n"
     "GENERATED = \"\".join(c for c in ALPHABET if c not in LOOKALIKE)\n"
     "MIN_LENGTH = 4\n"),
    ("shortlink/codes.py",
     "rng.choice(ALPHABET)", "rng.choice(GENERATED)"),
]
