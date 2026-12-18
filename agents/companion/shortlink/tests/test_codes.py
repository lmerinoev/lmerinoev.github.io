import random
import unittest

import support  # noqa: F401
from shortlink import codes


class GenerateTests(unittest.TestCase):
    def test_default_length_is_six(self):
        self.assertEqual(len(codes.generate()), 6)

    def test_uses_only_the_alphabet(self):
        code = codes.generate(200, random.Random(1))
        self.assertTrue(set(code) <= set(codes.ALPHABET))

    def test_seeded_rng_is_reproducible(self):
        first = codes.generate(8, random.Random(42))
        second = codes.generate(8, random.Random(42))
        self.assertEqual(first, second)


class IsValidTests(unittest.TestCase):
    def test_accepts_letters_digits_dash_underscore(self):
        self.assertTrue(codes.is_valid("spring-sale_2026"))

    def test_rejects_wrong_lengths(self):
        self.assertFalse(codes.is_valid("abc"))
        self.assertTrue(codes.is_valid("a" * 32))
        self.assertFalse(codes.is_valid("a" * 33))

    def test_rejects_other_characters(self):
        for bad in ("has space", "semi;colon", "slash/x", "dot.dot"):
            self.assertFalse(codes.is_valid(bad), bad)

    def test_rejects_non_strings(self):
        for bad in (None, 123456, ["abcd"]):
            self.assertFalse(codes.is_valid(bad), repr(bad))


if __name__ == "__main__":
    unittest.main()
