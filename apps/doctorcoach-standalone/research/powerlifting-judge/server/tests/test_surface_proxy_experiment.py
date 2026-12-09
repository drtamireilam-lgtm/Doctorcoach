import json,sys,tempfile,unittest
from pathlib import Path
from PIL import Image
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from surface_dataset import sha
from surface_proxy_experiment import prepare,experiment
from surface_proxy_patch import descriptor,fit,infer

class ProxyTests(unittest.TestCase):
    def test_proxy_data_cannot_become_anatomical_label(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);img=root/'a.png';Image.new('RGB',(128,128),'gray').save(img)
            f={'frameId':'a','caseId':'a','sourceSha256':'A','imageSha256':sha(img),'frameIndex':1,'width':128,'height':128,'image':'a.png','sessionId':'S'}
            r={**{k:f[k] for k in ('frameId','caseId','sourceSha256','imageSha256','frameIndex','width','height')},'independent':False,'annotationKind':'visible-near-side-knee-sleeve-contour-proxy-not-anatomy','hipCrease':{'visibility':'uncertain','pointPx':None},'topOfKnee':{'visibility':'uncertain','pointPx':None},'kneeSleeveContour':{'visibility':'visible-proxy','pointPx':[60,60]},'referenceRoi':{'x':0,'y':0,'width':1,'height':1}}
            m={'frames':[f]};d={'schema':'dc-proxy-review-single-v1','rows':[r]}
            self.assertEqual(len(prepare(m,d,root)),1)
            r['hipCrease']['pointPx']=[40,40]
            with self.assertRaisesRegex(ValueError,'Anatomical point'):prepare(m,d,root)
            r['hipCrease']['pointPx']=None;r['kneeSleeveContour']['visibility']='occluded-or-uncertain'
            with self.assertRaisesRegex(ValueError,'Hidden proxy'):prepare(m,d,root)
    def test_no_positive_training(self):
        x=descriptor(Image.new('RGB',(128,128),'gray'))
        self.assertEqual(x.shape,(96*96,125))
        self.assertIsNone(fit([{'x':x,'y':np.zeros(len(x))}]))
        self.assertIsNone(infer(None,{})['candidatePx'])

if __name__=='__main__':unittest.main()
