import copy,math,sys,tempfile,unittest,json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from PIL import Image,ImageDraw
from surface_landmark_model import fit_heatmap,predict,consensus,readiness,sha
from surface_merge_reviews import merge
ROI={"x":0,"y":0,"width":1,"height":1}
def mock_frame(id="f1"):
    return {"frameId":id,"frameIndex":4,"sourceSha256":"source-A","imageSha256":"image-A","width":128,"height":128,"reviews":[]}
def review(f,name,independent=True):
    return {**{k:f[k] for k in ("frameId","frameIndex","sourceSha256","imageSha256")},"reviewerId":name,"independent":independent,"athleteConfirmed":True,"sameSideConfirmed":True,"side":"left",
        "landmarks":{"hipCrease":{"visibility":"visible","pointPx":[25,30]},"topOfKnee":{"visibility":"visible","pointPx":[80,32]}}}
class ModelTests(unittest.TestCase):
    def test_provisional_or_single_label_not_admitted(self):
        f=mock_frame();f["previousEstimate"]={"hipCreasePx":[25,30],"topOfKneePx":[80,32]}
        self.assertIsNone(consensus(f));f["reviews"]=[review(f,"A"),review(f,"B",False)]
        self.assertIsNone(consensus(f))
    def test_two_reviewers_must_agree_and_match_frame(self):
        f=mock_frame();f["reviews"]=[review(f,"A"),review(f,"B")]
        self.assertIsNotNone(consensus(f));f["reviews"][1]["landmarks"]["hipCrease"]["pointPx"]=[60,70]
        self.assertIsNone(consensus(f))
        f["reviews"][1]=review(f,"B");f["reviews"][1]["imageSha256"]="other"
        self.assertIsNone(consensus(f))
    def test_merge_rejects_other_frame_or_duplicate_reviewer(self):
        f=mock_frame();d={"schema":"dc-surface-review-v1","frames":[f]}
        e={"schema":"dc-surface-review-export-v1","reviews":[review(f,"A")]}
        merge(d,[e]);self.assertEqual(len(f["reviews"]),1)
        with self.assertRaises(ValueError):merge(d,[e])
        bad=copy.deepcopy(e);bad["reviews"][0]["reviewerId"]="B";bad["reviews"][0]["sourceSha256"]="wrong"
        with self.assertRaises(ValueError):merge(d,[bad])
    def test_session_leakage_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp);frames=[]
            for i,split in enumerate(("train","holdout")):
                image=p/f"{i}.png";Image.new("RGB",(128,128),(30+i,30,30)).save(image)
                f=mock_frame(str(i));f.update({"image":image.name,"imageSha256":sha(image),"sourceSha256":str(i),"sessionId":"same-session","split":split})
                f["reviews"]=[review(f,"A"),review(f,"B")];frames.append(f)
            with self.assertRaises(ValueError):readiness({"schema":"dc-surface-review-v1","frames":frames},p)
    def test_fit_and_holdout_synthetic_markers_without_anatomy_claim(self):
        def sample(a,b):
            im=Image.new("RGB",(128,128),(50,50,50));d=ImageDraw.Draw(im)
            for p,c in [(a,"red"),(b,"green")]:d.ellipse([p[0]-4,p[1]-4,p[0]+4,p[1]+4],fill=c)
            return im,ROI,{"hipCrease":{"visible":True,"pointPx":a},"topOfKnee":{"visible":True,"pointPx":b}}
        m=fit_heatmap([sample([20+i*13,25+(i%3)*16],[85-i*8,81+(i%2)*14]) for i in range(6)])
        for a,b in [([64,30],[100,95]),([29,70],[84,51])]:
            im,_,_=sample(a,b);r=predict(m,im,ROI)
            self.assertLess(math.dist(r["candidates"]["hipCrease"]["pointPx"],a),3)
            self.assertLess(math.dist(r["candidates"]["topOfKnee"]["pointPx"],b),3)
            self.assertFalse(r["anatomicalDepthVerified"]);self.assertIsNone(r["hipCrease"]);self.assertFalse(r["releaseEligible"])
        self.assertEqual(predict(m,Image.new("RGB",(128,128),(50,50,50)),ROI)["candidates"],{"hipCrease":None,"topOfKnee":None})
if __name__=="__main__":unittest.main()
