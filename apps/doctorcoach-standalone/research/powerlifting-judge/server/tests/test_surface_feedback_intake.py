import json
from copy import deepcopy
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import surface_feedback_intake as intake


class Feedback(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        cls.root = Path(tmp.name)
        cls.clip = cls.root / 'synthetic.mkv'
        subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i',
                        'testsrc=size=32x24:rate=10:duration=0.3', '-c:v', 'ffv1',
                        str(cls.clip)], check=True)
        cls.source = intake.sha(cls.clip)
        cls.rgb = [intake.rgb_digest(im) for im in
                   intake.read_frames(cls.clip, [0, 1, 2], 32, 24).values()]

    def setUp(self):
        self.frames = [dict(frameId=f'{i:032x}', frameIndex=i, timestamp=i/10,
                            sourceSha256=self.source, rgbSha256=self.rgb[i], width=32, height=24)
                       for i in range(3)]
        self.anchor = self.frames[1]['frameId']
        self.other = self.frames[2]['frameId']
        self.points = dict(red=[6, 8], green=[15.5, 7])
        proposal = dict(frameId=self.anchor, redFoldPx=[6, 8], greenKneeContourPx=[15.5, 7],
                        patellaSuperiorPx=None, anatomicalHipCreasePx=None)
        self.row = dict(stopId='02', box=[2, 3, 25, 18], proposal=proposal, frames=self.frames)
        self.doc = dict(schema='dc-visual-proposals-v2', version='3.35', stops=[self.row],
                        developmentOnly=True, **intake.FLAGS, userResponses=[])
        self.event = dict(stopId='02', action='accept', frameId=self.anchor,
                          points=self.points, at='2026-01-01T00:00:00Z')
        self.reply = dict(schema='dc-suggested-feedback-v2', history=[self.event],
                          stops=deepcopy(self.doc['stops']), **intake.FLAGS)

    def timing(self):
        self.doc.pop('userResponses')
        self.doc.update(version='3.36', schema='dc-timing-options-v1', feedback=[],
                        stops=[dict(stopId='02', frames=self.frames, suggested=1,
                                    suggestedFrameId=self.anchor, patellaSuperiorPx=None,
                                    hipCreasePx=None)])
        self.event = dict(stopId='02', action='correct', proposalFrameId=self.anchor,
                          chosenFrameId=self.other, index=2, at='2026-01-01T00:00:01Z')
        self.reply = dict(schema='dc-timing-feedback-v1', developmentOnly=True,
                          history=[self.event], **intake.FLAGS)

    def batch(self, suffix=''):
        p = self.root / ('original'+suffix)
        f = self.root / ('feedback'+suffix)
        p.write_text(json.dumps(self.doc))
        digest = intake.sha(p)
        f.write_text(json.dumps(dict(self.reply, proposalSha256=digest)))
        return digest, p, f

    def run_audit(self, *batches):
        return intake.audit(batches or [self.batch()], [self.clip])

    def test_overlay_and_time_stay_separate(self):
        self.reply['history'].append(dict(self.event, action='time', points=None, frameId=self.other))
        result = self.run_audit()
        self.assertEqual(result['channels'], {'appearance': 1, 'timing': 1})
        self.assertEqual([e['target'][1] for e in result['linkedEvents']], [1, 2])
        for k in [*intake.FLAGS, 'authenticated', 'trainingEligible', 'timingVerified']:
            self.assertIs(result[k], False)

    def test_reencoded_same_source_not_counted_twice(self):
        a = self.batch('a')
        self.timing()
        for i, f in enumerate(self.frames):
            f.update(frameId=f'{i+20:032x}', imageSha256='f'*64)
        self.doc['stops'][0]['suggestedFrameId'] = self.frames[1]['frameId']
        b = self.batch('b')
        result = self.run_audit(a, (*b[:2], '-'))
        self.assertEqual(result['uniqueSourceFrames'], 3)
        self.assertEqual(result['repeatedFrameReferences'], 3)
        self.assertEqual(len(result['linkedEvents']), 1)

    def test_prefixes_and_forks(self):
        old = self.batch('a')
        self.reply['history'].append(dict(self.event, action='correct',
                                          points=dict(self.points, red=[7, 8])))
        new = self.batch('b')
        self.assertEqual(len(self.run_audit(new, old, new)['linkedEvents']), 2)
        self.reply['history'][1]['points']['red'][1] += 1
        with self.assertRaises(ValueError):
            self.run_audit(new, self.batch('c'))

    def test_pins_and_embedded_snapshot(self):
        _, p, f = self.batch()
        with self.assertRaises(ValueError):
            self.run_audit(('f'*64, p, f))
        self.reply['stops'][0]['frames'][0]['timestamp'] = False
        with self.assertRaises(ValueError):
            self.run_audit()

    def test_invalid_positions_and_motion(self):
        for patch in [dict(points=dict(self.points, red=[7, 8])),
                      dict(action='correct', points=dict(self.points, red=[1, 7])),
                      dict(action='correct', points=dict(self.points, red=[2, True])),
                      dict(action='correct', frameId=self.other), dict(action='time'),
                      dict(action='correct'), dict(action='reject'), dict(stopId='03'),
                      dict(action='uncertain'), dict(at='not-a-date')]:
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                self.reply['history'] = [dict(self.event, **patch)]
                self.run_audit()

    def test_mismatched_source_evidence(self):
        for patch in [dict(timestamp=0.02), dict(width=24, height=32),
                      dict(rgbSha256=self.rgb[1]), dict(sourceSha256='0'*64)]:
            before = self.frames[0].copy()
            self.frames[0].update(patch)
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                digest, p, _ = self.batch()
                self.run_audit((digest, p, '-'))
            self.frames[0] = before

    def test_legacy_neighbor_cannot_inherit_marks(self):
        self.doc.update(version='3.34', schema='dc-visual-proposals-v1')
        self.reply.update(schema='dc-suggested-feedback-v1')
        self.event.update(frameId=self.other, action='correct')
        with self.assertRaises(ValueError):
            self.run_audit()
        self.event.update(points=dict(red=[7, 9], green=[15, 8]))
        self.assertEqual(self.run_audit()['linkedEvents'][0]['target'][1], 2)

    def test_timing_binding(self):
        self.timing()
        for patch in [dict(action='accept'), dict(action='reject'), dict(index=True),
                      dict(index=0), dict(proposalFrameId=self.other), dict(points=self.points)]:
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                self.reply['history'] = [dict(self.event, **patch)]
                self.run_audit()
        self.reply['history'] = [self.event, dict(self.event, action='uncertain',
                                                  chosenFrameId=None, index=None)]
        self.assertIsNone(self.run_audit()['linkedEvents'][1]['target'])

    def test_no_elevation(self):
        for k in [*intake.FLAGS, 'trainingEligible']:
            self.reply[k] = True
            with self.assertRaises(ValueError):
                self.run_audit()
            del self.reply[k]
            if k in intake.FLAGS:
                self.reply[k] = False

    def test_duplicate_fields(self):
        digest, p, f = self.batch()
        f.write_text('{"independent":true,' + f.read_text()[1:])
        with self.assertRaises(ValueError):
            self.run_audit((digest, p, f))
