import copy,subprocess,sys,tempfile,unittest
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from surface_auto_review import automatic_plan,review_windows
from surface_auto_acceptance import audit,verify_output,score_repetitions
from surface_dataset import frame_times
from surface_vision_bridge import validated_result
from surface_depth_sequence import select

class AutoAcceptanceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory();cls.video=Path(cls.tmp.name)/'synthetic-motion.mp4'
        # Completely artificial moving disc and fixed checkerboard; no person,
        # media from a user, or anatomical reference in CI.
        w,h=144,256;yy,xx=np.mgrid[:h,:w]
        base=np.where(yy<53,np.where((xx//7+yy//6)%2,160,65),110).astype('uint8')
        p=subprocess.Popen(['ffmpeg','-nostdin','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s','144x256','-r','30','-i','-','-c:v','libx264','-pix_fmt','yuv420p',str(cls.video)],stdin=subprocess.PIPE)
        try:
            for i in range(240):
                t=i/30;cy=84+round(42*max(0,1-abs(t-2),1-abs(t-6)))
                rgb=np.repeat(base[:,:,None],3,axis=2)
                rgb[(xx+4)**2+(yy-cy)**2<30**2]=[28,80,150]
                rgb[(xx-104)**2+(yy-cy)**2<12**2]=[220,200,35]
                p.stdin.write(rgb.tobytes())
            p.stdin.close()
            if p.wait(timeout=25):raise RuntimeError('Synthetic fixture encoding failed')
        finally:
            if p.poll() is None:p.kill();p.wait()
        cls.plan=automatic_plan(cls.video);cls.times=frame_times(cls.video)
        assert len(cls.plan['windows'])==2,cls.plan
        cls.report=review_windows(cls.video,cls.plan,cls.mock,'synthetic-only')
        cls.empty=review_windows(cls.video,cls.plan)
        cls.ver=verify_output(cls.video,cls.report,cls.plan)
    @classmethod
    def tearDownClass(cls):cls.tmp.cleanup()
    @staticmethod
    def mock(frames):
        rows=[]
        for f,d in zip(frames,[-.1,-.05,0,.05,.1,.05,0,-.05,-.1]):
            rows.append({'frameId':f['frameId'],'athlete':'identified','side':'left',
                         'hipCrease':{'visibility':'visible','x':.4,'y':.5+d},'topOfKnee':{'visibility':'visible','x':.7,'y':.5},'observation':'synthetic response only'})
        return {**validated_result({'frames':rows},frames),'localInference':True,'modelReported':'synthetic-only','requestSha256':'a'*64}
    def reviews(self):
        r=[]
        for who in ('synthetic-a','synthetic-b'):
            reps=[]
            for j,w in enumerate(self.plan['windows'],1):
                t=w['bottomAt'];n=min(range(len(self.times)),key=lambda i:abs(self.times[i]-t))
                reps.append({'repIndex':j,'athleteConfirmed':True,'sameSideConfirmed':True,'cameraSuitable':True,'side':'left','bottomWindowFrames':[n-1,n+1],'projectedDepthBand':'below-image-line'})
            r.append({'sourceSha256':self.plan['sha256'],'sessionId':'synthetic-session','reviewerId':who,'independent':True,'fullClipReviewed':True,'allRepsRecorded':True,'repetitions':reps})
        return {'schema':'dc-private-multi-clip-review-v1','reviews':r}
    def score(self,doc,verified=None):
        return score_repetitions(self.plan,verified or self.ver,doc,self.plan['sha256'],'synthetic-session',self.times)
    def test_full_automatic_regeneration_and_two_rep_comparison(self):
        r=audit(self.video,self.report,self.reviews(),'synthetic-session')
        self.assertEqual(r['boundWindows'],2);self.assertEqual(r['boundExactInputFrames'],18)
        self.assertEqual(r['repetitionsScored'],2);self.assertEqual(r['projectionAgreementRepetitions'],2)
        self.assertTrue(r['frameLandmarkValidationRequired']);self.assertTrue(r['independentHoldoutEndToEndRequired'])
        self.assertFalse(r['releaseEligible']);self.assertFalse(r['anatomicalDepthVerified'])
    def test_no_reviews_or_no_model_not_promoted(self):
        d=self.reviews();d['reviews']=[]
        r=self.score(d);self.assertEqual(r['timing']['status'],'blocked');self.assertEqual(r['repetitionsScored'],0)
        empty=verify_output(self.video,self.empty,self.plan)
        r=self.score(self.reviews(),empty);self.assertEqual(r['timing']['matched'],2);self.assertEqual(r['repetitionsScored'],0)
        self.assertTrue(all(not row['candidateAvailable'] and row['reason']=='surface-model-not-configured' for row in r['repetitions']))
    def test_review_uncertainty_keeps_timing_and_depth_separate(self):
        d=self.reviews();d['reviews'][0]['repetitions'][1]['cameraSuitable']=False
        r=self.score(d);self.assertEqual(r['timing']['matched'],2);self.assertEqual(r['repetitionsScored'],1);self.assertFalse(r['repetitions'][1]['referenceAvailable'])
        d=self.reviews();d['reviews'][0]['repetitions'][1]['projectedDepthBand']='above-image-line'
        self.assertEqual(self.score(d)['repetitionsScored'],1)
        d=self.reviews();d['reviews'][1]['repetitions'].pop()
        self.assertEqual(self.score(d)['timing']['status'],'blocked')
    def test_modified_source_inputs_or_selected_frame_rejected(self):
        for kind in ('input','model-frame','selection','window'):
            r=copy.deepcopy(self.report);w=r['windows'][0]
            if kind=='input':w['inputFrames'][4]['sourceFrameRgbSha256']='c'*64
            elif kind=='model-frame':w['modelOutput']['frames'][4]['timestamp']+=.1
            elif kind=='selection':w['selection']['sampledFrame']['timestamp']+=.1
            else:w['barWindow']['bottomAt']+=.1
            with self.assertRaises(ValueError,msg=kind):verify_output(self.video,r,self.plan)
    def test_hidden_geometry_later_in_abstaining_sequence_rejected(self):
        r=copy.deepcopy(self.report);w=r['windows'][0];m=w['modelOutput']
        m['frames'][0]['candidates']['hipCrease']={'status':'occluded','pointPx':None}
        w['selection']=select(m)
        m['frames'][8]['candidates']['hipCrease']={'status':'occluded','pointPx':[20,30]}
        with self.assertRaisesRegex(ValueError,'Hidden or uncertain geometry'):verify_output(self.video,r,self.plan)
    def test_mixed_model_identity_rejected(self):
        r=copy.deepcopy(self.report);r['windows'][1]['modelOutput']['modelReported']='other-model'
        with self.assertRaisesRegex(ValueError,'Mixed model identities'):verify_output(self.video,r,self.plan)
if __name__=='__main__':unittest.main()
