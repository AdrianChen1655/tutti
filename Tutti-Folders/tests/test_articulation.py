import unittest

import numpy as np

from windpractice.articulation import boundary, envelope, three_point, trends


class ArticulationTests(unittest.TestCase):
    def test_affine(self):
        self.assertAlmostEqual(three_point(10, 10.9, 11.2, 1.5, 0.5), 0)
        self.assertAlmostEqual(three_point(10, 10.86, 11.2, 1.5, 0.5), -40)
        with self.assertRaises(ValueError):
            three_point(10, 9, 11, 1, 1)

    def test_gap(self):
        y = np.ones(1000)
        y[400:500] = 0
        for gain in (1, 0.02):
            x = boundary(y * gain, 0.001, (0.15, 0.4), (0.50, 0.9))
            self.assertAlmostEqual(x["gap"], 100, delta=2)
            self.assertAlmostEqual(x["on"], 0.5, delta=0.001)
        y[:] = 1
        self.assertIsNone(boundary(y, 0.001, (0.15, 0.4), (0.4, 0.9))["gap"])

    def test_no_invented_beat(self):
        bars = [
            dict(b=i, start=i, end=i + 1, safe=True, bpm=v)
            for i, v in enumerate([100, 105, 110, 112])
        ]
        trends(bars)
        self.assertEqual(bars[1]["drift"], 10)
        bars[0]["safe"] = False
        trends(bars)
        self.assertIsNone(bars[1]["drift"])
        bars.pop(1)
        trends(bars)
        self.assertTrue(all(g["pace"] is None for g in bars))

    def test_envelope(self):
        x, h = envelope(np.zeros(44100), 44100)
        self.assertEqual(max(x), 0)
        self.assertAlmostEqual(h, 0.0025, delta=0.00001)
