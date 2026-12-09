"""Private guarded experiments with exact decoded frames and bar-derived ROIs."""
import json,math,subprocess
from pathlib import Path
from PIL import Image
from surface_dataset import sha,frame_times
from surface_transfer import read_image,transfer_pair,follow

def read_frames(video,indices,w,h):
    indices=sorted(set(indices))
    if not indices or len(indices)>90 or any(type(i) is not int or i<0 for i in indices):raise ValueError('Invalid requested frames')
    # Single bounded sequential decoding pass, actual presentation-frame indices.
    sel='+'.join(f'eq(n\\,{i})' for i in indices) if indices[-1]-indices[0]+1!=len(indices) else f'between(n\\,{indices[0]}\\,{indices[-1]})'
    raw=subprocess.check_output(['ffmpeg','-nostdin','-v','error','-protocol_whitelist','file,pipe','-i',str(video),'-map','0:v:0','-vf','select='+sel,'-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo','-'],timeout=60)
    size=w*h*3
    if len(raw)!=len(indices)*size:raise ValueError('Incomplete decoded frames')
    return {i:Image.frombytes('RGB',(w,h),raw[j*size:(j+1)*size]) for j,i in enumerate(indices)}

def bar_roi(row):
    """Broad physical search below two observed plates, not a landmark or person ROI."""
    w,h=row['width'],row['height'];near=row.get('near') or {};p=near.get('pair') or {}
    a,b=p.get('a',{}),p.get('b',{})
    xs=[a.get('x'),b.get('x')];ys=[a.get('y'),b.get('y')]
    if not all(type(v) in (int,float) and math.isfinite(v) and 0<=v<=1 for v in xs+ys):return None
    span=xs[1]-xs[0]
    if not .2<=span<=.8:return None
    # Projected dimensions derive from plate separation, not target reference location.
    cy=sum(ys)/2;scale=span*w
    return (max(0,round(xs[0]*w-.15*scale)),max(0,round(cy*h+.03*scale)),min(w,round(xs[1]*w+.15*scale)),min(h,round(cy*h+1.15*scale)))

def auto_benchmark(doc, root, media, plan):
    media=Path(media).resolve();refs=[f for f in doc['frames'] if f.get('previousEstimate',{}).get('status')=='provisional']
    results=[]
    for row in plan:
        path=(media/row['name']).resolve()
        if path.parent!=media or sha(path)!=row['sha256']:raise ValueError('Scan/source mismatch')
        matching=[f for f in doc['frames'] if f['sourceSha256']==row['sha256']]
        if not matching:raise ValueError('Unknown tested source')
        r={'sourceSha256':row['sha256'],'sourceFile':row['name'],'checkpoint':row.get('checkpoint'),'anatomicalDepthVerified':False,'releaseEligible':False,'hipCrease':None,'topOfKnee':None,'officialJudgment':None}
        c=row.get('checkpoint');roi=bar_roi(row)
        if not c or not roi:results.append({**r,'status':'unverified','reason':'no-observed-bar-window','transfers':[]});continue
        ts=frame_times(path);idx=min(range(len(ts)),key=lambda i:abs(ts[i]-c['bottomAt']))
        img=read_frames(path,[idx],row['width'],row['height'])[idx];transfers=[]
        for src in refs:
            if src['sourceSha256']==row['sha256']:continue
            e=src['previousEstimate'];marks={'hip':e['hipCreasePx'],'knee':e['topOfKneePx']}
            out=transfer_pair(read_image(root,src),img,marks,region=roi)
            # References are used only for post-hoc scoring and only if exact frame.
            target_ref=next((f for f in matching if f['frameIndex']==idx and 'previousEstimate' in f),None)
            errors=None
            if target_ref:
                errors={key:math.dist(out['matches'][key]['best']['pointPx'],target_ref['previousEstimate'][field]) if 'best' in out['matches'][key] else None for key,field in [('hip','hipCreasePx'),('knee','topOfKneePx')]}
            transfers.append({'templateSourceFrame':src['frameId'],'targetErrorsPx':errors,**out})
        results.append({**r,'sourceFrame':idx,'sourceTimestamp':ts[idx],'roiPx':roi,'status':'visual-correspondence-only','transfers':transfers})
    return {'schema':'dc-surface-transfer-auto-private-v1','cases':results,'targetTiming':'automatic bar reversal; not anatomy','anatomicalDepthVerified':False,'releaseEligible':False}

def dense_tracks(doc,root,media):
    media=Path(media).resolve();results=[]
    for f in doc['frames']:
        e=f.get('previousEstimate')
        if not e or e.get('status')!='provisional':continue
        p=(media/f['sourceFile']).resolve()
        if p.parent!=media or sha(p)!=f['sourceSha256']:raise ValueError('Source mismatch')
        ts=frame_times(p);idx=f['frameIndex']
        if abs(ts[idx]-f['timestamp'])>1e-6:raise ValueError('Timestamp mismatch')
        indices=[i for i,t in enumerate(ts) if abs(t-ts[idx])<=.600001]
        imgs=read_frames(p,indices,f['width'],f['height'])
        # Lossless decoded source to the reviewed reference image, no shifted pose.
        if imgs[idx].tobytes()!=read_image(root,f).tobytes():raise ValueError('Source frame mismatch')
        marks={'hip':e['hipCreasePx'],'knee':e['topOfKneePx']}
        tracks=[]
        for step in [-1,1]:
            point=marks.copy();previous=idx
            for t in range(idx+step,indices[-1]+1 if step==1 else indices[0]-1,step):
                matches={k:follow(imgs[previous],imgs[t],v,imgs[idx],marks[k],r=10,search=12) for k,v in point.items()}
                ok=all(v['status']=='correspondence-candidate' for v in matches.values())
                tracks.append({'frameIndex':t,'timestamp':ts[t],'direction':step,'pairTracked':ok,'matches':matches})
                if not ok:break
                point={k:v['best']['pointPx'] for k,v in matches.items()};previous=t
        results.append({'referenceFrame':f['frameId'],'framesAvailable':len(indices)-1,'pairsTracked':sum(x['pairTracked'] for x in tracks),'checks':tracks,'sourceEstimateUsed':True})
    return {'cases':results,'anatomicalDepthVerified':False,'releaseEligible':False}

if __name__=='__main__':
    import sys
    p=Path(sys.argv[1]);doc=json.loads(p.read_text());media=Path(sys.argv[2]);plan=json.loads(Path(sys.argv[3]).read_text())
    r={'auto':auto_benchmark(doc,p.parent,media,plan),'tracking30Hz':dense_tracks(doc,p.parent,media)}
    Path(sys.argv[4]).write_text(json.dumps(r,indent=2,allow_nan=False))
    print(json.dumps({'automaticBarWindows':sum(bool(x['checkpoint']) for x in plan),'automaticPairCandidates':sum(t['status']=='pair-candidate' for c in r['auto']['cases'] for t in c['transfers']),'automaticTransferAttempts':sum(len(c['transfers']) for c in r['auto']['cases']),'track30Hz':[{k:v for k,v in c.items() if k!='checks'} for c in r['tracking30Hz']['cases']],'releaseEligible':False}))
