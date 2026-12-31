import unittest

from windpractice.violin import path, vmatch, vpred


class ViolinTests(unittest.TestCase):
    def test_repeated_points_count_as_extra(self):
        self.assertEqual(vmatch([(0.4, 0.6)], [0.49, 0.50]), ([0], 1))

    def test_same_pitch_dip(self):
        # One stable pitch in MIDI cents. Place a spectral peak near the dip.
        track = dict(
            events=[dict(goal=69, start=0, end=2, coverage=1)],
            glides=[],
            points=[dict(at=0)],
        )
        observations = dict(bp=[], short=[], flux=[(1, 0.8)])
        base = vpred(track, track, observations)
        for depth, expected in [(16, [1]), (14, [])]:
            frames = [
                (i / 100, 6900, 0.98, 10 ** (-depth / 20) if i == 98 else 1)
                for i in range(201)
            ]
            self.assertEqual(path(track, frames, observations, base)["safe"], expected)

    def test_octave_veto(self):
        # A large jump may be a pitch tracking error. Require an existing anchor.
        track = dict(
            events=[
                dict(goal=60, start=0, end=1, coverage=1),
                dict(goal=72, start=1, end=2, coverage=1),
            ],
            glides=[],
            points=[dict(at=0), dict(at=None)],
        )
        observations = dict(
            bp=[(0, 1, 60, 0.9), (1, 2, 72, 0.9)], short=[], flux=[(0, 0), (1, 0.9)]
        )
        base = vpred(track, track, observations)
        frames = [(i / 100, 6000 if i < 100 else 7200, 0.98, 1) for i in range(201)]
        result = path(track, frames, observations, base)
        self.assertEqual(result["dual"], [1])
        self.assertEqual(result["safe"], [])
