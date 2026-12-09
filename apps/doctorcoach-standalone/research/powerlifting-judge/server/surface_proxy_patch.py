"""Single-review sleeve proxy: local contrast-normalized patch classifier.
Research diagnostic only, no anatomical point, judgment, or exported weights.
"""
import sys,math,json
from pathlib import Path
import numpy as np
from PIL import Image
from surface_proxy_experiment import prepare
from surface_landmark_model import roi_crop,GRID,target

SCORE_GATE=.78
PEAK_MARGIN=.045

def descriptor(img):
    a=np.asarray(img.convert('RGB').resize((GRID,GRID),Image.Resampling.BILINEAR),dtype=np.float64)/255
    grey=a.mean(2);gx=np.gradient(grey,axis=1);gy=np.gradient(grey,axis=0)
    # Gray/gradient neighborhood, no absolute screen coordinates or garment hue.
    channels=np.stack([grey,np.abs(gx),np.abs(gy),gx,gy],axis=-1)
    p=np.pad(channels,((8,8),(8,8),(0,0)),mode='edge')
    offsets=(-8,-4,0,4,8)
    z=np.stack([p[8+dy:8+dy+GRID,8+dx:8+dx+GRID] for dy in offsets for dx in offsets],axis=2)
    z=z-z.mean(axis=2,keepdims=True)
    z=z/(np.sqrt((z*z).mean(axis=2,keepdims=True))+.035)
    return z.reshape(GRID*GRID,-1)

def matrix(rows,mode):
    data=[]
    for f,r,im in rows:
        roi=r['referenceRoi'] if mode=='reference-roi' else {'x':0,'y':0,'width':1,'height':1}
        crop,box=roi_crop(im,roi)
        point=r['kneeSleeveContour']['pointPx'];y=target(point,box)
        data.append({'source':f['sourceSha256'],'frameId':f['frameId'],'x':descriptor(crop),'y':y,'point':point,'box':box,'w':im.width,'h':im.height})
    return data

def fit(rows):
    rng=np.random.default_rng(2106);pos=[];neg=[]
    for r in rows:
        x,y=r['x'],r['y'];p=np.flatnonzero(y>=.65);n=np.flatnonzero(y<=.005)
        if len(p):pos.append(x[p])
        if len(n):neg.append(x[rng.choice(n,min(320,len(n)),replace=False)])
    if not pos or not neg:return None
    a=np.concatenate(pos);b=np.concatenate(neg)
    # Deterministic class-balanced logistic regression. Fixed regularization and
    # no holdout optimization. Separate positives and negatives for visibility.
    data=np.concatenate([a,b]);labels=np.concatenate([np.ones(len(a)),np.zeros(len(b))])
    weight=np.concatenate([np.full(len(a),.5/len(a)),np.full(len(b),.5/len(b))])
    center=data.mean(0);scale=np.maximum(.1,data.std(0));x=(data-center)/scale
    x=np.column_stack([x,np.ones(len(x))]);c=np.zeros(x.shape[1])
    sigmoid=lambda z:1/(1+np.exp(-np.clip(z,-40,40)))
    for _ in range(140):
        score=sigmoid(x@c);g=x.T@((score-labels)*weight);g[:-1]+=.08*c[:-1]
        c-=.12*g
    return center,scale,c

def infer(model,row):
    if model is None:return {'candidatePx':None,'score':None,'margin':None,'reason':'no-visible-training'}
    center,scale,c=model;x=(row['x']-center)/scale;h=1/(1+np.exp(-np.clip(x@c[:-1]+c[-1],-40,40)))
    i=int(np.argmax(h));gy,gx=divmod(i,GRID);score=float(h[i]);z=h.reshape(GRID,GRID).copy()
    z[max(0,gy-6):gy+7,max(0,gx-6):gx+7]=-1
    margin=score-float(z.max())
    if score<SCORE_GATE or margin<PEAK_MARGIN:
        return {'candidatePx':None,'score':score,'margin':margin,'reason':'weak-or-competing-peaks'}
    x0,y0,x1,y1=row['box']
    return {'candidatePx':[min(row['w']-1,x0+(x1-x0)*gx/(GRID-1)),min(row['h']-1,y0+(y1-y0)*gy/(GRID-1))],'score':score,'margin':margin,'reason':None}

def experiment(manifest,review,root):
    rows=prepare(manifest,review,root);modes=[]
    for mode in ('reference-roi','full-frame'):
        data=matrix(rows,mode);pred=[]
        for s in sorted({r['source'] for r in data}):
            model=fit([r for r in data if r['source']!=s])
            for r in (v for v in data if v['source']==s):
                o=infer(model,r);truth=r['point'];point=o['candidatePx']
                error=math.dist(point,truth) if point is not None and truth is not None else None
                pred.append({'frameId':r['frameId'],'sourceSha256':s,'proxyReferencePx':truth,'errorPx':error,'targetReferenceUsedForFit':False,**o})
        visible=[r for r in pred if r['proxyReferencePx'] is not None];hidden=[r for r in pred if r['proxyReferencePx'] is None]
        errors=[r['errorPx'] for r in visible if r['errorPx'] is not None]
        modes.append({'mode':mode,'predictions':pred,'metrics':{'visibleFrames':len(visible),'visibleCandidates':len(errors),'within10Px':sum(e<=10 for e in errors),'medianCandidateErrorPx':float(np.median(errors)) if errors else None,'hiddenOrUncertainFrames':len(hidden),'falseCandidatesOnHiddenOrUncertain':sum(r['candidatePx'] is not None for r in hidden)}})
    return {'schema':'dc-single-review-proxy-patch-v1','modes':modes,'scoreGate':SCORE_GATE,'peakMargin':PEAK_MARGIN,'hipCrease':None,'topOfKnee':None,'anatomicalDepthVerified':False,'officialJudgment':None,'releaseEligible':False,'weightsPersisted':False}

if __name__=='__main__':
    m,r,o=map(Path,sys.argv[1:]);out=experiment(json.loads(m.read_text()),json.loads(r.read_text()),m.parent)
    o.write_text(json.dumps(out,indent=2,allow_nan=False));print(json.dumps({x['mode']:x['metrics'] for x in out['modes']},indent=2))
