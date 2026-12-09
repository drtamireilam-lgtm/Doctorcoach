import unittest,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import numpy as np
from PIL import Image
from surface_evidence import assess_frame,vertical_obstruction
from leg_evidence import segment_hist

class SurfaceEvidenceTests(unittest.TestCase):
    def test_long_vertical_edge_is_veto_not_anatomy(self):
        gray=np.zeros((200,200),float);gray[:,100:]=200
        self.assertTrue(vertical_obstruction(gray,100,100,60)["possible"])
    def test_blank_frame_does_not_invent_surface(self):
        q={"hipCentre":{"x":.3,"y":.5},"kneeCentre":{"x":.7,"y":.5}}
        r=assess_frame(Image.new("RGB",(200,200),"gray"),q)
        self.assertIsNone(r["hipCrease"]);self.assertIsNone(r["topOfKnee"])
        self.assertFalse(r["anatomicalDepthVerified"])
        self.assertFalse(r["regions"]["hipRegion"]["probe"]["candidates"])
    def test_leg_patch_histogram_is_bounded(self):
        im=Image.new("RGB",(200,200),"blue")
        r=segment_hist(im,{"x":.3,"y":.5},{"x":.7,"y":.5})
        self.assertEqual(len(r),64);self.assertAlmostEqual(sum(r),1.0,places=4)

if __name__=="__main__":unittest.main()
