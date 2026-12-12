"""Offline, fail-closed evaluation of source-bound vision candidates.
Engineering benchmark only; even perfect scores never authorize release.
"""
import json,sys,math,statistics
from pathlib import Path
from PIL import Image
from surface_dataset import sha
from surface_training_integrity import alias, check_assignments
from surface_landmark_model import consensus, LANDMARKS
from surface_vision_bridge import rgb_digest,is_digest

REQUIREMENTS={'sessions':3,'bothVisibleFrames':24,'obscuredFrames':8}
TOLERANCE=.01 # fraction of full-frame diagonal; predefined research criterion

def eligible_side(frame):
    valid=[r for r in frame.get('reviews',[]) if all(r.get(k)==frame.get(k) and frame.get(k) is not None for k in ('frameId','sourceSha256','imageSha256','frameIndex')) and r.get('independent') is True and r.get('athleteConfirmed') is True and r.get('sameSideConfirmed') is True and r.get('side') in ('left','right') and r.get('reviewerId')]
    if len({r['reviewerId'] for r in valid})!=len(valid):raise ValueError('Duplicate independent reviewer')
    if len(valid)<2 or len({r['side'] for r in valid})!=1:return None
    return valid[0]['side']

def key(f):
    if not is_digest(f.get('sourceSha256')) or type(f.get('frameIndex')) is not int or f['frameIndex']<0:raise ValueError('Malformed frame identity')
    return (f['sourceSha256'],f['frameIndex'])

def evaluate(doc,root,outputs):
    if doc.get('schema')!='dc-surface-review-v1':raise ValueError('Invalid review manifest')
    root=Path(root).resolve();frames=doc.get('frames',[])
    if len(frames)>20000:raise ValueError('Frame limit')
    check_assignments(frames, root, development_sources=doc.get('developmentSourceSha256s', []))
    index={};train_sessions=set();test_sessions=set();train_sources=set();test_sources=set();train_images=set();test_images=set()
    for f in frames:
        k=key(f)
        if k in index:raise ValueError('Duplicate source frame')
        index[k]=f
        split=f.get('split')
        if split in ('train','holdout'):
            if not f.get('sessionId') or not is_digest(f.get('imageSha256')):raise ValueError('Missing source grouping')
            ss,sv,si=(train_sessions,train_sources,train_images) if split=='train' else (test_sessions,test_sources,test_images)
            ss.add(f['sessionId']);sv.add(k[0]);si.add(f['imageSha256'])
    if train_sessions&test_sessions or train_sources&test_sources or train_images&test_images:raise ValueError('Train/holdout leakage')
    predictions={};models=set();extra=0
    for out in outputs:
        if out.get('schema')!='dc-private-vision-candidates-v2' or out.get('releaseEligible') is not False or out.get('anatomicalDepthVerified') is not False:raise ValueError('Invalid candidate result')
        model=out.get('modelReported')
        if not isinstance(model,str) or not model or not is_digest(out.get('requestSha256')):raise ValueError('Unbound provider model/request')
        models.add(model)
        for r in out['frames']:
            k=key(r)
            if k in predictions:raise ValueError('Duplicate result frame')
            predictions[k]=r
    if len(models)>1:raise ValueError('Mixed provider models')
    counts={'sessions':0,'bothVisibleFrames':0,'obscuredFrames':0,'reviewedFrames':0,'resultFrames':0,'missingFrames':0,'visibleLandmarks':0,'correctVisible':0,'missedVisible':0,'wrongSideVisible':0,'outOfTolerance':0,'occludedLandmarks':0,'falseOnOccluded':0}
    errors=[];sessions=set();eligible=set();seen_pixels=set()
    for k,f in index.items():
        if f.get('split')!='holdout':continue
        labels=consensus(f);side=eligible_side(f)
        if labels is None or side is None:continue
        eligible.add(k);sessions.add(alias(f['sessionId']));counts['reviewedFrames']+=1
        if all(v['visible'] for v in labels.values()):counts['bothVisibleFrames']+=1
        else:counts['obscuredFrames']+=1
        path=(root/f['image']).resolve()
        if not path.is_relative_to(root) or not path.is_file() or sha(path)!=f['imageSha256']:raise ValueError('Reviewed image digest mismatch')
        with Image.open(path) as im:
            if im.size!=(f['width'],f['height']):raise ValueError('Reviewed dimensions mismatch')
            digest=rgb_digest(im)
            if digest in seen_pixels:raise ValueError('Duplicate reviewed RGB frame')
            seen_pixels.add(digest)
            r=predictions.get(k)
            if r is None:
                counts['missingFrames']+=1
            else:
                if r.get('sourceFrameRgbSha256')!=digest or r.get('sourceWidth')!=im.width or r.get('sourceHeight')!=im.height or not isinstance(r.get('timestamp'),(int,float)) or not math.isfinite(r['timestamp']) or abs(r['timestamp']-f['timestamp'])>1e-6:raise ValueError('Candidate frame differs from reviewed source pixels')
                roi=r.get('roi')
                if not isinstance(roi,list) or len(roi)!=4 or not all(type(v) is int for v in roi):raise ValueError('Invalid result ROI')
                x0,y0,x1,y1=roi
                if not (0<=x0<x1<=im.width and 0<=y0<y1<=im.height) or rgb_digest(im.crop(roi))!=r.get('cropRgbSha256'):raise ValueError('Candidate crop differs')
                if r.get('athlete') not in ('identified','uncertain') or r.get('side') not in ('left','right','unknown'):raise ValueError('Invalid athlete or side')
                if set(r.get('candidates',{}))!=set(LANDMARKS):raise ValueError('Missing candidate fields')
                counts['resultFrames']+=1
            diagonal=math.hypot(im.width,im.height)
            for a,label in labels.items():
                p=None
                if r:
                    c=r['candidates'][a];status=c.get('status');p=c.get('pointPx')
                    if status=='model-candidate':
                        if r['athlete']!='identified' or r['side']=='unknown' or not isinstance(p,list) or len(p)!=2 or not all(type(v) in (int,float) and math.isfinite(v) for v in p) or not (x0<=p[0]<=x1-1 and y0<=p[1]<=y1-1):raise ValueError('Invalid point mapping')
                    elif status not in ('occluded','uncertain') or p is not None:raise ValueError('Invalid abstention')
                if label['visible']:
                    counts['visibleLandmarks']+=1
                    if p is None:counts['missedVisible']+=1
                    elif r['side']!=side:counts['wrongSideVisible']+=1
                    else:
                        e=math.dist(p,label['pointPx'])/diagonal;errors.append(e)
                        if e<=TOLERANCE:counts['correctVisible']+=1
                        else:counts['outOfTolerance']+=1
                else:
                    counts['occludedLandmarks']+=1
                    if p is not None:counts['falseOnOccluded']+=1
    counts['sessions']=len(sessions)
    shortfall={k:max(0,v-counts[k]) for k,v in REQUIREMENTS.items() if counts[k]<v}
    # Extra candidates outside reviewed holdout frames are not evidence.
    extra=len(set(predictions)-eligible)
    criteria=not shortfall and not counts['missingFrames'] and counts['correctVisible']==counts['visibleLandmarks'] and not counts['falseOnOccluded'] and len(models)==1
    return {'schema':'dc-private-vision-evaluation-v1','criteriaMet':bool(criteria),'engineeringToleranceDiagonalFraction':TOLERANCE,'counts':counts,'shortfall':shortfall,'unscoredResults':extra,'modelReported':next(iter(models),None),'medianNormalizedError':statistics.median(errors) if errors else None,'anatomicalDepthVerified':False,'officialJudgment':None,'releaseEligible':False}

if __name__=='__main__':
    manifest,root,output,*predictions=sys.argv[1:]
    report=evaluate(json.loads(Path(manifest).read_text()),root,[json.loads(Path(p).read_text()) for p in predictions])
    with Path(output).open('x') as f:json.dump(report,f,indent=2)
