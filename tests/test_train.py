import unittest

from windpractice.train import evaluate, synthetic_rows


class SplitTests(unittest.TestCase):
    def test_disjoint_takes(self):
        rows = list(synthetic_rows())
        rows[-1]["take"] = "A"
        with self.assertRaisesRegex(ValueError, "both groups"):
            evaluate(rows, "A", "B")

    def test_missing_date(self):
        with self.assertRaisesRegex(ValueError, "different dates"):
            evaluate(list(synthetic_rows()), "A", "C")
