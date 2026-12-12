"""Independent multi-rep timing comparison, research only. No anatomy claims."""
import json,math,sys
from pathlib import Path
from surface_dataset import frame_times,sha
from surface_depth_sequence import MAX_PLATEAU_SECONDS,TIMING_TOLERANCE_SECONDS

def compare_side_timing(windows,reviews,source,session,times):
    base={'releaseEligible':False,'anatomicalDepthVerified':False,'officialJudgment':None}
    def blocked(reason):return {**base,'status':'blocked','reason':reason}
    if not times or any(type(t) not in (int,float) or not math.isfinite(t) for t in times) or any(b<=a for a,b in zip(times,times[1:])):raise ValueError('Invalid exact source timestamps')
    ids=set();submitted=[]
    for r in reviews:
        if r.get('sourceSha256')!=source or r.get('sessionId')!=session or r.get('independent') is not True or r.get('fullClipReviewed') is not True or r.get('allRepsRecorded') is not True or not r.get('reviewerId'):continue
        reviewer=r['reviewerId']
        if not isinstance(reviewer,str):raise ValueError('Invalid reviewer')
        if reviewer in ids:raise ValueError('Duplicate independent reviewer')
        ids.add(reviewer);rs=r.get('repetitions')
        if not isinstance(rs,list) or not 1<=len(rs)<=24:return blocked('uncertain- or-empty-repetition-count')
        out=[];previous=-1
        for i,rep in enumerate(rs,1):
            if rep.get('repIndex')!=i:raise ValueError('Invalid rep order')
            interval=rep.get('bottomWindowFrames')
            if rep.get('athleteConfirmed') is not True or interval is None:return blocked('uncertain-repetition-timing')
            if not isinstance(interval,list) or len(interval)!=2 or not all(type(x) is int for x in interval) or not previous<interval[0]<=interval[1]<len(times):raise ValueError('Invalid or overlapping review interval')
            if times[interval[1]]-times[interval[0]]>MAX_PLATEAU_SECONDS:return blocked('ambiguous-repetition-timing')
            out.append(interval);previous=interval[1]
        submitted.append(out)
    if len(submitted)<2:return blocked('missing-two-independent-reviews')
    if len({len(x) for x in submitted})!=1:return blocked('reviewers-disagree-on-repetition-count')
    consensus=[]
    for rep in zip(*submitted):
        lo,hi=max(x[0] for x in rep),min(x[1] for x in rep)
        if lo>hi:return blocked('reviewers-disagree-on-repetition-timing')
        consensus.append([lo,hi])
    count=len(windows)
    points=[x.get('bottomAt') for x in windows]
    if any(type(t) not in (int,float) or not math.isfinite(t) or not times[0]<=t<=times[-1] for t in points) or any(b<=a for a,b in zip(points,points[1:])):raise ValueError('Invalid automatic candidate order')
    if count!=len(consensus):return {**base,'status':'unverified','reason':'candidate-count-mismatch','referenceCount':len(consensus),'candidateCount':count}
    rows=[]
    for i,((lo,hi),t) in enumerate(zip(consensus,points),1):
        error=max(times[lo]-t,t-times[hi],0)
        rows.append({'repIndex':i,'referenceFrames':[lo,hi],'referenceTimes':[times[lo],times[hi]],'candidateTime':t,'timingErrorSeconds':error,'withinTolerance':error<=TIMING_TOLERANCE_SECONDS})
    return {**base,'status':'scored-research-only','referenceCount':len(consensus),'candidateCount':count,'matched':len(rows),'withinTolerance':sum(x['withinTolerance'] for x in rows),'repetitions':rows}

if __name__=='__main__':
    video,plan,review_file,session=sys.argv[1:];p=Path(video);source=sha(p)
    rows=[r for r in json.loads(Path(plan).read_text()) if r.get('name')==p.name and r.get('sha256')==source]
    if len(rows)!=1:raise ValueError('Expected exact source-bound side plan')
    review=json.loads(Path(review_file).read_text())
    if review.get('schema')!='dc-private-multi-clip-review-v1':raise ValueError('Invalid multi-clip review schema')
    print(json.dumps(compare_side_timing(rows[0]['windows'],review['reviews'],source,session,frame_times(p)),indent=2,allow_nan=False))
