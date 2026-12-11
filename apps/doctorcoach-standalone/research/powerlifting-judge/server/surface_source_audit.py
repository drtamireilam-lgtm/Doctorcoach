"""Private source-level duplicate screening before independent split review.

Aligned low-resolution samples detect likely same-recording full-length copies
(e.g. re-encoding). This is not a general near-duplicate or session classifier:
trimmed, shifted, cropped or mirrored copies may be missed. Human provenance
remains mandatory even when this screen passes. Never send output to CI.
"""
import argparse,itertools,json,os,subprocess
from pathlib import Path
import numpy as np
from surface_dataset import sha

WIDTH,HEIGHT,RATE,MAX_SAMPLES=64,114,2,480

def samples(path):
    raw=subprocess.check_output([
        'ffmpeg','-nostdin','-v','error','-protocol_whitelist','file,pipe',
        '-i',str(path),'-map','0:v:0','-an',
        '-vf',f'fps={RATE},scale={WIDTH}:{HEIGHT}',
        '-frames:v',str(MAX_SAMPLES+1),'-pix_fmt','rgb24','-f','rawvideo','-'
    ],timeout=60)
    stride=WIDTH*HEIGHT*3
    if len(raw)%stride or not 2<=len(raw)//stride<=MAX_SAMPLES:
        raise ValueError('Invalid or unsupported source sample count')
    return np.frombuffer(raw,dtype=np.uint8).reshape(-1,HEIGHT,WIDTH,3)

def audit_sources(doc,root):
    if doc.get('schema')!='dc-private-source-audit-v1' or not isinstance(doc.get('sources'),list) or not 1<=len(doc['sources'])<=24:
        raise ValueError('Invalid source audit manifest')
    root=Path(root).resolve();rows=[];seen_names=set()
    for item in doc['sources']:
        name=item.get('video');session=item.get('sessionId');split=item.get('split')
        if not isinstance(name,str) or Path(name).name!=name or name in seen_names or not isinstance(session,str) or not session.strip() or split not in ('train','holdout','unassigned'):
            raise ValueError('Invalid source grouping')
        seen_names.add(name);p=(root/name).resolve()
        if p.parent!=root or not p.is_file() or sha(p)!=item.get('sourceSha256'):
            raise ValueError('Source digest mismatch')
        pixels=samples(p)
        if sha(p)!=item['sourceSha256']:raise ValueError('Source changed during audit')
        rows.append((dict(item,samples=len(pixels)),pixels))
    pairs=[];splits=[];sessions=[]
    for (a,x),(b,y) in itertools.combinations(rows,2):
        exact=a['sourceSha256']==b['sourceSha256']
        if x.shape!=y.shape:continue   # no claim about trimmed or time-shifted copies
        # Compare each aligned frame, not just a similar static background.
        mae=np.abs(x.astype(np.int16)-y.astype(np.int16)).mean(axis=(1,2,3))
        if not exact and (mae.mean()>1.5 or mae.max()>3.0):continue
        result={'sourceA':a['video'],'sourceB':b['video'],'sourceSha256A':a['sourceSha256'],'sourceSha256B':b['sourceSha256'],
                'alignedSamples':len(mae),'meanAbsoluteRGBDifference':float(mae.mean()),'maxFrameMeanAbsoluteRGBDifference':float(mae.max()),'identicalSourceBytes':exact}
        pairs.append(result)
        if {a['split'],b['split']}=={'train','holdout'}:splits.append(result)
        if a['sessionId']!=b['sessionId']:sessions.append(result)
    return {'schema':'dc-private-source-audit-result-v1','sources':[r for r,_ in rows],
            'declaredSessions':len({r['sessionId'] for r,_ in rows}),'suspectedRepeatedRecordings':pairs,
            'splitConflicts':splits,'sessionConflicts':sessions,'screenPassed':not splits and not sessions,
            'independentSessionsVerified':False,'anatomicalDepthVerified':False,'releaseEligible':False,
            'limitations':'Aligned full-length copy screen only; negative results do not establish independent source sessions. Review original-source provenance and any trimmed or transformed duplicates separately.'}

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('manifest');parser.add_argument('media_root');parser.add_argument('output')
    args=parser.parse_args()
    result=audit_sources(json.loads(Path(args.manifest).read_text()),args.media_root)
    with open(args.output,'x',opener=lambda p,flags:os.open(p,flags,0o600)) as f:json.dump(result,f,indent=2)
    print(json.dumps({'sources':len(result['sources']),'suspectedRepeatedRecordings':len(result['suspectedRepeatedRecordings']),'screenPassed':result['screenPassed'],'independentSessionsVerified':False,'releaseEligible':False}))
