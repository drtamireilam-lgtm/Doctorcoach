"""Research-only temporal candidate selection and independently reviewed timing check.
Coordinates are projected image geometry, never an official squat judgment.
No network, no label inference, no release authorization.
"""
import json,math,sys
from pathlib import Path
from surface_dataset import sha,frame_times
from surface_vision_bridge import build_frames,rgb_digest,is_digest
from surface_vision_evaluate import TOLERANCE
from surface_landmark_model import LANDMARKS

# A pair of point errors can alter the vertical difference by up to twice
# the per-point research tolerance. Never turn a borderline into a verdict.
BAND=2*TOLERANCE
MAX_GAP=.15
MIN_FRAMES=7
MIN_SWING=.015
MAX_PLATEAU_SECONDS=.21
TIMING_TOLERANCE_SECONDS=.10

def abstain(reason):
    return {'status':'unverified','reason':reason,'sampledFrame':None,'projection':None,'anatomicalDepthVerified':False,'officialJudgment':None,'releaseEligible':False}

def finite(v):
    return type(v) in (int,float) and math.isfinite(v)

def projected_band(margin):
    if not finite(margin):raise ValueError('Invalid projected margin')
    if margin>BAND:return 'below-image-line'
    if margin< -BAND:return 'above-image-line'
    return 'borderline'

def select(output):
    if output.get('schema')!='dc-private-vision-candidates-v2' or output.get('releaseEligible') is not False or output.get('anatomicalDepthVerified') is not False:raise ValueError('Invalid candidate output')
    rows=output.get('frames')
    if not isinstance(rows,list) or not MIN_FRAMES<=len(rows)<=9:return abstain('incomplete-sampling')
    # Unknown person, side, visibility or frame provenance terminates the
    # sequence instead of selecting the deepest among only convenient frames.
    sources=set();sides=set();dims=set();indices=set();ts=[];m=[]
    for r in rows:
        if not all(is_digest(r.get(k)) for k in ('sourceSha256','sourceFrameRgbSha256','cropRgbSha256')):raise ValueError('Missing source provenance')
        i=r.get('frameIndex');t=r.get('timestamp')
        if type(i) is not int or i<0 or i in indices or not finite(t):raise ValueError('Invalid frame identity')
        indices.add(i);sources.add(r['sourceSha256']);ts.append(t)
        w,h=r.get('sourceWidth'),r.get('sourceHeight')
        if type(w) is not int or type(h) is not int or min(w,h)<32:raise ValueError('Invalid dimensions')
        dims.add((w,h));roi=r.get('roi')
        if not isinstance(roi,list) or len(roi)!=4 or not all(type(v) is int for v in roi):raise ValueError('Invalid crop')
        x0,y0,x1,y1=roi
        if not 0<=x0<x1<=w or not 0<=y0<y1<=h:raise ValueError('Invalid crop range')
        if r.get('athlete')!='identified' or r.get('side') not in ('left','right'):return abstain('unbound-athlete-or-side')
        sides.add(r['side']);cs=r.get('candidates',{})
        if set(cs)!=set(LANDMARKS):raise ValueError('Missing landmark')
        marks=[]
        for landmark in LANDMARKS:
            c=cs[landmark];p=c.get('pointPx')
            if c.get('status') in ('occluded','uncertain') and p is None:return abstain('hidden-or-uncertain-landmark')
            if c.get('status')!='model-candidate' or not isinstance(p,list) or len(p)!=2 or not all(finite(v) for v in p) or not (x0<=p[0]<=x1-1 and y0<=p[1]<=y1-1):raise ValueError('Invalid candidate point')
            marks.append(p)
        m.append((marks[0][1]-marks[1][1])/math.hypot(w,h))
    if len(sources)!=1 or len(dims)!=1:raise ValueError('Mixed source dimensions')
    if len(sides)!=1:return abstain('anatomical-side-changed')
    if any(b['frameIndex']<=a['frameIndex'] for a,b in zip(rows,rows[1:])) or any(not 0<b-a<=MAX_GAP for a,b in zip(ts,ts[1:])):return abstain('discontinuous-sampling')
    peak=max(range(len(m)),key=m.__getitem__)
    # Require a sampled maximum with at least two observations on both sides.
    if peak<2 or peak>len(m)-3:return abstain('peak-at-window-edge')
    if m[peak]-min(m[:peak])<MIN_SWING or m[peak]-min(m[peak+1:])<MIN_SWING:return abstain('no-clear-reversal')
    # Near-equal maxima may be a plateau, not one exact deepest frame.
    near=[i for i,x in enumerate(m) if m[peak]-x<=.003]
    if near!=list(range(near[0],near[-1]+1)) or ts[near[-1]]-ts[near[0]]>MAX_PLATEAU_SECONDS or near[0]<1 or near[-1]>=len(m)-1:return abstain('ambiguous-peak')
    r=rows[peak]
    return {'status':'sampled-projection-candidate','reason':None,'sourceSha256':r['sourceSha256'],'sampledFrame':{'frameIndex':r['frameIndex'],'timestamp':r['timestamp'],'sourceFrameRgbSha256':r['sourceFrameRgbSha256'],'side':r['side']},'candidateWindow':{'firstFrame':rows[near[0]]['frameIndex'],'lastFrame':rows[near[-1]]['frameIndex'],'firstTime':ts[near[0]],'lastTime':ts[near[-1]]},'projection':{'normalizedVerticalDifference':m[peak],'band':projected_band(m[peak]),'cameraSuitabilityVerified':False},'anatomicalDepthVerified':False,'officialJudgment':None,'releaseEligible':False}

def review_consensus(reviews,source,session,times):
    valid=[];ids=set()
    for r in reviews:
        if r.get('sourceSha256')!=source or r.get('sessionId')!=session or r.get('independent') is not True or r.get('athleteConfirmed') is not True or not r.get('reviewerId'):continue
        if r['reviewerId'] in ids:raise ValueError('Duplicate independent clip reviewer')
        ids.add(r['reviewerId'])
        if r.get('sameSideConfirmed') is not True or r.get('side') not in ('left','right') or r.get('cameraSuitable') is not True or r.get('fullClipReviewed') is not True:return None
        interval=r.get('bottomWindowFrames')
        if not isinstance(interval,list) or len(interval)!=2 or not all(type(v) is int for v in interval) or not 0<=interval[0]<=interval[1]<len(times):raise ValueError('Invalid review interval')
        if times[interval[1]]-times[interval[0]]>MAX_PLATEAU_SECONDS:return None
        if r.get('projectedDepthBand') not in ('below-image-line','above-image-line','borderline'):return None
        valid.append(r)
    if len(valid)<2 or len({r['side'] for r in valid})!=1 or len({r['projectedDepthBand'] for r in valid})!=1:return None
    start=max(r['bottomWindowFrames'][0] for r in valid);end=min(r['bottomWindowFrames'][1] for r in valid)
    if start>end:return None
    return {'firstFrame':start,'lastFrame':end,'firstTime':times[start],'lastTime':times[end],'side':valid[0]['side'],'projectedDepthBand':valid[0]['projectedDepthBand']}

def evaluate_clip(video,row,output,reviews,session):
    """Re-decode exact automatically selected source frames, then score an
    independently reviewed full-clip interval. Cannot certify anatomy/release."""
    video=Path(video).resolve();source=sha(video)
    if source!=row.get('sha256') or Path(row.get('name','')).name!=video.name:raise ValueError('Source mismatch')
    times=frame_times(video)
    ref=review_consensus(reviews,source,session,times)
    if ref is None:return {'status':'blocked','reason':'missing-or-disagreeing-independent-clip-reviews','releaseEligible':False,'anatomicalDepthVerified':False}
    exact=build_frames(video,row)
    if not exact:return {'status':'unverified','reason':'no-automatic-sampling-window','releaseEligible':False,'anatomicalDepthVerified':False}
    if not isinstance(output.get('modelReported'),str) or not output['modelReported'] or not is_digest(output.get('requestSha256')):raise ValueError('Missing model/request provenance')
    actual=output.get('frames',[])
    if len(exact)!=len(actual):raise ValueError('Incomplete automatic sampling window')
    for a,b in zip(exact,actual):
        for k in ('frameId','frameIndex','timestamp','sourceSha256','sourceFrameRgbSha256','sourceWidth','sourceHeight','roi'):
            if a[k]!=b.get(k):raise ValueError('Frame identity differs from automatic source sampling')
        if rgb_digest(a['image'])!=b.get('cropRgbSha256'):raise ValueError('Crop digest mismatch')
    c=select(output)
    if not c['sampledFrame']:return {'status':'unverified','reason':c['reason'],'candidate':c,'releaseEligible':False,'anatomicalDepthVerified':False}
    t=c['sampledFrame']['timestamp'];err=max(ref['firstTime']-t,t-ref['lastTime'],0)
    side_ok=c['sampledFrame']['side']==ref['side']
    depth_ok=c['projection']['band']==ref['projectedDepthBand']
    return {'status':'scored-research-only','sampledTimeErrorSeconds':err,'timingWithinTolerance':err<=TIMING_TOLERANCE_SECONDS,'sameSide':side_ok,'projectedBandAgreement':depth_ok,'reference':ref,'candidate':c,'officialJudgment':None,'anatomicalDepthVerified':False,'releaseEligible':False}

if __name__=='__main__':
    video,plan,output,reviews,session=sys.argv[1:]
    matches=[r for r in json.loads(Path(plan).read_text()) if r['name']==Path(video).name]
    if len(matches)!=1:raise ValueError('Expected one source plan')
    ref=json.loads(Path(reviews).read_text())
    if ref.get('schema')!='dc-private-clip-review-v1':raise ValueError('Invalid clip review')
    result=evaluate_clip(video,matches[0],json.loads(Path(output).read_text()),ref['reviews'],session)
    print(json.dumps(result,indent=2,allow_nan=False))
