import sys
import unittest
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from surface_replay_neighbors import comparison, inspect_neighbors
from surface_replay_obstruction import screen, rgb_digest


class NeighborTests(unittest.TestCase):
    def prepare(self, flagged=(), rate=30):
        times = [n/rate for n in range(21)]
        pixels = {i:Image.new('RGB',(160,280),'#e7e7e7') for i in range(len(times))}
        for i in flagged:
            ImageDraw.Draw(pixels[i]).ellipse((42,99,122,179),fill='#cc201f')
        frame = pixels[10]
        crop = [20,120,140,180]
        row = dict(cue=dict(frameIndex=10, timestamp=times[10],sourceFrameRgbSha256=rgb_digest(frame)),
                   inset=dict(method='motion-only',crop=crop,cropRgbSha256=rgb_digest(frame.crop(crop))))
        row['screen'] = screen(frame,10,row)
        return pixels,times,row

    def test_persistent_interference(self):
        p,t,w = self.prepare(range(7,14))
        r = inspect_neighbors(p,t,w)
        self.assertEqual(r['status'],'persistent-warning')
        self.assertEqual(r['warningFrames'],7)
        self.assertFalse(r['visibilityVerified'])
        self.assertFalse(r['releaseEligible'])

    def test_neighbor_only_warning_preserves_original(self):
        p,t,w = self.prepare([8,13])
        w['neighbors'] = inspect_neighbors(p,t,w)
        self.assertEqual(w['neighbors']['status'],'intermittent-warning')
        self.assertEqual(w['screen']['status'],'unverified')
        self.assertEqual([v[0] for v in comparison(p,t,w)],[t[7],t[10],t[13]])
        self.assertEqual(w['cue']['frameIndex'],10)

    def test_timing_is_not_fixed_to_30fps(self):
        p,t,w = self.prepare(rate=60)
        r = inspect_neighbors(p,t,w)
        self.assertEqual(len(r['frames']),13)
        self.assertEqual(r['status'],'unverified')
        self.assertFalse(r['anatomicalDepthVerified'])

    def test_missing_pixel_or_timestamp(self):
        p,t,w = self.prepare()
        del p[8]
        self.assertEqual(inspect_neighbors(p,t,w)['status'],'insufficient-context')
        t[5] = t[6]
        with self.assertRaises(ValueError):
            inspect_neighbors(p,t,w)

    def test_detect_mutated_neighbor(self):
        p,t,w = self.prepare()
        w['neighbors'] = inspect_neighbors(p,t,w)
        p[9].putpixel((5,5),(5,5,5))
        with self.assertRaises(ValueError):
            comparison(p,t,w)

    def test_no_inset_is_never_inferred(self):
        self.assertEqual(inspect_neighbors({},[],{})['status'],'no-inset')
