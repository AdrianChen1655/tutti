import unittest

from threshold import original, padded, shift


class OnsetThreshold(unittest.TestCase):
    def test_switch(self):
        self.assertLess(padded.duration, 0.3)
        self.assertGreater(original.duration, 0.3)
        self.assertAlmostEqual(shift(lambda x: x.duration >= 0.3), 31.43, places=2)

    def test_keep_same_reference(self):
        for choice in (False, True):
            self.assertAlmostEqual(shift(lambda x: choice), -44000 / 44100)
