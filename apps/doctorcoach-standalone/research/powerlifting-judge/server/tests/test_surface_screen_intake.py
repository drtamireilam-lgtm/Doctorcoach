import sys
from copy import deepcopy
import json
from pathlib import Path
import tempfile
import unittest

from PIL import Image
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from surface_screen_intake import audit, read, sha, SCHEMA


class Screening(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        (self.root / 'frames').mkdir()
        frames = []
        for i in range(3):
            key = f'{i:032x}'
            path = f'frames/{key}.png'
            Image.new('RGB', (8, 6), (i, 8, 9)).save(self.root / path)
            frames.append(dict(frameId=key, sourceSha256='a'*64, imageSha256=sha(self.root/path),
                               image=path, width=8, height=6, frameIndex=i, timestamp=i/10,
                               split='unassigned', developmentOnly=True, reviews=[]))
        (self.root/'manifest.json').write_text(json.dumps(dict(schema=SCHEMA, frames=frames)))
        self.rows = [dict(id='01', frames=frames)]
        self.payload = dict(schema='dc-private-frame-screen-v1',
                            dataset='doctorcoach-screen-333-'+frames[1]['frameId'],
                            independent=False, releaseEligible=False, anatomicalDepthVerified=False,
                            items=[dict(stopId='01', offsetMs=(i-1)*100, status='uncertain',
                                        hipCreasePx=None, topOfKneePx=None,
                                        **{k: f[k] for k in ('frameId', 'frameIndex', 'timestamp',
                                                             'sourceSha256', 'imageSha256')})
                                   for i, f in enumerate(frames)])

    def test_optional_marks_are_not_reviews(self):
        a, b, c = self.payload['items']
        a.update(status='timing')
        b.update(status='both', hipCreasePx=[0, 5])
        c.update(status='knee', topOfKneePx=[7, 0])
        result = audit(self.root, self.rows, self.payload)
        self.assertEqual((3, 1, 1), (result['screens'], result['stops'], result['recordings']))
        self.assertEqual({'hip': 1, 'knee': 1}, result['optionalMarks'])
        self.assertEqual(0, result['independentReviews'])
        self.assertFalse(result['releaseEligible'])
        self.assertNotIn('Px', json.dumps(result))

    def test_reject_inconsistent_item(self):
        for mutation in [dict(stopId='02'), dict(offsetMs=0), dict(imageSha256='x'),
                         dict(frameId='wrong'), dict(frameIndex=False), dict(timestamp=False),
                         dict(sourceSha256='wrong'), dict(hipCreasePx=[1, 1]), dict(status='ok'),
                         dict(status='hip', topOfKneePx=[1, 2]), dict(status='hip', hipCreasePx=[8, 1]),
                         dict(status='both', topOfKneePx=[False, 2]), dict(approved=True)]:
            doc = deepcopy(self.payload)
            doc['items'][0].update(mutation)
            with self.subTest(mutation=mutation), self.assertRaises(ValueError):
                audit(self.root, self.rows, doc)

    def test_no_promotion_or_duplicates(self):
        for mutation in [dict(independent=True), dict(releaseEligible=True), dict(dataset='other'),
                         dict(anatomicalDepthVerified=True), dict(independent=0), dict(reviews=[]),
                         dict(items=self.payload['items'][:1]*2)]:
            with self.assertRaises(ValueError):
                audit(self.root, self.rows, {**self.payload, **mutation})
        p = self.root/'double.json'
        p.write_text('{"x":1,"x":2}')
        with self.assertRaises(ValueError):
            read(p)

    def test_tampered_kit(self):
        self.rows[0]['frames'].reverse()
        with self.assertRaises(ValueError):
            audit(self.root, self.rows, self.payload)
        self.rows[0]['frames'].reverse()
        (self.root/self.rows[0]['frames'][0]['image']).write_bytes(b'changed')
        with self.assertRaises(ValueError):
            audit(self.root, self.rows, self.payload)
