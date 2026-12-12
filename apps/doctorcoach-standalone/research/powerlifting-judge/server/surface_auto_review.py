"""Offline upload-only research pipeline for anatomical surface candidates.

A raw local video is the only per-clip input. Model setup is an operator
decision, not an end-user annotation. This program does not authorize public
release and has no remote inference route. Output must stay private.
"""
import argparse,json,os,subprocess
from pathlib import Path
from surface_dataset import sha
from surface_multi_window_vision import iter_windows
from surface_vision_bridge import rgb_digest,is_digest
from surface_local_vision import preflight,require_isolated_network,run_local_cli
from surface_depth_sequence import select,abstain

PLAN=Path(__file__).resolve().with_name('surface_auto_plan.mjs')
BOUND_FIELDS=('frameId','frameIndex','timestamp','sourceSha256','sourceFrameRgbSha256','sourceWidth','sourceHeight','roi')

def automatic_plan(video):
    # All timing scouts run in a single local decoder pass. No external model.
    raw=subprocess.check_output(['node',str(PLAN),str(video)],timeout=140)
    return json.loads(raw)

def frame_identity(frame):
    return {**{k:frame[k] for k in BOUND_FIELDS},
            'cropRgbSha256':rgb_digest(frame['image'])}

def review_windows(video,plan,infer=None,expected_model=None):
    """Process each exact source window once. An absent/incomplete model
    cannot yield a placement; mock inference is used only in unit tests.
    """
    video=Path(video).resolve()
    if (plan.get('sha256')!=sha(video) or plan.get('name')!=video.name or
        plan.get('releaseEligible') is not False or plan.get('anatomicalDepthVerified') is not False or
        plan.get('officialJudgment') is not None):
        raise ValueError('Unbound automatic plan')
    if infer is not None and (not isinstance(expected_model,str) or not expected_model):
        raise ValueError('A model identity is required')
    rows=[]
    for group in iter_windows(video,plan):
        frames=group['frames'];identities=[frame_identity(f) for f in frames]
        record={'candidateIndex':group['candidateIndex'],'barWindow':group['barWindow'],
                'inputFrames':identities,'modelOutput':None,
                'selection':abstain('surface-model-not-configured')}
        if infer is not None:
            try:
                result=infer(frames)
                if (result.get('modelReported')!=expected_model or not is_digest(result.get('requestSha256')) or
                    result.get('localInference') is not True or result.get('releaseEligible') is not False or
                    result.get('anatomicalDepthVerified') is not False or result.get('officialJudgment') is not None):
                    raise ValueError('Unexpected model provenance or release metadata')
                rr=result.get('frames')
                if not isinstance(rr,list) or len(rr)!=len(identities):raise ValueError('Incomplete model frames')
                for a,b in zip(identities,rr):
                    if any(a[k]!=b.get(k) for k in a):raise ValueError('Model output does not match input pixels')
                # The temporal model selector can still abstain. Even an
                # accepted candidate is not independently verified anatomy.
                selection=select(result)
                record.update(modelOutput=result,selection=selection)
            except (OSError,ValueError,TypeError,KeyError,RuntimeError,subprocess.SubprocessError):
                record['selection']=abstain('local-inference-failed-or-unbound')
        rows.append(record)
    if sha(video)!=plan['sha256']:raise ValueError('Source changed during automatic review')
    return {'schema':'dc-private-auto-surface-review-v1','sourceSha256':plan['sha256'],
            'sourceWidth':plan['width'],'sourceHeight':plan['height'],
            'decodedTimingSamples':plan.get('decodedSamples'),'scoutCounts':plan.get('scoutCounts'),
            'timingOnly':True,'modelConfigured':infer is not None,
            'status':'no-automatic-timing-window' if not rows else 'research-only',
            'windows':rows,'anatomicalDepthVerified':False,'officialJudgment':None,'releaseEligible':False}

def run(video,manifest=None,root=None):
    if (manifest is None)!=(root is None):raise ValueError('Supply manifest and package root together')
    video=Path(video).resolve()
    infer=None;expected=None
    if manifest is not None:
        # Explicitly configured, hash-verified operator-provided local model
        # only. OS isolation is required before private video is processed.
        require_isolated_network();preflight(manifest,root)
        expected=manifest['modelId']+'@'+manifest['weights']['sha256']+':'+manifest['projector']['sha256']
        infer=lambda frames:run_local_cli(frames,manifest,root)
    return review_windows(video,automatic_plan(video),infer,expected)

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('video');parser.add_argument('output')
    parser.add_argument('--local-package-manifest');parser.add_argument('--local-package-root')
    args=parser.parse_args()
    manifest=json.loads(Path(args.local_package_manifest).read_text()) if args.local_package_manifest else None
    result=run(args.video,manifest,args.local_package_root)
    with open(args.output,'x',opener=lambda p,flags:os.open(p,flags,0o600)) as f:
        json.dump(result,f,indent=2,allow_nan=False)
    print(json.dumps({'status':result['status'],'windows':len(result['windows']),
        'exactFrames':sum(len(r['inputFrames']) for r in result['windows']),
        'modelConfigured':result['modelConfigured'],'releaseEligible':False}))
if __name__=='__main__':main()
