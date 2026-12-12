"""Source-bound full-frame sampling from provisional multi-rep bar windows.

No manual points, anatomy or inferred timing. Each group can be sent to an
explicitly approved local vision research adapter; all output remains a
candidate. The CLI is a dry-run that writes metadata, never image pixels.
"""
import argparse,json,math,os,subprocess
from pathlib import Path
from surface_dataset import sha,frame_times
from surface_transfer_video import read_frames
from surface_vision_bridge import rgb_digest,validate_input_frames

OFFSETS=tuple(i/10 for i in range(-4,5))
SOURCES={'side-plate-reversal-candidate','far-yellow-plate-reversal-candidate','paired-plate-reversal'}
def finite(v):return type(v) in (int,float) and math.isfinite(v)
def is_candidate(row):
    return row.get('releaseEligible') is False and row.get('anatomicalDepthVerified') is False and row.get('officialJudgment') is None

def iter_windows(video,row):
    video=Path(video).resolve();source=sha(video)
    if video.name!=row.get('name') or source!=row.get('sha256') or not is_candidate(row):
        raise ValueError('Invalid source-bound candidate plan')
    w,h=row.get('width'),row.get('height');windows=row.get('windows')
    if type(w) is not int or type(h) is not int or min(w,h)<32 or w*h>2_000_000 or not isinstance(windows,list) or len(windows)>24:
        raise ValueError('Invalid source dimensions or window count')
    if not windows:return
    raw=subprocess.check_output(['ffprobe','-v','error','-protocol_whitelist','file,pipe','-select_streams','v:0','-show_entries','stream=width,height:stream_side_data=rotation','-of','json',str(video)],timeout=15)
    stream=json.loads(raw)['streams'][0];dw,dh=stream['width'],stream['height']
    if abs(stream.get('side_data_list',[{}])[0].get('rotation',0))%180==90:dw,dh=dh,dw
    if (w,h)!=(dw,dh):raise ValueError('Source dimensions mismatch')
    times=frame_times(video);chosen=[];previous=-1
    for index,a in enumerate(windows,1):
        if not isinstance(a,dict) or not is_candidate(a) or a.get('source') not in SOURCES:raise ValueError('Invalid candidate window')
        t,start,end=a.get('bottomAt'),a.get('observedStart'),a.get('observedEnd')
        if not all(finite(v) for v in (t,start,end)) or not times[0]-.05<=start<=t-.4+1e-6 or not t+.4-1e-6<=end<=times[-1]+.05:
            raise ValueError('Incomplete observed candidate window')
        targets=[t+o for o in OFFSETS]
        indices=[min(range(len(times)),key=lambda j:abs(times[j]-target)) for target in targets]
        if (indices[0]<=previous or len(set(indices))!=len(OFFSETS) or
            any(abs(times[j]-target)>.05 for j,target in zip(indices,targets))):
            raise ValueError('Overlapping or insufficient exact samples')
        previous=indices[-1];chosen.append((index,a,indices))
    # One bounded batch at a time; no pixel data is serialized by the CLI.
    for index,a,indices in chosen:
        decoded=read_frames(video,indices,w,h)
        fs=[{'frameId':f'f{i:05d}','frameIndex':i,'timestamp':times[i],'roi':[0,0,w,h],
             'sourceWidth':w,'sourceHeight':h,'sourceSha256':source,'sourceFrameRgbSha256':rgb_digest(decoded[i]),'image':decoded[i]} for i in indices]
        validate_input_frames(fs)
        if sha(video)!=source:raise ValueError('Source changed during decode')
        yield {'candidateIndex':index,'barWindow':dict(a),'frames':fs}
    if sha(video)!=source:raise ValueError('Source changed during decode')

def build_windows(video,row):
    return list(iter_windows(video,row))

def describe(video,row):
    groups=iter_windows(video,row)
    return {'schema':'dc-private-multi-window-input-v1','sourceSha256':row['sha256'],'sourceFile':Path(video).name,
            'windows':[{'candidateIndex':g['candidateIndex'],'barWindow':g['barWindow'],'frames':[{**{k:v for k,v in f.items() if k!='image'},'cropRgbSha256':rgb_digest(f['image'])} for f in g['frames']]} for g in groups],
            'anatomicalDepthVerified':False,'officialJudgment':None,'releaseEligible':False}

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('video');p.add_argument('side_plan');p.add_argument('output');a=p.parse_args()
    rows=[r for r in json.loads(Path(a.side_plan).read_text()) if r.get('name')==Path(a.video).name]
    if len(rows)!=1:raise ValueError('Expected exactly one source row')
    result=describe(a.video,rows[0])
    with open(a.output,'x',opener=lambda p,flags:os.open(p,flags,0o600)) as f:json.dump(result,f,indent=2)
    print(json.dumps({'windows':len(result['windows']),'exactFrames':sum(len(g['frames']) for g in result['windows']),'releaseEligible':False}))
