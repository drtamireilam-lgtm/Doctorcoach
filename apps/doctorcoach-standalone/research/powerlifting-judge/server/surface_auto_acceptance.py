"""Private, offline verification of the upload-only multi-rep surface pipeline.

Recreate the timing plan and exact input pixels from the original recording.
Use independent full-clip reviews only for scoring, never for selecting a
model frame. The audit cannot authorize release or certify actual anatomy.
"""
import argparse,json,math,os
from pathlib import Path
from surface_dataset import sha,frame_times
from surface_auto_review import automatic_plan,frame_identity
from surface_multi_window_vision import iter_windows
from surface_vision_bridge import is_digest
from surface_depth_sequence import select,abstain,review_consensus,TIMING_TOLERANCE_SECONDS
from surface_side_review import compare_side_timing

FLAGS={'anatomicalDepthVerified':False,'officialJudgment':None,'releaseEligible':False}

def check_flags(doc):
    if not isinstance(doc,dict) or any(k not in doc or doc[k] is not v for k,v in FLAGS.items()):
        raise ValueError('Unverified-only contract violated')

def finite(x):
    return type(x) in (int,float) and math.isfinite(x)

def check_candidate(model,identities):
    check_flags(model)
    if (model.get('schema')!='dc-private-vision-candidates-v2' or
        model.get('localInference') is not True or
        not isinstance(model.get('modelReported'),str) or not model['modelReported'] or
        not is_digest(model.get('requestSha256')) or
        'hipCrease' not in model or 'topOfKnee' not in model or
        model['hipCrease'] is not None or model['topOfKnee'] is not None):
        raise ValueError('Invalid local candidate provenance')
    rows=model.get('frames')
    if not isinstance(rows,list) or len(rows)!=len(identities):raise ValueError('Incomplete result frames')
    # Check every result, even when select() would abstain on the first row.
    for expected,r in zip(identities,rows):
        if not isinstance(r,dict) or any(r.get(k)!=v for k,v in expected.items()):raise ValueError('Result frame does not match exact original pixels')
        if r.get('athlete') not in ('identified','uncertain') or r.get('side') not in ('left','right','unknown'):
            raise ValueError('Invalid athlete/side')
        x0,y0,x1,y1=r['roi'];candidates=r.get('candidates')
        if not isinstance(candidates,dict) or set(candidates)!= {'hipCrease','topOfKnee'}:raise ValueError('Incomplete candidate pair')
        for c in candidates.values():
            if not isinstance(c,dict) or set(c)!= {'status','pointPx'}:raise ValueError('Malformed candidate')
            p=c['pointPx']
            if c['status']=='model-candidate':
                if (r['athlete']!='identified' or r['side']=='unknown' or not isinstance(p,list) or len(p)!=2 or
                    not all(finite(v) for v in p) or not (x0<=p[0]<=x1-1 and y0<=p[1]<=y1-1)):
                    raise ValueError('Invalid candidate placement')
            elif c['status'] not in ('uncertain','occluded') or p is not None:
                raise ValueError('Hidden or uncertain geometry')
    return select(model)

def verify_output(video,report,plan):
    check_flags(report);check_flags(plan)
    source=sha(video)
    if (report.get('schema')!='dc-private-auto-surface-review-v1' or
        report.get('sourceSha256')!=source or plan.get('sha256')!=source or
        report.get('sourceWidth')!=plan.get('width') or report.get('sourceHeight')!=plan.get('height') or
        report.get('decodedTimingSamples')!=plan.get('decodedSamples') or report.get('scoutCounts')!=plan.get('scoutCounts') or
        report.get('timingOnly') is not True or type(report.get('modelConfigured')) is not bool):
        raise ValueError('Automatic result differs from recomputed source plan')
    windows=report.get('windows');expected=plan.get('windows')
    if not isinstance(windows,list) or not isinstance(expected,list) or len(windows)!=len(expected):
        raise ValueError('Automatic window count differs')
    if report.get('status')!=('research-only' if windows else 'no-automatic-timing-window'):
        raise ValueError('Unexpected automatic result status')
    count=0;models=set();selections=[];point_outputs=0
    for group,w in zip(iter_windows(video,plan),windows,strict=True):
        ids=[frame_identity(f) for f in group['frames']]
        if (w.get('candidateIndex')!=group['candidateIndex'] or w.get('barWindow')!=group['barWindow'] or
            w.get('inputFrames')!=ids):
            raise ValueError('Automatic sampling differs from recomputed source')
        count+=len(ids);model=w.get('modelOutput')
        if model is None:
            selection=abstain('local-inference-failed-or-unbound' if report['modelConfigured'] else 'surface-model-not-configured')
        else:
            if not report['modelConfigured']:raise ValueError('Unexpected model output without configured model')
            selection=check_candidate(model,ids);models.add(model['modelReported']);point_outputs+=1
        if selection!=w.get('selection'):raise ValueError('Stored selection differs from recomputed candidate')
        selections.append(selection)
    if len(models)>1:raise ValueError('Mixed model identities')
    if sha(video)!=source:raise ValueError('Source changed during verification')
    return {'boundWindows':len(selections),'boundExactInputFrames':count,'modelOutputWindows':point_outputs,
            'modelReported':next(iter(models),None),'selections':selections}

def eligible_reviewer(r,source,session):
    return (r.get('sourceSha256')==source and r.get('sessionId')==session and r.get('independent') is True and
            r.get('fullClipReviewed') is True and r.get('allRepsRecorded') is True and bool(r.get('reviewerId')))

def score_repetitions(plan,verified,review_doc,source,session,times):
    if not isinstance(review_doc,dict) or review_doc.get('schema')!='dc-private-multi-clip-review-v1' or not isinstance(review_doc.get('reviews'),list):
        raise ValueError('Invalid independent multi-rep review export')
    reviews=review_doc['reviews']
    timing=compare_side_timing(plan['windows'],reviews,source,session,times)
    rows=[]
    if timing['status']=='scored-research-only':
        submitted=[r for r in reviews if eligible_reviewer(r,source,session)]
        for i,(bar,selection) in enumerate(zip(timing['repetitions'],verified['selections'],strict=True)):
            ref_reviews=[{**{k:r[k] for k in ('sourceSha256','sessionId','reviewerId','independent','fullClipReviewed')},
                          **{k:r['repetitions'][i].get(k) for k in ('athleteConfirmed','sameSideConfirmed','cameraSuitable','side','bottomWindowFrames','projectedDepthBand')}}
                         for r in submitted]
            ref=review_consensus(ref_reviews,source,session,times)
            row={'repIndex':i+1,'barTimingWithinTolerance':bar['withinTolerance'],
                 'barTimingErrorSeconds':bar['timingErrorSeconds'],'referenceAvailable':ref is not None,
                 'candidateAvailable':selection['sampledFrame'] is not None,
                 'selectedTimeErrorSeconds':None,'selectedTimeWithinTolerance':None,
                 'sameSide':None,'projectedBandAgreement':None,'status':'unverified'}
            if ref is None:row['reason']='independent-anatomical-review-missing-or-disagreeing'
            elif not row['candidateAvailable']:row['reason']=selection['reason']
            else:
                t=selection['sampledFrame']['timestamp'];error=max(ref['firstTime']-t,t-ref['lastTime'],0)
                row.update(status='scored-projection-only',reason=None,selectedTimeErrorSeconds=error,
                           selectedTimeWithinTolerance=error<=TIMING_TOLERANCE_SECONDS,
                           sameSide=selection['sampledFrame']['side']==ref['side'],
                           projectedBandAgreement=selection['projection']['band']==ref['projectedDepthBand'])
            rows.append(row)
    return {'timing':timing,'repetitions':rows,'repetitionsScored':sum(r['status']=='scored-projection-only' for r in rows),
            'projectionAgreementRepetitions':sum(r['status']=='scored-projection-only' and r['selectedTimeWithinTolerance'] and r['sameSide'] and r['projectedBandAgreement'] for r in rows),
            **FLAGS}

def audit(video,report,review_doc,session):
    video=Path(video).resolve()
    if not isinstance(session,str) or not session.strip():raise ValueError('Missing independent session identity')
    plan=automatic_plan(video)
    verified=verify_output(video,report,plan)
    scores=score_repetitions(plan,verified,review_doc,plan['sha256'],session,frame_times(video))
    if sha(video)!=plan['sha256']:raise ValueError('Source changed during audit')
    return {'schema':'dc-private-auto-surface-acceptance-v1','sourceSha256':plan['sha256'],'sessionId':session,
            **{k:v for k,v in verified.items() if k!='selections'},**scores,
            'frameLandmarkValidationRequired':True,'independentHoldoutEndToEndRequired':True,**FLAGS}

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('video');p.add_argument('result');p.add_argument('review');p.add_argument('session');p.add_argument('output');a=p.parse_args()
    doc=audit(a.video,json.loads(Path(a.result).read_text()),json.loads(Path(a.review).read_text()),a.session)
    with open(a.output,'x',opener=lambda p,flags:os.open(p,flags,0o600)) as f:json.dump(doc,f,indent=2,allow_nan=False)
    print(json.dumps({'boundWindows':doc['boundWindows'],'boundExactInputFrames':doc['boundExactInputFrames'],'repetitionsScored':doc['repetitionsScored'],'timingStatus':doc['timing']['status'],'releaseEligible':False}))
if __name__=='__main__':main()
