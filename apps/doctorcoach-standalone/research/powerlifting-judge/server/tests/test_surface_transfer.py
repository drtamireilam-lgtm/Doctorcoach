import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import numpy as np
from PIL import Image
from surface_transfer import match,patch,follow,transfer_pair
from surface_transfer_video import bar_roi

def sample(x,y,second=None):
    img=Image.new('RGB',(160,140),(40,50,60))
    motif=Image.fromarray(np.random.default_rng(2026).integers(0,255,(25,25,3),dtype=np.uint8))
    img.paste(motif,(x-12,y-12))
    if second:img.paste(motif,(second[0]-12,second[1]-12))
    return img

class TransferTests(unittest.TestCase):
    def test_exact_shift(self):
        a=sample(50,60);b=sample(56,64);t=patch(a,[50,60],12)
        r=match(b,t)
        self.assertEqual(r['status'],'correspondence-candidate')
        self.assertEqual(r['best']['pointPx'],[56,64])
        # Gradient boundary samples differ between cropped and full images.
        self.assertGreater(r['best']['score'],.90)
        f=follow(a,b,[50,60],a,[50,60],r=10,search=12)
        self.assertEqual(f['status'],'correspondence-candidate')
        self.assertEqual(f['best']['pointPx'],[56,64])
    def test_duplicate_and_blank_abstain(self):
        a=sample(50,60);b=sample(56,64,(110,90))
        r=match(b,patch(a,[50,60],12))
        self.assertEqual(r['reason'],'ambiguous-match')
        blank=Image.new('RGB',(160,140),'gray')
        self.assertNotEqual(match(blank,patch(a,[50,60],12))['status'],'correspondence-candidate')
        self.assertEqual(match(a,patch(blank,[50,60],12))['reason'],'low-texture')
    def test_no_anatomical_claim(self):
        a=sample(50,60);b=sample(56,64)
        r=transfer_pair(a,b,{'hip':[50,60],'knee':[100,100]})
        self.assertFalse(r['anatomicalDepthVerified']);self.assertIsNone(r['hipCrease'])
        self.assertFalse(r['releaseEligible'])
    def test_bar_roi(self):
        row={'width':512,'height':910,'near':{'pair':{'a':{'x':.2,'y':.4},'b':{'x':.6,'y':.4}}}}
        r=bar_roi(row)
        self.assertTrue(0<=r[0]<r[2]<=512 and 0<=r[1]<r[3]<=910)
        self.assertIsNone(bar_roi({'width':512,'height':910,'near':None}))
        row['near']['pair']['b']['x']=.21;self.assertIsNone(bar_roi(row))

if __name__=='__main__':unittest.main()
