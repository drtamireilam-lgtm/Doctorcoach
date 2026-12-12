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

    def assert_excluded(self, pattern='Development footage'):
        from surface_vision_evaluate import evaluate
        for fn in (lambda: readiness(self.doc, self.root),
                   lambda: evaluate(self.doc, self.root, [])):
            with self.assertRaisesRegex(ValueError, pattern):
                fn()

    def test_later_unassigned_development_frame_blocks_entire_recording(self):
        a, b = self.frames
        a.update(split='holdout', reviews=[], developmentOnly=False)
        b.update(sourceSha256=a['sourceSha256'], frameIndex=a['frameIndex']+1,
                 sessionId='unassigned', split='unassigned', developmentOnly=True, reviews=[])
        self.assert_excluded()

    def test_legacy_estimate_excludes_other_clip_from_same_session(self):
        self.frames[0].update(previousEstimate={'status':'provisional'}, split='unassigned')
        self.frames[1].update(split='holdout', sessionId=' S０ ', reviews=[])
        self.assert_excluded()

    def test_private_exclusion_list_applies_even_without_original_frame(self):
        self.doc['developmentSourceSha256s'] = [self.frames[1]['sourceSha256']]
        self.frames[1].update(split='holdout', reviews=[])
        self.assert_excluded()

    def test_invalid_provenance_cannot_silently_disable_protection(self):
        self.frames[1].update(split='holdout', reviews=[])
        for bad in (None, '0'*64, ['bad']):
            self.doc['developmentSourceSha256s'] = bad
            self.assert_excluded('Invalid development')
        del self.doc['developmentSourceSha256s']
        self.frames[0].update(developmentOnly='true', split='unassigned')
        self.assert_excluded('Invalid development')

    def test_exclusion_is_not_a_blanket_ban_on_training_or_unrelated_holdout(self):
        from surface_vision_evaluate import evaluate
        self.frames[0].update(developmentOnly=True)
        self.frames[1].update(split='holdout', reviews=[])
        status, rows = readiness(self.doc, self.root)
        self.assertEqual(len(rows), 1)
        self.assertFalse(status['ready'])
        self.assertFalse(evaluate(self.doc, self.root, [])['releaseEligible'])

    def test_unlisted_copy_of_pending_development_pixels_is_excluded(self):
        a, b = self.frames
        a.update(split='holdout', reviews=[])
        path = self.root / b['image']
        with Image.open(self.root / a['image']) as im:
            im.save(path, compress_level=0)
        b.update(imageSha256=sha(path), split='unassigned', reviews=[], developmentOnly=True)
        self.assertNotEqual(a['imageSha256'], b['imageSha256'])
        self.assert_excluded()
