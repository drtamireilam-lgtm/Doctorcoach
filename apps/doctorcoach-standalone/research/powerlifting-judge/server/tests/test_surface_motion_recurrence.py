import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from surface_motion_recurrence import predict, _intervals, diagnose


class Recurrence(unittest.TestCase):
    def setUp(self):
        self.frames = np.full((330, 84, 48), 45, dtype=np.uint8)
        self.times = [i/30 for i in range(len(self.frames))]
        self.guides = [63, 163]
        self.target = 274
        for i in self.guides + [self.target]:
            for shift in range(-22, 23):
                y = 54-round(shift**2/10)
                self.frames[i+shift, y:y+15, 12:34] = 210

    def test_interior_recurrence_without_target_time(self):
        self.assertEqual(predict(self.frames, self.times, self.guides), [(274, 274)])
        self.frames[220:] = np.roll(self.frames[220:], 2, axis=2)
        self.assertEqual(predict(self.frames, self.times, self.guides), [(274, 274)])

    def test_no_return_or_still_scene(self):
        for i in range(221, 330):
            self.frames[i].fill(45)
            y = (i-221)//2
            self.frames[i, y:y+15, 12:34] = 210
        self.assertEqual(predict(self.frames, self.times, self.guides), [])
        self.frames[:] = self.frames[63]
        self.assertEqual(predict(self.frames, self.times, self.guides), [])

    def test_guard_bands_and_single_reference(self):
        scores = np.zeros((330, 2))
        scores[[17, 63, 163, 206, 311]] = 1
        scores[270, 0] = 1
        self.assertEqual(_intervals(scores, self.guides), [])

    def test_disagreement_or_tied_maxima(self):
        scores = np.zeros((330, 2))
        scores[270:274] = .75
        self.assertEqual(_intervals(scores, self.guides), [])
        scores[270, 0] = .8
        scores[275, 1] = .8
        self.assertEqual(_intervals(scores, self.guides), [])
        scores[275, 1] = 0
        scores[272, 1] = .8
        self.assertEqual(_intervals(scores, self.guides), [(270, 272)])

    def test_bad_inputs(self):
        for anchors in [[True, 250], [63], [63, 64], [63, 63], [63, 330], [-1, 63]]:
            with self.assertRaises(ValueError):
                predict(self.frames, self.times, anchors)
        for bad in [self.times[:-1], [i/25 for i in range(330)], [float('nan')]*330]:
            with self.assertRaises(ValueError):
                predict(self.frames, bad, self.guides)
        with self.assertRaises(ValueError):
            diagnose(Path(__file__), dict(schema='dc-private-cycle-replay-v1', sourceSha256='wrong'))
