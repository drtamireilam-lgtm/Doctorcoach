"""Research-only dense visual patch tracking with strict pose checkpoints.
Tracks image texture, not automatic anatomical surfaces. No official ruling."""
import argparse,json,math,pathlib
import cv2,numpy as np

def center(sample,side):
    poses=sample.get('poses',[])
    if len(poses)!=1 or len(poses[0])!=33:return None
    ids=(23,25) if side=='left' else (24,26)
    p=[poses[0][i] for i in ids]
    if not all(q.get('visibility',0)>=.65 and q.get('presence',0)>=.65 and 0<=q.get('x',-1)<=1 and 0<=q.get('y',-1)<=1 for q in p):return None
    return np.array([[q['x'],q['y']] for q in p],dtype=np.float32)

def move_point(previous,current,point):
    """Use nearby consistent corner motion when the exact mark is on smooth cloth."""
    h,w=previous.shape
    x,y=map(float,point)
    radius=13
    if min(x,y,w-1-x,h-1-y)<radius:return None,'border'
    mask=np.zeros_like(previous);cv2.circle(mask,(round(x),round(y)),radius,255,-1)
    corners=cv2.goodFeaturesToTrack(previous,12,.012,3,mask=mask,blockSize=5)
    if corners is None or len(corners)<3:return None,'low-texture'
    params=dict(winSize=(21,21),maxLevel=2,criteria=(cv2.TERM_CRITERIA_EPS|cv2.TERM_CRITERIA_COUNT,25,.01),minEigThreshold=1e-4)
    forward,ok,err=cv2.calcOpticalFlowPyrLK(previous,current,corners,None,**params)
    if forward is None:return None,'flow-failed'
    backward,back_ok,_=cv2.calcOpticalFlowPyrLK(current,previous,forward,None,**params)
    if backward is None:return None,'reverse-failed'
    old=corners.reshape(-1,2);new=forward.reshape(-1,2);back=backward.reshape(-1,2)
    valid=(ok.ravel()>0)&(back_ok.ravel()>0)&(np.linalg.norm(back-old,axis=1)<=1.2)&(err.ravel()<28)&np.isfinite(new).all(axis=1)
    if valid.sum()<3:return None,'inconsistent-flow'
    delta=new[valid]-old[valid]
    med=np.median(delta,axis=0);inliers=np.linalg.norm(delta-med,axis=1)<=2.2
    if inliers.sum()<3 or inliers.mean()<.65:return None,'mixed-motion'
    shift=np.median(delta[inliers],axis=0)
    if np.linalg.norm(shift)>12:return None,'large-step'
    q=point+shift
    if not (0<=q[0]<w and 0<=q[1]<h):return None,'out-of-frame'
    return q,None

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('manifest',type=pathlib.Path);p.add_argument('out',type=pathlib.Path)
    a=p.parse_args();d=json.loads(a.manifest.read_text());trace=json.loads(pathlib.Path(d['trace']).read_text())
    w,h=int(d['width']),int(d['height']);times=d['times'];side=d['side']
    samples={round(x['t'],3):x for x in trace['samples']}
    dims=np.array([w,h],dtype=np.float32)
    seed=np.array([[d['seed'][k]['x'],d['seed'][k]['y']] for k in ['hip','knee']],dtype=np.float32)*dims
    anchor=center(samples.get(times[0],{}),side)
    rows=[];loss=None
    if anchor is None:loss='seed-pose-unavailable'
    else:
        anchor*=dims;span=float(np.linalg.norm(anchor[0]-anchor[1]))
        if span<min(w,h)*.04 or np.any(np.linalg.norm(seed-anchor,axis=1)>max(12,span*.55)):loss='seed-not-near-expected-joint'
    cap=cv2.VideoCapture(d['clip']);fps=cap.get(cv2.CAP_PROP_FPS)
    if not math.isfinite(fps) or fps<5:raise ValueError('Invalid frame rate')
    first=round(times[0]*fps);cap.set(cv2.CAP_PROP_POS_FRAMES,first)
    marks=seed.copy();prev=None;cursor=0
    for frame_index in range(first,round(times[-1]*fps)+1):
        ok,bgr=cap.read()
        if not ok:break
        gray=cv2.cvtColor(cv2.resize(bgr,(w,h)),cv2.COLOR_BGR2GRAY)
        if not loss and prev is not None:
            new=[]
            for q in marks:
                point,reason=move_point(prev,gray,q)
                if reason:loss=reason;break
                new.append(point)
            if not loss:marks=np.array(new,dtype=np.float32)
        prev=gray
        while cursor<len(times) and frame_index>=round(times[cursor]*fps):
            t=times[cursor];status='withheld';why=loss
            if not loss:
                coords=center(samples.get(t,{}),side)
                if coords is None:loss='pose-unavailable-or-ambiguous'
                else:
                    coords*=dims
                    drift=np.linalg.norm((marks-coords)-(seed-anchor),axis=1)
                    if np.any(drift>max(5,span*.28)) or np.any(np.linalg.norm(marks-coords,axis=1)>max(12,span*.60)):loss='surface-patch-disagrees-with-joint-motion'
                if not loss:
                    status='manual-seed' if cursor==0 else 'estimated-track'
            row=dict(t=t,status=status,officialJudgment=None)
            if status in ['manual-seed','estimated-track']:
                row['marks']={k:{'x':float(marks[i,0]/w),'y':float(marks[i,1]/h)} for i,k in enumerate(['hip','knee'])}
            else:row['reason']=loss or why or 'requires-new-manual-seed'
            rows.append(row);cursor+=1
    cap.release()
    while cursor<len(times):rows.append(dict(t=times[cursor],status='withheld',reason='decode-ended',officialJudgment=None));cursor+=1
    result=dict(schema='dc-optical-surface-research-v1',side=side,rows=rows,officialJudgment=None)
    a.out.write_text(json.dumps(result,indent=2))
    print(json.dumps(dict(seed=sum(r['status']=='manual-seed' for r in rows),estimated=sum(r['status']=='estimated-track' for r in rows),withheld=sum(r['status']=='withheld' for r in rows),firstLoss=next((r['reason'] for r in rows if r['status']=='withheld'),None))))
if __name__=='__main__':main()
