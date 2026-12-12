import json,subprocess,sys,tempfile,unittest
from pathlib import Path
from PIL import Image
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from surface_dataset import sha
from surface_vision_bridge import rgb_digest
from surface_transfer_video import read_frames
SCRIPT=Path(__file__).resolve().parents[1]/'surface_multi_window_vision.py'

class MultiWindowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory();cls.root=Path(cls.tmp.name)
        cls.source=cls.root/'clip.mp4'
        subprocess.run(['ffmpeg','-nostdin','-v','error','-f','lavfi','-i','testsrc2=s=128x228:r=30:d=6','-c:v','libx264','-pix_fmt','yuv420p',str(cls.source)],check=True)
    @classmethod
    def tearDownClass(cls):cls.tmp.cleanup()
    def row(self):
        return {'name':self.source.name,'sha256':sha(self.source),'width':128,'height':228,
                'anatomicalDepthVerified':False,'officialJudgment':None,'releaseEligible':False,
                'windows':[{'bottomAt':t,'observedStart':t-1,'observedEnd':t+1,'source':'far-yellow-plate-reversal-candidate','anatomicalDepthVerified':False,'officialJudgment':None,'releaseEligible':False} for t in (2.,4.)]}
    def run_plan(self,row):
        plan=self.root/'plan.json';out=self.root/'out.json'
        if out.exists():out.unlink()
        plan.write_text(json.dumps([row]))
        p=subprocess.run([sys.executable,str(SCRIPT),str(self.source),str(plan),str(out)],capture_output=True,text=True,timeout=40)
        return p,json.loads(out.read_text()) if out.exists() else None
    def test_two_automatic_windows_have_exact_nine_frames_each(self):
        p,r=self.run_plan(self.row());self.assertEqual(p.returncode,0,p.stderr)
        self.assertEqual(len(r['windows']),2)
        self.assertFalse(r['releaseEligible'])
        self.assertEqual([len(x['frames']) for x in r['windows']],[9,9])
        self.assertEqual([x['frameIndex'] for x in r['windows'][0]['frames']],list(range(48,73,3)))
        self.assertEqual([x['frameIndex'] for x in r['windows'][1]['frames']],list(range(108,133,3)))
        exact=read_frames(self.source,[60],128,228)[60]
        f=r['windows'][0]['frames'][4];self.assertEqual(f['sourceFrameRgbSha256'],rgb_digest(exact))
        self.assertEqual(f['roi'],[0,0,128,228]);self.assertEqual(f['cropRgbSha256'],f['sourceFrameRgbSha256'])
        self.assertFalse(r['anatomicalDepthVerified'])
    def test_no_candidates_has_no_manual_fallback(self):
        row=self.row();row['windows']=[];p,r=self.run_plan(row);self.assertEqual(p.returncode,0,p.stderr);self.assertEqual(r['windows'],[])
    def test_wrong_source_and_overlapping_windows_rejected(self):
        row=self.row();row['sha256']='0'*64;p,r=self.run_plan(row);self.assertNotEqual(p.returncode,0);self.assertIsNone(r)
        row=self.row();row['windows'][1]['bottomAt']=2.3;row['windows'][1]['observedStart']=1.3;row['windows'][1]['observedEnd']=3.3
        p,r=self.run_plan(row);self.assertNotEqual(p.returncode,0);self.assertIsNone(r)
    def test_invalid_or_incomplete_candidate_window_refused(self):
        row=self.row();row['windows'][0]['observedStart']=1.9
        p,r=self.run_plan(row);self.assertNotEqual(p.returncode,0);self.assertIsNone(r)
        row=self.row();row['windows'][0]['releaseEligible']=True
        p,r=self.run_plan(row);self.assertNotEqual(p.returncode,0);self.assertIsNone(r)
if __name__=='__main__':unittest.main()
