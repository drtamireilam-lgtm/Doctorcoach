import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import surface_motion_cycles as scout


class CyclesTests(unittest.TestCase):
    def setUp(self):
        rng = np.random.default_rng(13)
        self.bg = rng.integers(0, 256, (192, 112), np.uint8)
        self.block = rng.integers(0, 256, (54, 70), np.uint8)
        self.path = list(range(0, 61, 6)) + list(range(54, -1, -6))

    def track(self, offsets):
        frames = np.stack([self.bg]*len(offsets))
        for frame, y in zip(frames, offsets):
            frame[10+y:64+y, 21:91] = self.block
        return scout.cycles(scout.shifts(frames))

    def test_two_cycles_across_chunk_boundary(self):
        self.assertEqual(self.track([0]*9+self.path+self.path), [1.95, 4.05])

    def test_rigid_camera_pan(self):
        for axis in (0, 1):
            a = np.stack([np.roll(self.bg, y, axis) for y in self.path])
            self.assertEqual(scout.cycles(scout.shifts(a)), [])

    def test_no_turn(self):
        for path in ([0]*30, self.path[:11], self.path[10:]):
            self.assertEqual(self.track(path), [])

    def test_long_gap(self):
        self.assertEqual(self.track(self.path[:11]+[60]*8+self.path[11:]), [])

    def test_small_motion(self):
        self.assertEqual(self.track([y//3 for y in self.path]), [])

    def test_overlaps(self):
        rows = [dict(coarseTime=2, cue=None), dict(coarseTime=7, cue={})]
        self.assertEqual(scout.additional([2.1, 3.5, 7, 9, 9.8, 12], rows), [3.5, 12])

    def test_irregular_cadence(self):
        times = [i/120 for i in range(150)]
        row = scout.refine(None, times, 512, 910, .6)
        self.assertEqual(row['reason'], 'resource-bound')
        self.assertFalse(row['releaseEligible'])
        self.assertIsNone(row['cue'])
        self.assertIsNone(row['officialJudgment'])

    def test_skip_landscape_and_preserve_baseline(self):
        original = dict(sourceSha256='test', windows=[dict(coarseTime=1, cue=None, inset=dict(crop=None))])
        with patch.object(scout, 'replay', return_value=original), \
             patch.object(scout, 'frame_times', return_value=[0, 1]), \
             patch.object(scout, 'sha', return_value='test'), patch.object(scout, 'scan') as scan:
            report = scout.supplement(None, dict(width=640, height=360))
            scan.assert_not_called()
            self.assertEqual(report['cycleScan'], 'unsupported-view')
            self.assertIsNone(report['windows'][0]['cue'])
            self.assertFalse(report['anatomicalDepthVerified'])

    def test_changed_source(self):
        with patch.object(scout, 'replay', return_value=dict(sourceSha256='original', windows=[])), \
             patch.object(scout, 'frame_times', return_value=[0, 1]), \
             patch.object(scout, 'sha', return_value='changed'), patch.object(scout, 'scan', return_value=[]):
            with self.assertRaises(ValueError):
                scout.supplement(None, dict(width=360, height=640))
