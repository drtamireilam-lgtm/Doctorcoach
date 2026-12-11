import sys
import unittest
from pathlib import Path
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from surface_temporal_probe import inspect_probe, panels, rgb_digest


class TemporalProbeTests(unittest.TestCase):
    def setUp(self):
        self.crops = [Image.new('RGB', (300, 150), c) for c in ('red', 'blue', 'white')]
        ImageDraw.Draw(self.crops[1]).rectangle((0, 0, 60, 100), fill='yellow')
        self.views = panels(self.crops)
        self.rows = {k: dict(mode=k, composite=rgb_digest(v),
                             rawModelOnly=dict(knee=None, hip=None)) for k, v in self.views.items()}

    def check(self):
        report = inspect_probe(self.crops, (512, 910), self.rows)
        self.assertIsNone(report['outputPoints'])
        self.assertIsNone(report['officialJudgment'])
        self.assertFalse(report['anatomicalDepthVerified'])
        self.assertFalse(report['releaseEligible'])
        return report

    def test_partial_repeatability_cannot_create_geometry(self):
        self.rows['target']['rawModelOnly'] = dict(knee=[200, 520], hip=[730, 540])
        self.rows['mirror']['rawModelOnly'] = dict(knee=[800, 520], hip=[730, 540])
        self.assertEqual(self.check()['diagnostic'],
                         dict(knee='repeatable-proposal-only', hip='reflection-disagreement'))

    def test_mask_keeps_context(self):
        for box in ((0, 0, 384, 197), (0, 379, 384, 576)):
            self.assertEqual(self.views['mask'].crop(box).tobytes(),
                             self.views['target'].crop(box).tobytes())
        self.assertEqual(self.views['mask'].crop((0, 197, 384, 379)).getcolors(),
                         [(384*182, (110, 110, 110))])

    def test_blank_response_blocks_both(self):
        self.rows['mask']['rawModelOnly']['hip'] = [100, 400]
        self.assertEqual(self.check()['reason'], 'masked-control-failed')

    def test_wrong_panel_or_missing_point(self):
        self.rows['target']['rawModelOnly'] = dict(knee=[120, 230], hip=[730, 540])
        self.rows['mirror']['rawModelOnly']['knee'] = [880, 230]
        self.assertEqual(self.check()['diagnostic'],
                         dict(knee='outside-target', hip='one-sided-proposal'))

    def test_fail_on_mismatched_pixels(self):
        self.crops[0].paste('black', (0, 0, 80, 80))
        with self.assertRaises(ValueError):
            self.check()

    def test_identical_center_is_only_repeatable(self):
        for mode in ('target', 'mirror'):
            self.rows[mode]['rawModelOnly']['knee'] = [500, 500]
        self.assertEqual(self.check()['diagnostic']['knee'], 'repeatable-proposal-only')

    def test_missing_control(self):
        del self.rows['mask']
        with self.assertRaises(ValueError):
            self.check()

    def test_invalid_number(self):
        self.rows['target']['rawModelOnly']['hip'] = [False, 500]
        self.rows['mirror']['rawModelOnly']['hip'] = [500, 500]
        with self.assertRaises(ValueError):
            self.check()
