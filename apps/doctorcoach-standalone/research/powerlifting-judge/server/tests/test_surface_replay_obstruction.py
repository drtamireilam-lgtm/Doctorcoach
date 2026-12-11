import sys
import unittest
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from surface_replay_obstruction import screen, rgb_digest


class ReplayObstructionTests(unittest.TestCase):
    def fixture(self, color='#cc201f', box=(42,99,122,179), shape='ellipse'):
        frame = Image.new('RGB',(160,280),'#e7e7e7')
        if shape:
            getattr(ImageDraw.Draw(frame),shape)(box,fill=color)
        return frame

    def window(self, frame):
        crop = [20,120,140,180]
        return dict(cue=dict(frameIndex=33,sourceFrameRgbSha256=rgb_digest(frame)),
                    inset=dict(method='motion-only',crop=crop,
                               cropRgbSha256=rgb_digest(frame.crop(crop))))

    def check(self, frame):
        r = screen(frame,33,self.window(frame))
        self.assertFalse(r['visibilityVerified'])
        self.assertFalse(r['releaseEligible'])
        self.assertFalse(r['anatomicalDepthVerified'])
        for key in ['officialJudgment','hipCrease','topOfKnee']:
            self.assertIsNone(r[key])
        return r

    def test_coloured_plates(self):
        for name, color in [('red','#cc201f'),('yellow','#dfc120'),('blue','#1535bf')]:
            a=self.fixture(color)
            ImageDraw.Draw(a).ellipse((70,127,94,151),fill='#343434')
            for frame in (a,ImageOps.mirror(a)):
                r=self.check(frame)
                self.assertEqual(r['status'],'possible-obstruction')
                self.assertEqual(r['warnings'][0]['color'],name)

    def test_disc_above_or_small(self):
        for box in ((42,59,122,139),(78,144,94,160)):
            self.assertEqual(self.check(self.fixture(box=box))['status'],'unverified')

    def test_thick_square_and_uniform_background(self):
        for a in (self.fixture(shape='rectangle'),self.fixture(shape=None)):
            self.assertEqual(self.check(a)['status'],'unverified')

    def test_neutral_rails(self):
        for name, box in [('vertical',(71,60,83,215)),('horizontal',(8,147,144,154))]:
            r=self.check(self.fixture('#424242',box,'rectangle'))
            self.assertEqual(r['warnings'][0]['orientation'],name)

    def test_no_cue_or_adjacent_frame(self):
        a=self.fixture()
        self.assertEqual(screen(a,32,self.window(a))['status'],'no-inset')
        self.assertEqual(screen(None,None,{})['status'],'no-inset')

    def test_source_substitution_or_tamper(self):
        a=self.fixture()
        with self.assertRaises(ValueError):
            screen(ImageOps.mirror(a),33,self.window(a))
        row=self.window(a)
        row['inset']['crop'][0]+=5
        with self.assertRaises(ValueError):
            screen(a,33,row)

    def test_never_claim_visibility_for_unrecognized_equipment(self):
        a=self.fixture('#555555')
        self.assertEqual(self.check(a)['status'],'unverified')

    def test_caption_cannot_follow_stale_evidence(self):
        from surface_replay_obstruction import replay_caption
        frame = self.fixture()
        w = self.window(frame)
        w['screen'] = self.check(frame)
        self.assertIn('הפלטה', replay_caption(frame,33,w)[0])
        self.assertIsNone(replay_caption(frame,32,w))
        w['screen']['warnings'] = []
        with self.assertRaises(ValueError):
            replay_caption(frame,33,w)
