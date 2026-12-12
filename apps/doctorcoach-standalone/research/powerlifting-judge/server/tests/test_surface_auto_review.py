import copy,json,subprocess,sys,tempfile,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from surface_dataset import sha
from surface_auto_review import run,review_windows
from surface_vision_bridge import validated_result

class AutoSurfaceReviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp=tempfile.TemporaryDirectory();cls.video=Path(cls.temp.name)/'synthetic.mp4'
        subprocess.run(['ffmpeg','-nostdin','-v','error','-f','lavfi','-i','color=c=gray:s=144x256:r=30:d=6','-c:v','libx264','-pix_fmt','yuv420p',str(cls.video)],check=True)
    @classmethod
    def tearDownClass(cls):cls.temp.cleanup()
    def plan(self):
        flag={'anatomicalDepthVerified':False,'officialJudgment':None,'releaseEligible':False}
        return {'sha256':sha(self.video),'name':self.video.name,'width':144,'height':256,**flag,
            'windows':[{'bottomAt':t,'observedStart':t-1,'observedEnd':t+1,'source':'paired-plate-reversal' if t==2 else 'side-plate-reversal-candidate',**flag} for t in (2.,4.)]}
    def mock(self,frames):
        rows=[]
        for f,d in zip(frames,[-.1,-.05,0,.05,.1,.05,0,-.05,-.1]):
            rows.append({'frameId':f['frameId'],'athlete':'identified','side':'left','hipCrease':{'visibility':'visible','x':.4,'y':.5+d},'topOfKnee':{'visibility':'visible','x':.7,'y':.5},'observation':'synthetic test only'})
        return {**validated_result({'frames':rows},frames),'localInference':True,'modelReported':'synthetic-only','requestSha256':'a'*64}
    def test_raw_blank_video_no_model_no_anatomy(self):
        r=run(self.video)
        self.assertEqual(r['status'],'no-automatic-timing-window');self.assertEqual(r['windows'],[])
        self.assertEqual(r['decodedTimingSamples'],60);self.assertFalse(r['releaseEligible']);self.assertIsNone(r['officialJudgment'])
    def test_prepared_windows_without_model_never_create_points(self):
        r=review_windows(self.video,self.plan())
        self.assertEqual([len(w['inputFrames']) for w in r['windows']],[9,9])
        self.assertTrue(all(w['selection']['reason']=='surface-model-not-configured' and w['modelOutput'] is None for w in r['windows']))
        self.assertFalse(r['anatomicalDepthVerified'])
    def test_mock_provider_bound_to_exact_independent_windows(self):
        r=review_windows(self.video,self.plan(),self.mock,'synthetic-only')
        self.assertTrue(all(w['selection']['status']=='sampled-projection-candidate' for w in r['windows']))
        self.assertEqual([w['selection']['sampledFrame']['timestamp'] for w in r['windows']],[2.,4.])
        self.assertFalse(r['releaseEligible']);self.assertFalse(r['anatomicalDepthVerified'])
    def test_mismatched_or_hidden_points_fail_closed(self):
        def mismatched(frames):
            r=self.mock(frames);r['frames'][4]['sourceFrameRgbSha256']='b'*64;return r
        def hidden(frames):
            r=self.mock(frames);r['frames'][4]['candidates']['hipCrease']={'status':'occluded','pointPx':None};return r
        for fn,reason in ((mismatched,'local-inference-failed-or-unbound'),(hidden,'hidden-or-uncertain-landmark')):
            r=review_windows(self.video,self.plan(),fn,'synthetic-only')
            self.assertTrue(all(w['selection']['reason']==reason and w['selection']['sampledFrame'] is None for w in r['windows']))
    def test_wrong_source_rejected(self):
        p=self.plan();p['sha256']='0'*64
        with self.assertRaises(ValueError):review_windows(self.video,p)
if __name__=='__main__':unittest.main()
