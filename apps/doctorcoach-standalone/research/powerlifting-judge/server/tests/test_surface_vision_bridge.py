import json,os,sys,unittest
from pathlib import Path
from unittest.mock import patch
from PIL import Image
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from surface_vision_bridge import build_request,validated_result,remote_inference

def frame():
    return {'frameId':'f00001','frameIndex':1,'timestamp':.03333,'roi':[10,20,110,120],'sourceWidth':200,'sourceHeight':200,'sourceSha256':'a'*64,'sourceFrameRgbSha256':'b'*64,'image':Image.new('RGB',(100,100),'gray')}
def result():
    return {'frames':[{'frameId':'f00001','athlete':'identified','side':'left','hipCrease':{'visibility':'visible','x':.5,'y':.5},'topOfKnee':{'visibility':'occluded','x':None,'y':None},'observation':'synthetic test only'}]}

class BridgeTests(unittest.TestCase):
    def test_no_upload_without_permission(self):
        def never(x):self.fail('Transport invoked')
        with self.assertRaises(PermissionError):remote_inference([frame()],transport=never)
    def test_config_required(self):
        with patch.dict(os.environ,{'OPENAI_API_KEY':'','DOCTORCOACH_VISION_MODEL':''}):
            with self.assertRaisesRegex(RuntimeError,'not configured'):remote_inference([frame()],allow_private_upload=True)
    def test_structure_and_coordinates(self):
        f=frame();req=build_request('synthetic-test',[f])
        self.assertFalse(req['store']);self.assertEqual(req['text']['format']['type'],'json_schema')
        self.assertTrue(req['input'][0]['content'][-1]['image_url'].startswith('data:image/png;base64,'))
        r=validated_result(result(),[f])
        self.assertEqual(r['frames'][0]['candidates']['hipCrease']['pointPx'],[59.5,69.5])
        self.assertIsNone(r['frames'][0]['candidates']['topOfKnee']['pointPx'])
        self.assertFalse(r['releaseEligible']);self.assertIsNone(r['hipCrease'])
    def test_fail_closed(self):
        for change in ('unknown-id','hidden-point','invalid-coordinates','unknown-side'):
            v=result();r=v['frames'][0]
            if change=='unknown-id':r['frameId']='wrong'
            elif change=='hidden-point':r['topOfKnee']['x']=.4
            elif change=='invalid-coordinates':r['hipCrease']['x']=2
            else:r['side']='unknown'
            with self.assertRaises(ValueError):validated_result(v,[frame()])
    def test_bad_input_never_transmitted(self):
        with patch.dict(os.environ,{'OPENAI_API_KEY':'not-real','DOCTORCOACH_VISION_MODEL':'mock-only'}):
            f=frame();f['sourceFrameRgbSha256']=None
            with self.assertRaisesRegex(ValueError,'provenance'):
                remote_inference([f],allow_private_upload=True,transport=lambda _:self.fail('Transport invoked'))
    def test_mock_provider_only(self):
        response={'status':'completed','output':[{'type':'message','content':[{'type':'output_text','text':json.dumps(result())}]}]}
        with patch.dict(os.environ,{'OPENAI_API_KEY':'not-real','DOCTORCOACH_VISION_MODEL':'mock-only'}):
            r=remote_inference([frame()],allow_private_upload=True,transport=lambda _:response)
            self.assertFalse(r['anatomicalDepthVerified'])
            with self.assertRaisesRegex(ValueError,'Provider incomplete'):
                remote_inference([frame()],allow_private_upload=True,transport=lambda _:{'status':'incomplete'})
        # No actual network call.
if __name__=='__main__':unittest.main()
