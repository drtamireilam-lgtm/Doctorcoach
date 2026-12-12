import copy,sys,tempfile,unittest,subprocess,json
from pathlib import Path
from PIL import Image
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from surface_dataset import sha,create_kit
from surface_vision_bridge import rgb_digest,validated_result,build_frames
from surface_vision_evaluate import evaluate

def make_case(root,i,hidden=False):
    im=Image.new('RGB',(100,100),(i,35,60));p=root/f'{i}.png';im.save(p)
    source=f'{i+1:064x}'
    f={'frameId':f'case{i}','frameIndex':0,'timestamp':0.,'image':p.name,'imageSha256':sha(p),'sourceSha256':source,'sessionId':f'session-{i%3}','width':100,'height':100,'split':'holdout','reviews':[]}
    labels={'hipCrease':{'visibility':'visible','pointPx':[30,30]},'topOfKnee':{'visibility':'occluded' if hidden else 'visible','pointPx':None if hidden else [60,40]}}
    for reviewer in ('A','B'):
        f['reviews'].append({**{k:f[k] for k in ('frameId','frameIndex','imageSha256','sourceSha256')},'reviewerId':reviewer,'independent':True,'athleteConfirmed':True,'sameSideConfirmed':True,'side':'left','landmarks':copy.deepcopy(labels)})
    frame={'frameId':'f00000','frameIndex':0,'timestamp':0.,'sourceSha256':source,'sourceFrameRgbSha256':rgb_digest(im),'sourceWidth':100,'sourceHeight':100,'roi':[0,0,100,100],'image':im}
    result={'frames':[{'frameId':'f00000','athlete':'identified','side':'left','hipCrease':{'visibility':'visible','x':30/99,'y':30/99},'topOfKnee':{'visibility':'occluded' if hidden else 'visible','x':None if hidden else 60/99,'y':None if hidden else 40/99},'observation':'Synthetic only'}]}
    out=validated_result(result,[frame]);out.update({'modelRequested':'synthetic','modelReported':'synthetic','requestSha256':f'{i+1:064x}'})
    return f,out

class EvaluationTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=Path(self.temp.name)
        cases=[make_case(self.root,i,i>=24) for i in range(32)]
        self.doc={'schema':'dc-surface-review-v1','frames':[x[0] for x in cases]};self.out=[x[1] for x in cases]
    def tearDown(self):self.temp.cleanup()
    def run_eval(self):return evaluate(self.doc,self.root,self.out)
    def test_synthetic_gate_never_release(self):
        r=self.run_eval()
        self.assertTrue(r['criteriaMet']);self.assertEqual(r['counts']['correctVisible'],56)
        self.assertEqual(r['counts']['occludedLandmarks'],8);self.assertFalse(r['releaseEligible']);self.assertFalse(r['anatomicalDepthVerified'])
    def test_missing_counted(self):
        self.out.pop(0);r=self.run_eval()
        self.assertFalse(r['criteriaMet']);self.assertEqual(r['counts']['missedVisible'],2);self.assertEqual(r['counts']['missingFrames'],1)
    def test_wrong_side_and_hidden_false(self):
        self.out[0]['frames'][0]['side']='right';self.out[-1]['frames'][0]['candidates']['topOfKnee']={'status':'model-candidate','pointPx':[60,40]}
        r=self.run_eval();self.assertFalse(r['criteriaMet'])
        self.assertEqual(r['counts']['wrongSideVisible'],2);self.assertEqual(r['counts']['falseOnOccluded'],1)
    def test_pixel_digest_and_crop_mismatch(self):
        original=self.out[0]['frames'][0]['sourceFrameRgbSha256'];self.out[0]['frames'][0]['sourceFrameRgbSha256']='0'*64
        with self.assertRaisesRegex(ValueError,'source pixels'):self.run_eval()
        self.out[0]['frames'][0]['sourceFrameRgbSha256']=original;self.out[0]['frames'][0]['roi']=[0,0,99,100]
        with self.assertRaisesRegex(ValueError,'crop differs'):self.run_eval()
    def test_leakage_and_duplicate(self):
        extra=copy.deepcopy(self.doc['frames'][0]);extra['frameIndex']=4;extra['split']='train';self.doc['frames'].append(extra)
        with self.assertRaisesRegex(ValueError,'leakage'):self.run_eval()
        self.doc['frames'].pop();self.out.append(copy.deepcopy(self.out[0]))
        with self.assertRaisesRegex(ValueError,'Duplicate result'):self.run_eval()
    def test_unreviewed_not_scored(self):
        for f in self.doc['frames']: f['reviews']=[]
        r=self.run_eval();self.assertFalse(r['criteriaMet']);self.assertEqual(r['counts']['reviewedFrames'],0);self.assertEqual(r['unscoredResults'],32)
    def test_mixed_model(self):
        self.out[0]['modelReported']='another'
        with self.assertRaisesRegex(ValueError,'Mixed provider'):self.run_eval()
    def test_conflicting_reviewer(self):
        f=self.doc['frames'][0];r=copy.deepcopy(f['reviews'][0]);r['side']='right';f['reviews'].append(r)
        with self.assertRaisesRegex(ValueError,'Duplicate independent'):self.run_eval()
    def test_actual_decoding_matches_review_kit(self):
        v=self.root/'synthetic.mp4'
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=160x160:rate=30:duration=2','-c:v','libx264','-pix_fmt','yuv420p',str(v)],check=True)
        spec=self.root/'spec.json'
        spec.write_text(json.dumps({'cases':[{'video':v.name,'sourceSha256':sha(v),'sessionId':'test-session','caseId':'test-case','referenceAt':1.0}]}))
        kit=self.root/'kit';doc=create_kit(spec,self.root,kit)
        actual=build_frames(v,{'name':v.name,'sha256':sha(v),'width':160,'height':160,'checkpoint':{'bottomAt':1.0},'near':{'pair':{'a':{'x':.2,'y':.3},'b':{'x':.6,'y':.3}}}})
        f=next(x for x in doc['frames'] if x['frameIndex']==30)
        p=next(x for x in actual if x['frameIndex']==30)
        with Image.open(kit/f['image']) as im:
            self.assertEqual(p['sourceFrameRgbSha256'],rgb_digest(im))
            self.assertEqual(rgb_digest(im.crop(p['roi'])),rgb_digest(p['image']))
    def test_image_binding(self):
        Image.new('RGB',(100,100),'yellow').save(self.root/self.doc['frames'][0]['image'])
        with self.assertRaisesRegex(ValueError,'Reviewed image digest'):self.run_eval()
if __name__=='__main__':unittest.main()
