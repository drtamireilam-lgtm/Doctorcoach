"""Offline coverage checks for the optional human-selected crop."""
import unittest, importlib.util
from pathlib import Path
import numpy as np
spec=importlib.util.spec_from_file_location('extractor',Path(__file__).parents[1]/'scripts'/'extract-pose.py')
e=importlib.util.module_from_spec(spec);spec.loader.exec_module(e)
class TestROI(unittest.TestCase):
    def test_validated_bounds(self):
        self.assertEqual(e.validate_roi([.1,.2,.7,.9]),(.1,.2,.7,.9))
        for r in [[.9,.2,.1,.8],[0,0,.1,1],[0,0,1,2],[0,0,float('nan'),1],[True,0,1,1]]:
            with self.assertRaises(ValueError):e.validate_roi(r)
    def test_exact_mapping(self):
        frame=np.zeros((200,400,3),np.uint8)
        crop,box=e.crop_roi(frame,e.validate_roi([.25,.1,.75,.8]))
        self.assertEqual(crop.shape,(140,200,3))
        self.assertEqual(e.map_roi_point(.5,.5,box,400,200),(.5,.45))
        self.assertEqual(e.map_roi_point(0,0,box,400,200),(.25,.1))
        self.assertEqual(e.map_roi_point(1,1,box,400,200),(.75,.8))
        _,full=e.crop_roi(frame,None)
        self.assertEqual(e.map_roi_point(.3,.4,full,400,200),(.3,.4))
if __name__=='__main__':unittest.main()
