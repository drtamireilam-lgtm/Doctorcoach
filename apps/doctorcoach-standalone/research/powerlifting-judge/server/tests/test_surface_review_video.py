import hashlib,json,subprocess,sys,tempfile,unittest
from pathlib import Path
from PIL import Image
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from surface_review_video import overlay,build
from surface_dataset import sha,frame_times

class ReviewVideoTests(unittest.TestCase):
    def test_no_evidence_never_draws_geometry(self):
        img=Image.new('RGB',(256,256),'gray')
        result,marks=overlay(img,{'timestamp':1.0})
        self.assertFalse(marks)
        self.assertEqual(result.getpixel((120,120)),img.getpixel((120,120)))
    def test_legacy_estimate_is_explicitly_provisional(self):
        img=Image.new('RGB',(256,256),'gray')
        f={'timestamp':1.0,'previousEstimate':{'independent':False,'status':'provisional','hipCreasePx':[85,130],'topOfKneePx':[140,120]}}
        result,marks=overlay(img,f)
        self.assertTrue(marks)
        self.assertEqual(result.getpixel((85,130)),(255,104,104))
        self.assertEqual(result.getpixel((30,120)),(84,236,170))
        f['previousEstimate']['topOfKneePx']=[300,120]
        self.assertFalse(overlay(img,f)[1])
    def test_actual_render_and_binding(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d);v=p/'source.mp4';im=p/'frame.png';out=p/'render.mp4'
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=256x256:rate=30:duration=3','-c:v','libx264','-pix_fmt','yuv420p',str(v)],check=True)
            ts=frame_times(v);idx=30
            subprocess.run(['ffmpeg','-v','error','-i',str(v),'-vf',f'select=eq(n\\,{idx})','-frames:v','1','-threads','1',str(im)],check=True)
            f={'sourceFile':v.name,'sourceSha256':sha(v),'image':im.name,'imageSha256':sha(im),'frameIndex':idx,'timestamp':ts[idx],'width':256,'height':256}
            r=build(v,p,f,out,2.0)
            self.assertEqual(r['outputFrames'],165)
            self.assertEqual(r['freezeOutputFrames'],[30,74])
            self.assertFalse(r['previousEstimateShown'])
            self.assertFalse(r['releaseEligible'])
            self.assertEqual(r['outputSha256'],sha(out))
            with self.assertRaisesRegex(ValueError,'Source mismatch'):
                build(v,p,{**f,'sourceSha256':'0'*64},p/'invalid.mp4',2.0)
            with self.assertRaisesRegex(ValueError,'Frame mismatch'):
                build(v,p,{**f,'frameIndex':31},p/'invalid.mp4',2.0)
            with self.assertRaisesRegex(ValueError,'Reference image not'):
                build(v,p,{**f,'frameIndex':31,'timestamp':ts[31]},p/'invalid.mp4',2.0)
            self.assertFalse((p/'invalid.mp4').exists())

if __name__=='__main__':unittest.main()
