import sys
import tempfile
import subprocess
import unittest
from pathlib import Path

from PIL import Image
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from surface_blind_intake import build, read_frames, rgb_digest, sha, frame_times
from surface_landmark_model import train


class BlindTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.work = Path(tmp.name)
        self.video = self.work/'synthetic.mp4'
        subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i',
                        'testsrc2=size=128x192:rate=30:duration=1', '-an',
                        '-c:v', 'libx264', str(self.video)], check=True)
        self.root = self.work/'review'
        times = frame_times(self.video)
        self.images = read_frames(self.video, range(12, 19), 128, 192)
        self.samples = [dict(frameIndex=i, timestamp=times[i], sourceFrameRgbSha256=rgb_digest(im))
                        for i, im in self.images.items()]
        window = dict(cue=dict(self.samples[3]), neighbors=dict(frames=self.samples),
                      previousEstimate='do not include')
        self.report = dict(schema='dc-private-cycle-replay-v1', timingOnly=True,
                           sourceSha256=sha(self.video), releaseEligible=False,
                           anatomicalDepthVerified=False, officialJudgment=None, windows=[window])

    def test_import_only_unmarked_source_pixels(self):
        doc = build(self.root, [(self.video, self.report)])
        self.assertEqual(doc['developmentSourceSha256s'], [sha(self.video)])
        self.assertEqual(sorted(f['frameIndex'] for f in doc['frames']), [12, 15, 18])
        for f in doc['frames']:
            self.assertTrue(f['developmentOnly'])
            self.assertEqual(f['reviews'], [])
            self.assertEqual(f['split'], 'unassigned')
            self.assertNotIn('previousEstimate', f)
            self.assertNotIn('cue', f)
            with Image.open(self.root/f['image']) as image:
                self.assertEqual(rgb_digest(image), rgb_digest(self.images[f['frameIndex']]))
        output = self.work/'weights.json'
        self.assertFalse(train(doc, self.root, output)['ready'])
        self.assertFalse(output.exists())

    def test_changed_neighbor(self):
        self.samples[0]['sourceFrameRgbSha256'] = 'a'*64
        with self.assertRaisesRegex(ValueError, 'Changed source pixels'):
            build(self.root, [(self.video, self.report)])
        self.assertFalse((self.root/'manifest.json').exists())

    def test_missing_neighbor(self):
        self.samples.pop()
        with self.assertRaisesRegex(ValueError, 'Incomplete neighbor'):
            build(self.root, [(self.video, self.report)])

    def test_wrong_source(self):
        self.report['sourceSha256'] = 'b'*64
        with self.assertRaisesRegex(ValueError, 'source-bound'):
            build(self.root, [(self.video, self.report)])
