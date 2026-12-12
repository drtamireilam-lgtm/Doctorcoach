import json,subprocess,sys,tempfile,unittest
from pathlib import Path
from PIL import Image
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from surface_dataset import sha,frame_times
from surface_clip_review_kit import build,TILE

class BlindKitTests(unittest.TestCase):
    def test_exact_count_blind_manifest_and_copy(self):
        with tempfile.TemporaryDirectory() as folder:
            p=Path(folder);v=p/'source.mp4'
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=160x120:rate=30:duration=1.1','-c:v','libx264','-pix_fmt','yuv420p',str(v)],check=True)
            spec=p/'spec.json';spec.write_text(json.dumps({'cases':[{'caseId':'private-case','sessionId':'test-session','video':v.name,'sourceSha256':sha(v),'referenceAt':.6,'previousEstimate':{'secret':'do-not-leak'}}]}))
            out=p/'review';result=build(spec,p,out);c=result['clips'][0]
            self.assertEqual(c['times'],frame_times(v));self.assertEqual(sha(out/c['video']),sha(v))
            self.assertEqual(len(c['sheets']),3)
            self.assertFalse(any(k in (out/'index.html').read_text() for k in ('private-case','do-not-leak','referenceAt','previousEstimate','source.mp4')))
            for file in c['sheets']:
                with Image.open(out/c['id']/file) as im:self.assertEqual(im.size,(160*TILE,120*TILE))
            with self.assertRaisesRegex(ValueError,'new output'):build(spec,p,out)
    def test_bad_source_fails(self):
        with tempfile.TemporaryDirectory() as folder:
            p=Path(folder);v=p/'source.mp4';v.write_bytes(b'not source')
            spec=p/'spec.json';spec.write_text(json.dumps({'cases':[{'video':v.name,'sourceSha256':'0'*64,'sessionId':'S'}]}))
            with self.assertRaisesRegex(ValueError,'Source mismatch'):build(spec,p,p/'review')
    def test_multi_rep_kit_has_no_model_count_or_anchor(self):
        with tempfile.TemporaryDirectory() as folder:
            p=Path(folder);v=p/'source.mp4'
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=160x120:rate=30:duration=1.1','-c:v','libx264','-pix_fmt','yuv420p',str(v)],check=True)
            spec=p/'spec.json';spec.write_text(json.dumps({'cases':[{'sessionId':'test-session','video':v.name,'sourceSha256':sha(v),'referenceAt':.6,'modelRepCount':99}]}))
            out=p/'review';data=build(spec,p,out,multi_rep=True)
            self.assertEqual(data['schema'],'dc-blind-multi-clip-kit-v1');page=(out/'index.html').read_text();self.assertIn('dc-private-multi-clip-review-v1',page);self.assertNotIn('modelRepCount',page);self.assertNotIn('referenceAt',page)
if __name__=='__main__':unittest.main()
