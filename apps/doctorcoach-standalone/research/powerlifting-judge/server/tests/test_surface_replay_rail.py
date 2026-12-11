import sys
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image, ImageDraw, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from surface_replay_rail import stationary_warning


class FixedStripTests(unittest.TestCase):
    def setUp(self):
        self.times = [0, .06, .33, .60, .66]
        self.inset = dict(crop=[0, 0, 160, 80], contextFrames=[1, 3, 0, 4])
        self.row = dict(cue=dict(frameIndex=2), inset=self.inset)

    def scene(self, y=32, length=75, color='#434343', slope=0):
        im = Image.new('RGB', (160, 80), '#edb490')
        ImageDraw.Draw(im).polygon([(0,y),(length,y+slope),(length,y+slope+10),(0,y+10)], fill=color)
        return im

    def check(self, frames, expect):
        with patch('surface_replay_rail.auto_inset', return_value=self.inset):
            r = stationary_warning(dict(enumerate(frames)), self.times, self.row)
        self.assertEqual(r['status'], expect)
        self.assertFalse(r['visibilityVerified'])
        self.assertFalse(r['anatomicalDepthVerified'])
        self.assertIsNone(r['officialJudgment'])
        self.assertFalse(r['releaseEligible'])

    def test_partial_span_and_tilt(self):
        for im in [self.scene(), ImageOps.mirror(self.scene(slope=-7))]:
            self.check([im]*5, 'possible-fixed-strip')

    def test_short_or_colored(self):
        for im in [self.scene(length=21), self.scene(color='#a70d1b')]:
            self.check([im]*5, 'unverified')

    def test_moving_band(self):
        self.check([self.scene(i) for i in range(15, 56, 10)], 'unverified')

    def test_only_before(self):
        self.check([self.scene()]*3+[self.scene(length=10)]*2, 'unverified')

    def test_missing_at_cue(self):
        frames = [self.scene()]*5
        frames[2] = self.scene(length=8)
        self.check(frames, 'unverified')

    def test_incorrect_context(self):
        with patch('surface_replay_rail.auto_inset', return_value=dict(crop=None)):
            with self.assertRaises(ValueError):
                stationary_warning({}, self.times, self.row)
