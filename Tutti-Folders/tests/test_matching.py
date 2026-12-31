import unittest

from windpractice.matching import pair


def events(times):
    return [(t, t + 0.045, 50) for t in times]


class Matching(unittest.TestCase):
    def test_boundary(self):
        self.assertEqual(pair(events([1]), events([1.025]), 25)[0][0], 0)
        self.assertAlmostEqual(pair(events([1]), events([0.975]), 25)[0][1], -25)
        self.assertFalse(pair(events([1]), events([1.0251]), 25))

    def test_wrong_pitch_and_empty(self):
        self.assertFalse(pair(events([0]), [(0, 1, 51)], 25))
        self.assertFalse(pair([], events([0]), 25))
        self.assertFalse(pair(events([0]), [], 25))

    def test_no_double_use(self):
        self.assertEqual(list(pair(events([0.1, 0.145]), events([0.124]), 25)), [1])

    def test_cardinality_before_distance(self):
        # Nearest-first assignment would lose the second event.
        result = pair(events([0.1, 0.13]), events([0.076, 0.11]), 25)
        self.assertEqual([result[i][0] for i in range(2)], [0, 1])
