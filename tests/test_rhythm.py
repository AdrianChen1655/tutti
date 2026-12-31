import unittest

import numpy as np

from windpractice.rhythm import attack_evidence, compare_windows, placement


class RhythmTests(unittest.TestCase):
    def test_rhythm_independent_of_tempo_and_offset(self):
        beats = np.array([0, 1 / 3, 2 / 3, 1, 1.75, 2, 3, 4])
        for sec in [0.44, 0.6, 0.8]:
            for j in range(1, len(beats) - 1):
                p = placement(beats, 37 + beats * sec, j)
                self.assertAlmostEqual(p.grid_ms, 0)
                self.assertAlmostEqual(p.nearby_ms, 0)

    def test_target_cannot_move_reference(self):
        for delta in [-0.06, 0.045]:
            p = placement([0, 1, 2, 4], [10, 10.5 + delta, 11, 12], 1)
            self.assertAlmostEqual(p.support_ms(), 1000 * delta)

    def test_opposite_references_abstain(self):
        p = placement([0, 1.5, 2, 3, 4], [133.053, 134.035, 134.4, 134.993, 135.642], 1)
        self.assertAlmostEqual(p.grid_ms, 11.125)
        self.assertAlmostEqual(p.nearby_ms, -28.25)
        self.assertEqual(p.support_ms(), 0)

    def test_both_windows_needed(self):
        def measured(t):
            return placement([0, 1, 2, 4], [0, t, 1, 2], 1)

        self.assertEqual(compare_windows(measured(0.45), measured(0.55)), 0)
        self.assertAlmostEqual(compare_windows(measured(0.42), measured(0.45)), -50)

    def test_invalid_or_missing_anchors(self):
        self.assertIsNone(placement([0, 1], [1, 2], 0))
        for arr in ([0, 0, 1], [1, 3, 2], [1, np.nan, 3], [1, 2]):
            with self.assertRaises(ValueError):
                placement([0, 1, 2], arr, 1)

    def test_level_and_pitch_can_separate(self):
        rms = np.zeros(100)
        rms[35:] = 0.2
        rms[47:] = 1
        pitch = np.full(100, 50.0)
        pitch[36:38] = 55
        pitch[44:] = 55

        def run(prev):
            return attack_evidence(pitch, np.ones(100), rms, 0.005, 55, 0.2, 0.4, prev)

        a = run(0.1)
        self.assertAlmostEqual(a["rise"], 0.175)
        self.assertAlmostEqual(a["pitch_time"], 0.22)
        self.assertAlmostEqual(a["half"], 0.235)
        self.assertIsNone(run(0.195)["rise"])
        rms[:] = 0
        self.assertIsNone(run(0.1)["pitch_time"])
