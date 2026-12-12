import sys
import unittest
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from surface_replay_zoom import auto_inset, rgb_digest


class ReplayZoomTests(unittest.TestCase):
    times = [n/30 for n in range(25)]

    def fixture(self, x=40, y=124):
        frames = {}
        for i in (2, 4, 12, 20, 22):
            im = Image.new('RGB', (144, 256), '#181818')
            z = y - abs(i-12)*2
            ImageDraw.Draw(im).rectangle((x-20,z-15,x+20,z+15),fill='white')
            frames[i] = im
        return frames

    def inset(self, frames):
        cue = dict(frameIndex=12, timestamp=.4, sourceFrameRgbSha256=rgb_digest(frames[12]))
        return auto_inset(frames, self.times, cue)

    def test_motion_translation_and_binding(self):
        a = self.fixture()
        b = self.fixture(104, 150)
        first = self.inset(a)
        second = self.inset(b)
        self.assertEqual(first['cropRgbSha256'], rgb_digest(a[12].crop(first['crop'])))
        self.assertGreater(second['crop'][0], first['crop'][0]+30)
        self.assertEqual(second['crop'][1] - first['crop'][1], 26)
        self.assertEqual(first['method'], 'motion-only')
        self.assertEqual(set(first['contextFrames']), {2,4,20,22})

    def test_reflection(self):
        a = self.fixture()
        b = {k:ImageOps.mirror(v) for k,v in a.items()}
        self.assertLessEqual(abs(144-self.inset(a)['crop'][2]-self.inset(b)['crop'][0]),1)

    def test_no_cue_no_zoom(self):
        self.assertIsNone(auto_inset({}, [], None)['crop'])

    def test_static_and_full_flash(self):
        a = self.fixture()
        for color in ('black','white'):
            single = Image.new('RGB',(144,256),color)
            b = dict.fromkeys(a, single)
            self.assertIsNone(self.inset(b)['crop'])
            b[12] = ImageOps.invert(single)
            self.assertIsNone(self.inset(b)['crop'])

    def test_inconsistent_motion(self):
        a = self.fixture()
        b = self.fixture(104,170)
        a[12] = Image.new('RGB',(144,256),'#181818')
        for k in (2,22):
            a[k] = b[k]
        self.assertEqual(self.inset(a)['reason'],'unstable-motion-region')

    def test_invalid_frame(self):
        with self.assertRaises(ValueError):
            auto_inset(self.fixture(),self.times,dict(frameIndex=12,timestamp=.4,sourceFrameRgbSha256='0'*64))

    def test_incomplete_or_landscape(self):
        a = self.fixture()
        self.assertIsNone(self.inset({i:m.transpose(Image.Transpose.ROTATE_90) for i,m in a.items()})['crop'])
        del a[2]
        self.assertEqual(self.inset(a)['reason'], 'missing-context')

    def test_render_only_on_verified_frame(self):
        from surface_replay_zoom import render_inset
        a = self.fixture()
        cue = dict(frameIndex=12, timestamp=.4, sourceFrameRgbSha256=rgb_digest(a[12]))
        row = dict(cue=cue, inset=self.inset(a))
        self.assertEqual(render_inset(a[12],12,row).size,(650,308))
        self.assertIsNone(render_inset(a[4],4,row))
        self.assertIsNone(render_inset(a[12],12,dict(cue=cue)))
        with self.assertRaises(ValueError):
            render_inset(a[4],12,row)
        row['inset']['crop'][1] += 2
        with self.assertRaises(ValueError):
            render_inset(a[12],12,row)
