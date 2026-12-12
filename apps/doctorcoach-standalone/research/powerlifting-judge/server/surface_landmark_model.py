"""Experimental supervised visual landmark head. No weights are trained on
unreviewed or non-independent human annotations. No official judgment."""
import sys,json,hashlib,math
from pathlib import Path
import numpy as np
from PIL import Image
from surface_training_integrity import alias, check_assignments

GRID=96
LANDMARKS=("hipCrease","topOfKnee")
# Initial engineering admission criteria, NOT a statistical accuracy guarantee.
GATE={"trainSessions":6,"holdoutSessions":3,"trainVisible":48,"holdoutVisible":24,"trainObscured":12,"holdoutObscured":8}
def sha(p):
    with Path(p).open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def validpoint(p,w,h):
    return isinstance(p,list) and len(p)==2 and all(type(x) in (int,float) and math.isfinite(x) for x in p) and 0<=p[0]<w and 0<=p[1]<h

def consensus(frame):
    w,h=frame["width"],frame["height"];reviews=frame.get("reviews",[])
    rs={}
    for r in reviews:
        # Independence and athlete/side are reviewer attestations, not inferred.
        if all(r.get(k)==frame.get(k) and frame.get(k) is not None for k in ("frameId","sourceSha256","imageSha256","frameIndex")) and r.get("independent") is True and r.get("athleteConfirmed") is True and r.get("sameSideConfirmed") is True and r.get("side") in ("left","right") and r.get("reviewerId"):
            reviewer = alias(r["reviewerId"])
            if not reviewer or reviewer in rs:return None
            rs[reviewer]=r
    if len(rs)<2:return None
    rr=list(rs.values())
    if len({r["side"] for r in rr})!=1:return None
    labels={}
    for k in LANDMARKS:
        values=[r.get("landmarks",{}).get(k,{}) for r in rr];statuses={p.get("visibility") for p in values}
        if statuses=={"visible"}:
            coords=[p.get("pointPx") for p in values]
            if not all(validpoint(p,w,h) for p in coords):return None
            if max(math.dist(a,b) for a in coords for b in coords)>max(4,min(w,h)*.018):return None
            labels[k]={"visible":True,"pointPx":[float(np.mean([p[i] for p in coords])) for i in (0,1)]}
        elif statuses=={"occluded"}:
            if any(p.get("pointPx") is not None for p in values):return None
            labels[k]={"visible":False,"pointPx":None}
        else:return None
    return labels

def readiness(doc,root):
    root=Path(root).resolve()
    if doc.get("schema")!="dc-surface-review-v1":raise ValueError("Unknown dataset schema")
    frames=doc.get("frames",[])
    if len(frames)>20000:raise ValueError("Frame limit")
    check_assignments(frames, root, development_sources=doc.get('developmentSourceSha256s', []))
    sessions={"train":set(),"holdout":set()};sources={"train":set(),"holdout":set()};images={"train":set(),"holdout":set()}
    counts={"trainVisible":0,"holdoutVisible":0,"trainObscured":0,"holdoutObscured":0}
    admitted=[];ignored=0;all_ids=set()
    for f in frames:
        # Source and image are bound before any review is considered.
        if f["frameId"] in all_ids:raise ValueError("Duplicate frame")
        all_ids.add(f["frameId"])
        image=(root/f["image"]).resolve()
        if not image.is_relative_to(root) or not image.is_file() or sha(image)!=f["imageSha256"]:raise ValueError("Image digest mismatch")
        with Image.open(image) as im:
            if list(im.size)!=[f["width"],f["height"]]:raise ValueError("Image dimensions mismatch")
        labels=consensus(f);split=f.get("split","unassigned")
        if labels is None or split not in sessions:ignored+=1;continue
        if not f.get("sessionId") or not f.get("sourceSha256"):raise ValueError("Missing grouping")
        sessions[split].add(alias(f["sessionId"]));sources[split].add(f["sourceSha256"]);images[split].add(f["imageSha256"])
        if all(v["visible"] for v in labels.values()):counts[split+"Visible"]+=1
        if any(not v["visible"] for v in labels.values()):counts[split+"Obscured"]+=1
        admitted.append((f,labels,split,image))
    if sessions["train"]&sessions["holdout"] or sources["train"]&sources["holdout"] or images["train"]&images["holdout"]:raise ValueError("Train/holdout leakage")
    counts.update({"trainSessions":len(sessions["train"]),"holdoutSessions":len(sessions["holdout"])})
    missing={k:max(0,v-counts[k]) for k,v in GATE.items() if counts[k]<v}
    return {"ready":not missing,"counts":counts,"requirements":GATE,"shortfall":missing,"ignored":ignored,"releaseEligible":False},admitted

def roi_crop(img,roi):
    w,h=img.size
    u=[roi.get(k) for k in ("x","y","width","height")]
    if not all(type(x) in (int,float) and math.isfinite(x) for x in u):raise ValueError("Invalid ROI")
    x,y,rw,rh=u
    if not (x>=0 and y>=0 and rw>0 and rh>0 and x+rw<=1.00001 and y+rh<=1.00001):raise ValueError("Invalid ROI bounds")
    box=(round(x*w),round(y*h),round((x+rw)*w),round((y+rh)*h))
    if min(box[2]-box[0],box[3]-box[1])<32:raise ValueError("ROI too small")
    return img.crop(box),box

def features(img):
    # Dense local color/texture and gradient features, not annotation-derived geometry.
    a=np.asarray(img.convert("RGB").resize((GRID,GRID),Image.Resampling.BILINEAR),dtype=np.float64)/255.0
    gray=a.mean(axis=2);gx=np.gradient(gray,axis=1);gy=np.gradient(gray,axis=0)
    yy,xx=np.mgrid[0:GRID,0:GRID];xx=xx/(GRID-1);yy=yy/(GRID-1)
    def avg(z,r):
        p=np.pad(z,((r,r),(r,r)),mode="edge")
        q=np.lib.stride_tricks.sliding_window_view(p,(2*r+1,2*r+1));return q.mean(axis=(-1,-2))
    parts=[a[:,:,0],a[:,:,1],a[:,:,2],gray,gx,gy,np.abs(gx),np.abs(gy),xx,yy,xx*yy]
    for r in (2,5):
        for c in range(3):parts.append(avg(a[:,:,c],r))
        parts.extend([avg(np.abs(gx),r),avg(np.abs(gy),r),avg(gray*gray,r)-avg(gray,r)**2])
    return np.stack(parts,axis=-1).reshape(-1,len(parts))

def target(point,box):
    if point is None:return np.zeros(GRID*GRID)
    x=(point[0]-box[0])/(box[2]-box[0])*(GRID-1);y=(point[1]-box[1])/(box[3]-box[1])*(GRID-1)
    if not (0<=x<GRID and 0<=y<GRID):raise ValueError("Visible label outside independently defined ROI")
    yy,xx=np.mgrid[0:GRID,0:GRID];return np.exp(-((xx-x)**2+(yy-y)**2)/(2*2.2**2)).reshape(-1)

def fit_heatmap(samples):
    # Weighted ridge regression over image patches. Each landmark is a separate
    # supervised heatmap; it is deliberately a research baseline, not trained AI parity.
    normal=None;rhs=None
    for img,roi,labels in samples:
        crop,box=roi_crop(img,roi);f=features(crop);x=np.column_stack([f,np.ones(len(f))])
        y=np.column_stack([target(labels[k]["pointPx"] if labels[k]["visible"] else None,box) for k in LANDMARKS])
        weights=1+20*np.max(y,axis=1);a=x.T@(x*weights[:,None]);b=x.T@(y*weights[:,None])
        normal=a if normal is None else normal+a;rhs=b if rhs is None else rhs+b
    if normal is None:raise ValueError("No training labels")
    coef=np.linalg.solve(normal+.05*np.eye(normal.shape[0]),rhs)
    return {"schema":"dc-experimental-surface-heatmap-v1","grid":GRID,"weights":coef.tolist(),"releaseEligible":False}

def predict(model,img,roi):
    if model.get("schema")!="dc-experimental-surface-heatmap-v1" or model.get("grid")!=GRID:raise ValueError("Invalid model")
    crop,box=roi_crop(img,roi);f=features(crop);a=np.column_stack([f,np.ones(len(f))]);coef=np.asarray(model["weights"],float)
    if coef.shape!=(a.shape[1],2) or not np.isfinite(coef).all():raise ValueError("Invalid coefficients")
    heat=a@coef;out={}
    for i,k in enumerate(LANDMARKS):
        j=int(np.argmax(heat[:,i]));y,x=divmod(j,GRID);score=float(heat[j,i])
        out[k]={"pointPx":[box[0]+x/(GRID-1)*(box[2]-box[0]),box[1]+y/(GRID-1)*(box[3]-box[1])],"score":score} if score>=.25 else None
    return {"candidates":out,"anatomicalDepthVerified":False,"hipCrease":None,"topOfKnee":None,"officialJudgment":None,"releaseEligible":False}

def train(doc,root,out):
    status,rows=readiness(doc,root)
    if not status["ready"]:return status
    def samples(split):
        for f,labels,s,path in rows:
            if s==split:
                with Image.open(path) as im:yield im.convert("RGB"),f["roi"],labels
    model=fit_heatmap(samples("train"));errors={k:[] for k in LANDMARKS};missed=0;false_on_hidden=0
    for img,roi,labels in samples("holdout"):
        p=predict(model,img,roi)["candidates"]
        for k in LANDMARKS:
            if labels[k]["visible"]:
                if p[k] is None:missed+=1
                else:errors[k].append(math.dist(p[k]["pointPx"],labels[k]["pointPx"])/math.hypot(img.width,img.height))
            elif p[k] is not None:false_on_hidden+=1
    model["heldOut"]={"normalizedErrors":{k:{"n":len(v),"median":float(np.median(v)) if v else None,"max":max(v) if v else None} for k,v in errors.items()},"missed":missed,"falseOnHidden":false_on_hidden}
    model["datasetSha256"]=hashlib.sha256(json.dumps(doc,sort_keys=True).encode()).hexdigest()
    Path(out).write_text(json.dumps(model))
    return {**status,"trainedExperimentalModel":True,"heldOut":model["heldOut"]}

if __name__=="__main__":
    manifest,root,out=sys.argv[1:];result=train(json.loads(Path(manifest).read_text()),root,out);print(json.dumps(result,indent=2))
    if not result["ready"]:sys.exit(2)
