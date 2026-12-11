"""Synthetic data only. Prove that one view cannot multiply into training data."""
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from surface_landmark_model import consensus, readiness, sha
from test_surface_landmark_model import mock_frame, review


class TrainingIntegrityTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.frames = []
        for i in (0, 1):
            f = mock_frame(f'f{i}')
            path = self.root / f'{i}.png'
            Image.new('RGB', (128, 128), (80, i, 10)).save(path)
            f.update(sourceSha256=str(i)*64, image=path.name, imageSha256=sha(path),
                     sessionId=f's{i}', split='train')
            f['reviews'] = [review(f, 'A'), review(f, 'B')]
            self.frames.append(f)
        self.doc = dict(schema='dc-surface-review-v1', frames=self.frames)

    def test_two_encodings_of_one_frame_cannot_cross_splits(self):
        f = self.frames[1]
        path = self.root / f['image']
        with Image.open(self.root / self.frames[0]['image']) as im:
            im.save(path, compress_level=0)
        f.update(imageSha256=sha(path), split='holdout')
        self.assertNotEqual(f['imageSha256'], self.frames[0]['imageSha256'])
        f['reviews'] = [review(f, 'A'), review(f, 'B')]
        with self.assertRaisesRegex(ValueError, 'RGB'):
            readiness(self.doc, self.root)

    def test_repeated_frame_id_alias(self):
        f = self.frames[1]
        f.update(sourceSha256=self.frames[0]['sourceSha256'], sessionId='s0')
        f['reviews'] = [review(f, 'A'), review(f, 'B')]
        with self.assertRaisesRegex(ValueError, 'source frame'):
            readiness(self.doc, self.root)

    def test_source_cannot_inflate_sessions(self):
        f = self.frames[1]
        f.update(sourceSha256=self.frames[0]['sourceSha256'], frameIndex=9)
        f['reviews'] = [review(f, 'A'), review(f, 'B')]
        with self.assertRaisesRegex(ValueError, 'group'):
            readiness(self.doc, self.root)

    def test_case_and_spaces_are_not_independence(self):
        f = self.frames[0]
        f['reviews'][1]['reviewerId'] = ' a '
        self.assertIsNone(consensus(f))

    def test_ambiguous_boolean_not_pixel(self):
        f = self.frames[0]
        for r in f['reviews']:
            r['landmarks']['topOfKnee']['pointPx'][0] = True
        self.assertIsNone(consensus(f))

    def test_unreviewed_rows_cannot_hide_split_conflict(self):
        self.frames[1].update(split='holdout', sessionId='s0', reviews=[])
        with self.assertRaisesRegex(ValueError, 'leakage'):
            readiness(self.doc, self.root)

    def test_distinct_samples_are_preserved(self):
        status, rows = readiness(self.doc, self.root)
        self.assertEqual(status['counts']['trainVisible'], 2)
        self.assertEqual(len(rows), 2)
        self.assertFalse(status['ready'])

    def test_seen_footage_never_becomes_holdout(self):
        from surface_vision_evaluate import evaluate
        self.frames[1].update(developmentOnly=True, split='holdout')
        for fn in (lambda: readiness(self.doc, self.root),
                   lambda: evaluate(self.doc, self.root, [])):
            with self.assertRaisesRegex(ValueError, 'Development footage'):
                fn()

    def test_alias_of_session_cannot_cross_splits(self):
        self.frames[1].update(sessionId=' S0 ', split='holdout')
        with self.assertRaisesRegex(ValueError, 'leakage'):
            readiness(self.doc, self.root)

    def test_unassigned_session_cannot_train(self):
        self.frames[1].update(sessionId='unassigned')
        with self.assertRaisesRegex(ValueError, 'grouping'):
            readiness(self.doc, self.root)
