"""Isolation of a SINGLE provisional visible-sleeve contour proxy.
This is not the hip crease or superior knee. No weights, no anatomical labels,
no deployment. Leave-one-video-out within one session is not independent validation.
"""
import math,json,sys
from pathlib import Path
import numpy as np
from PIL import Image
from surface_dataset import sha
from surface_landmark_model import features,roi_crop,target,GRID,validpoint
from surface_transfer import read_image

THRESHOLD=.25

def prepare(manifest,review,root):
    if review.get('schema')!='dc-proxy-review-single-v1':raise ValueError('Invalid proxy schema')
    frames={f['frameId']:f for f in manifest['frames']};seen=set();rows=[]
    for r in review['rows']:
        f=frames.get(r['frameId'])
        if f is None or r['frameId'] in seen or not all(r.get(k)==f.get(k) for k in ('caseId','sourceSha256','imageSha256','frameIndex','width','height')):raise ValueError('Frame binding mismatch')
        seen.add(r['frameId'])
        if r.get('independent') is not False or r.get('annotationKind')!='visible-near-side-knee-sleeve-contour-proxy-not-anatomy':raise ValueError('Not an isolated proxy label')
        if any(r.get(k,{}).get('pointPx') is not None for k in ('hipCrease','topOfKnee')):raise ValueError('Anatomical point not permitted in proxy experiment')
        k=r['kneeSleeveContour'];p=k.get('pointPx')
        if k['visibility']=='visible-proxy':
            if not validpoint(p,f['width'],f['height']):raise ValueError('Invalid visible proxy')
        elif k['visibility']=='occluded-or-uncertain':
            if p is not None:raise ValueError('Hidden proxy cannot have a point')
        else:raise ValueError('Unrecognized proxy visibility')
        rows.append((f,r,read_image(root,f)))
    if len(rows)>1000:raise ValueError('Proxy experiment limit')
    return rows

def matrices(rows,mode):
    result=[]
    for f,r,img in rows:
        roi=r['referenceRoi'] if mode=='reference-roi' else {'x':0,'y':0,'width':1,'height':1}
        crop,box=roi_crop(img,roi)
        x=features(crop);x=np.column_stack([x,np.ones(len(x))])
        point=r['kneeSleeveContour']['pointPx']
        y=target(point,box)
        result.append({'source':f['sourceSha256'],'frameId':f['frameId'],'x':x,'y':y,'box':box,'point':point,'width':img.width,'height':img.height})
    return result

def fit(rows):
    if not rows or not any(r['point'] is not None for r in rows):return None
    shape=rows[0]['x'].shape[1];normal=np.zeros((shape,shape));rhs=np.zeros(shape)
    for r in rows:
        x,y=r['x'],r['y'];w=1+20*y
        normal+=x.T@(x*w[:,None]);rhs+=x.T@(w*y)
    return np.linalg.solve(normal+.05*np.eye(shape),rhs)

def prediction(coef,row):
    if coef is None:return None,None
    h=row['x']@coef;i=int(np.argmax(h));y,x=divmod(i,GRID);score=float(h[i])
    if score<THRESHOLD:return None,score
    a,b,c,d=row['box']
    return [min(row['width']-1,a+x/(GRID-1)*(c-a)),min(row['height']-1,b+y/(GRID-1)*(d-b))],score

def run_mode(rows,mode):
    data=matrices(rows,mode);sources=sorted({r['source'] for r in data});preds=[]
    for source in sources:
        train=[r for r in data if r['source']!=source];test=[r for r in data if r['source']==source]
        model=fit(train)
        for r in test:
            p,score=prediction(model,r);truth=r['point']
            error=math.dist(p,truth) if p is not None and truth is not None else None
            preds.append({'sourceSha256':source,'frameId':r['frameId'],'targetReferenceUsedForFit':False,'status':'proxy-candidate' if p is not None else 'abstained','candidatePx':p,'score':score,'proxyReferencePx':truth,'errorPx':error,'within10Px':error is not None and error<=10})
    visible=[r for r in preds if r['proxyReferencePx'] is not None];hidden=[r for r in preds if r['proxyReferencePx'] is None]
    e=[r['errorPx'] for r in visible if r['errorPx'] is not None]
    return {'mode':mode,'predictions':preds,'metrics':{'visibleFrames':len(visible),'visibleCandidates':len(e),'within10Px':sum(r['within10Px'] for r in visible),'medianCandidateErrorPx':float(np.median(e)) if e else None,'maxCandidateErrorPx':max(e) if e else None,'hiddenOrUncertainFrames':len(hidden),'falseCandidatesOnHiddenOrUncertain':sum(r['candidatePx'] is not None for r in hidden)},'interpretation':'single-review proxy, same competition; not anatomy or external test'}

def experiment(manifest,review,root):
    rows=prepare(manifest,review,root)
    if len({f['sourceSha256'] for f,_,_ in rows})<2:raise ValueError('Need separate clips')
    return {'schema':'dc-isolated-sleeve-proxy-experiment-v1','threshold':THRESHOLD,'independentAnatomyLabels':0,'sourceSessions':len({f['sessionId'] for f,_,_ in rows}),'reviewedFrames':len(rows),'modes':[run_mode(rows,'reference-roi'),run_mode(rows,'full-frame')],'hipCrease':None,'topOfKnee':None,'anatomicalDepthVerified':False,'weightsPersisted':False,'releaseEligible':False,'officialJudgment':None}

if __name__=='__main__':
    manifest,review,out=map(Path,sys.argv[1:]);r=experiment(json.loads(manifest.read_text()),json.loads(review.read_text()),manifest.parent)
    out.write_text(json.dumps(r,indent=2,allow_nan=False))
    print(json.dumps({m['mode']:m['metrics'] for m in r['modes']},indent=2))
