"""Synthetic mechanism tests, not anatomical validation."""
import importlib.util,pathlib,unittest
import cv2,numpy as np
path=pathlib.Path(__file__).resolve().parents[1]/'scripts'/'track-surface-optical.py'
spec=importlib.util.spec_from_file_location('surface_optical',path)
mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
class OpticalTests(unittest.TestCase):
    def test_local_translation(self):
        rng=np.random.default_rng(12)
        a=rng.integers(0,255,(100,100),dtype=np.uint8)
        b=cv2.warpAffine(a,np.float32([[1,0,2],[0,1,1]]),(100,100))
        q,reason=mod.move_point(a,b,np.array([50,50],dtype=np.float32))
        self.assertIsNone(reason);self.assertLess(np.linalg.norm(q-[52,51]),.5)
    def test_low_texture_and_border_are_withheld(self):
        a=np.zeros((100,100),np.uint8)
        self.assertEqual(mod.move_point(a,a,np.array([50,50]))[1],'low-texture')
        self.assertEqual(mod.move_point(a,a,np.array([3,3]))[1],'border')
if __name__=='__main__':unittest.main()
