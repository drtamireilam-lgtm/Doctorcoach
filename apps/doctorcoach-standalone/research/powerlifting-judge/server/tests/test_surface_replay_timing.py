import sys
import unittest
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from surface_replay_timing import choose


class ReplayTimingTests(unittest.TestCase):
    def motion(self, rate=30, shift=1, plateau=0):
        times = np.arange(round(.8*rate)+1)/rate
        frames = []
        for i in range(len(times)):
            image = Image.new('L', (112,192), 18)
            y = 110 - round(165*max(0,abs(i-round(.4*rate)-shift)-plateau)/rate)
            ImageDraw.Draw(image).rectangle((20,y-20,90,y+20),fill=225)
            frames.append(image)
        return frames, times

    def test_recovers_subsample_turns(self):
        for rate, shift in [(30,1),(60,-3),(30,-2)]:
            f,t = self.motion(rate, shift)
            self.assertEqual(choose(f,t,.4)['index'], round(rate*.4)+shift)

    def test_static(self):
        f,t = self.motion()
        self.assertIsNone(choose([f[0]]*len(f),t,.4)['index'])

    def test_long_pause(self):
        f,t = self.motion(plateau=6)
        self.assertIsNone(choose(f,t,.4)['index'])

    def test_timestamp_gap(self):
        f,t = self.motion()
        t[10:] += .03
        self.assertEqual(choose(f,t,.4)['reason'],'irregular-cadence')

    def test_unbracketed_turn(self):
        f,t = self.motion(shift=6)
        self.assertIsNone(choose(f,t,.4)['index'])

    def test_truncated_window(self):
        f,t = self.motion()
        self.assertIsNone(choose(f[9:],t[9:],.4)['index'])
