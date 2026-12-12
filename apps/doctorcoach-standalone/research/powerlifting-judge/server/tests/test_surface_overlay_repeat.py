from dataclasses import replace
from pathlib import Path
import sys
import unittest

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from surface_overlay_repeat import Sample, compare


class OverlayRepeat(unittest.TestCase):
    def setUp(self):
        self.pattern = np.random.default_rng(42).integers(5, 226, (195, 293), dtype=np.uint8)
        self.marks = dict(red=[180, 95], green=[80, 100])
        self.guides = []
        for i in [1, 2]:
            shift = 3*i
            im = Image.fromarray(np.roll(self.pattern, shift, axis=1))
            self.guides.append((Sample('clip', str(i), i*20, im),
                                {k: [x+shift, y] for k, (x, y) in self.marks.items()}))
        self.target = Sample('clip', 'three', 60, Image.fromarray(self.pattern))

    def test_independent_local_refinement_changes_gap(self):
        moved = self.pattern.copy()
        moved[75:118, 159:202] = self.pattern[74:117, 159:202]
        overlay, reason = compare(replace(self.target, image=Image.fromarray(moved)), self.guides)
        self.assertIsNone(reason)
        self.assertEqual(overlay, dict(red=[180, 96], green=[80, 100]))

    def test_single_occlusion_suppresses_pair(self):
        for x, y in self.marks.values():
            im = self.target.image.copy()
            im.paste(100, (x-14, y-14, x+15, y+15))
            overlay, reason = compare(replace(self.target, image=im), self.guides)
            self.assertIsNone(overlay)
            self.assertTrue(reason)

    def test_disagreement_abstains(self):
        self.guides[0][1]['green'][0] += 8
        self.assertEqual(compare(self.target, self.guides), (None, 'disagree'))

    def test_no_leakage(self):
        first = self.guides[0][0]
        for fields in [dict(source='other'), dict(index=first.index),
                       dict(repetition=first.repetition), dict(image=first.image)]:
            with self.subTest(fields=fields.keys()), self.assertRaises(ValueError):
                compare(replace(self.target, **fields), self.guides)
        with self.assertRaises(ValueError):
            compare(self.target, self.guides[:1])
        with self.assertRaises(ValueError):
            compare(self.target, self.guides[:1]*2)

    def test_invalid_coordinates(self):
        for p in [[True, 0], [30.5, 1], [293, 10], [-1, 4], [1], None]:
            self.guides[1][1]['green'] = p
            with self.subTest(point=p), self.assertRaises(ValueError):
                compare(self.target, self.guides)
