"""Short-code generation and validation."""
import random
import string

ALPHABET = string.ascii_letters + string.digits
MIN_LENGTH = 4
MAX_LENGTH = 32


def generate(length=6, rng=None):
    """Return a random code. Pass a seeded random.Random for tests."""
    rng = rng or random
    return "".join(rng.choice(ALPHABET) for _ in range(length))


def is_valid(code):
    """True if code is acceptable as a custom alias."""
    if not isinstance(code, str):
        return False
    if not MIN_LENGTH <= len(code) <= MAX_LENGTH:
        return False
    return all(ch in ALPHABET or ch in "-_" for ch in code)
