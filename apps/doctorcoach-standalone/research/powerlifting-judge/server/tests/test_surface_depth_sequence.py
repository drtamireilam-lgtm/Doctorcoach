import copy,sys,tempfile,unittest,subprocess
from pathlib import Path
from PIL import Image
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from surface_dataset import sha,frame_times
from surface_vision_bridge import build_frames,validated_result,rgb_digest
from surface_depth_sequence import select,evaluate_clip,projected_band

def fake_output(margins=None):
    margins=margins or [-10,-5,0,4,10,4,0,-5,-10]
    rows=[]
    for n,m in enumerate(margins):
        rows.append({'frameId':f'f{n:05d}','frameIndex':n*3,'timestamp':n/10,'sourceSha256':'a'*64,'sourceFrameRgbSha256':f'{n+1:064x}','cropRgbSha256':'b'*64,'sourceWidth':150,'sourceHeight':150,'roi':[0,0,150,150],'side':'left','athlete':'identified','candidates':{'hipCrease':{'status':'model-candidate','pointPx':[40,75+m]},'topOfKnee':{'status':'model-candidate','pointPx':[90,75]}}})
    return {'schema':'dc-private-vision-candidates-v2','frames':rows,'releaseEligible':False,'anatomicalDepthVerified':False}
class SequenceTests(unittest.TestCase):
    def test_candidate_not_a_verdict(self):
        o=select(fake_output())
        self.assertEqual(o['sampledFrame']['frameIndex'],12)
        self.assertEqual(o['projection']['band'],'below-image-line')
        self.assertFalse(o['projection']['cameraSuitabilityVerified']);self.assertFalse(o['releaseEligible'])
        self.assertIsNone(o['officialJudgment'])
    def test_borderline_band(self):
        self.assertEqual(projected_band(.019),'borderline')
        self.assertEqual(projected_band(-.019),'borderline')
        self.assertEqual(projected_band(-.03),'above-image-line')
    def test_abstain_on_missing_or_hidden_or_side_change(self):
        d=fake_output();d['frames'][4]['candidates']['hipCrease']={'status':'occluded','pointPx':None}
        self.assertEqual(select(d)['reason'],'hidden-or-uncertain-landmark')
        d=fake_output();d['frames'][4]['side']='right'
        self.assertEqual(select(d)['reason'],'anatomical-side-changed')
        d=fake_output();d['frames'].pop(4)
        self.assertEqual(select(d)['reason'],'discontinuous-sampling')
    def test_edge_and_ambiguous_peaks(self):
        self.assertEqual(select(fake_output([10,9,8,7,6,5,4,3,2]))['reason'],'peak-at-window-edge')
        self.assertEqual(select(fake_output([-10,-5,10,0,10,0,-2,-5,-10]))['reason'],'ambiguous-peak')
        self.assertEqual(select(fake_output([-10,-5,10,10,10,10,8,5,-10]))['reason'],'ambiguous-peak')
    def test_reject_wrong_source(self):
        d=fake_output();d['frames'][4]['sourceSha256']='c'*64
        with self.assertRaisesRegex(ValueError,'Mixed source'):select(d)
    def test_real_decoded_clip_mocked_model_and_review(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'sample.mp4'
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=160x160:rate=30:duration=3','-c:v','libx264','-pix_fmt','yuv420p',str(p)],check=True)
            source=sha(p);row={'name':p.name,'sha256':source,'width':160,'height':160,'checkpoint':{'bottomAt':1.5},'near':{'pair':{'a':{'x':.2,'y':.3},'b':{'x':.6,'y':.3}}}}
            frames=build_frames(p,row);self.assertEqual(len(frames),9)
            values=[.1,.2,.3,.4,.6,.4,.3,.2,.1]
            data={'frames':[{'frameId':f['frameId'],'athlete':'identified','side':'left','hipCrease':{'visibility':'visible','x':.3,'y':m+.2},'topOfKnee':{'visibility':'visible','x':.8,'y':.4},'observation':'Synthetic system test'} for f,m in zip(frames,values)]}
            out=validated_result(data,frames);out.update({'modelReported':'synthetic','requestSha256':'a'*64})
            peak=frames[4]['frameIndex'];ref=[{'sourceSha256':source,'sessionId':'synthetic','reviewerId':name,'independent':True,'athleteConfirmed':True,'sameSideConfirmed':True,'fullClipReviewed':True,'cameraSuitable':True,'side':'left','bottomWindowFrames':[peak-1,peak+1],'projectedDepthBand':'below-image-line'} for name in ('A','B')]
            r=evaluate_clip(p,row,out,ref,'synthetic')
            self.assertEqual(r['status'],'scored-research-only');self.assertTrue(r['timingWithinTolerance']);self.assertTrue(r['sameSide']);self.assertTrue(r['projectedBandAgreement']);self.assertFalse(r['releaseEligible'])
            self.assertEqual(evaluate_clip(p,row,out,ref[:1],'synthetic')['status'],'blocked')
            contradictory=copy.deepcopy(ref);contradictory[1]['bottomWindowFrames']=[peak+4,peak+5]
            self.assertEqual(evaluate_clip(p,row,out,contradictory,'synthetic')['status'],'blocked')
            off=copy.deepcopy(ref)
            for reviewer in off:reviewer['bottomWindowFrames']=[peak+9,peak+10]
            self.assertFalse(evaluate_clip(p,row,out,off,'synthetic')['timingWithinTolerance'])
            wrong=copy.deepcopy(out);wrong['frames'][4]['sourceFrameRgbSha256']='b'*64
            with self.assertRaisesRegex(ValueError,'Frame identity'):evaluate_clip(p,row,wrong,ref,'synthetic')
            del out['frames'][4]
            with self.assertRaisesRegex(ValueError,'Incomplete'):evaluate_clip(p,row,out,ref,'synthetic')
if __name__=='__main__':unittest.main()
