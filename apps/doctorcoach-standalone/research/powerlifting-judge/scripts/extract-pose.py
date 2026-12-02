"""Local, offline MediaPipe trace extractor for authorized clips (no downloads)."""
import argparse, hashlib, json, math
from pathlib import Path
import cv2
import mediapipe as mp
MODEL_SHA = '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a'
def create_model(model_path):
    model_path=Path(model_path)
    if hashlib.sha256(model_path.read_bytes()).hexdigest()!=MODEL_SHA:
        raise ValueError('Model must match the pinned application model')
    opts=mp.tasks.vision.PoseLandmarkerOptions(base_options=mp.tasks.BaseOptions(model_asset_path=str(model_path)),running_mode=mp.tasks.vision.RunningMode.IMAGE,num_poses=2,min_pose_detection_confidence=.6,min_pose_presence_confidence=.6)
    return mp.tasks.vision.PoseLandmarker.create_from_options(opts)

def validate_roi(roi):
    """Normalized left, top, right, bottom of a human-selected fixed region."""
    if roi is None:
        return None
    if not isinstance(roi,(list,tuple)) or len(roi)!=4 or any(not isinstance(x,(int,float)) or isinstance(x,bool) or not math.isfinite(x) for x in roi):
        raise ValueError('Invalid fixed ROI')
    x0,y0,x1,y1=roi
    if not (0<=x0<x1<=1 and 0<=y0<y1<=1 and x1-x0>=.15 and y1-y0>=.15):
        raise ValueError('Invalid fixed ROI')
    return tuple(roi)

def crop_roi(frame,roi):
    h,w=frame.shape[:2]
    if roi is None:
        return frame,(0,0,w,h)
    x0,y0,x1,y1=roi
    a,b,c,d=math.floor(x0*w),math.floor(y0*h),math.ceil(x1*w),math.ceil(y1*h)
    if min(c-a,d-b)<16: raise ValueError('ROI too small')
    return frame[b:d,a:c],(a,b,c,d)

def map_roi_point(x,y,bounds,w,h):
    a,b,c,d=bounds
    return ((a+x*(c-a))/w,(b+y*(d-b))/h)

def extract_trace(clip, model, start=0, duration=60, roi=None):
    roi=validate_roi(roi)
    if not math.isfinite(start) or not math.isfinite(duration) or start<0 or not 0<duration<=60:
        raise ValueError('Invalid window')
    cap=cv2.VideoCapture(str(clip))
    if not cap.isOpened():
        cap.release()
        raise ValueError('Could not open local clip')
    samples=[]
    try:
        fps=cap.get(cv2.CAP_PROP_FPS)
        w,h=int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)),int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        if not math.isfinite(fps) or fps<=0 or min(w,h)<16:
            raise ValueError('Invalid clip metadata')
        cap.set(cv2.CAP_PROP_POS_FRAMES,round(start*fps))
        index=round(start*fps)
        next_t=start
        while index/fps<start+duration and len(samples)<300:
            ok,frame=cap.read()
            if not ok: break
            t=index/fps
            index+=1
            if t+.5/fps<next_t: continue
            h,w=frame.shape[:2]
            ratio=min(1,512/max(w,h))
            w,h=max(16,round(w*ratio/2)*2),max(16,round(h*ratio/2)*2)
            frame=cv2.resize(frame,(w,h))
            frame,bounds=crop_roi(frame,roi)
            rgb=cv2.cvtColor(frame,cv2.COLOR_BGR2RGB)
            result=model.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=rgb))
            poses=[]
            for pose in result.pose_landmarks:
                pts=[]
                for q in pose:
                    # Crop coordinates mapped back to the original image. Points outside the
                    # visible crop are not evidence, even if predicted within the full image.
                    x,y=map_roi_point(float(q.x),float(q.y),bounds,w,h)
                    visible=float(q.visibility) if roi is None or (0<=q.x<=1 and 0<=q.y<=1) else 0.
                    pts.append(dict(x=x,y=y,visibility=visible,presence=float(q.presence)))
                poses.append(pts)
            samples.append(dict(t=round(next_t-start,3),poses=poses))
            next_t+=.2
    finally: cap.release()
    if not samples: raise ValueError('No decoded frames')
    return dict(schema='dc-pose-samples-v1',width=w,height=h,samples=samples,**({'roi':list(roi),'roiSource':'human-selected-fixed-region','identityVerified':False} if roi is not None else {}))

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('clip',type=Path)
    p.add_argument('--model',required=True,type=Path)
    p.add_argument('--out',required=True,type=Path)
    p.add_argument('--start',type=float,default=0)
    p.add_argument('--duration',type=float,default=60)
    p.add_argument('--roi',nargs=4,type=float,help='Manually selected normalized L T R B, fixed single shot only')
    args=p.parse_args()
    try:
        with create_model(args.model) as model:
            trace=extract_trace(args.clip,model,args.start,args.duration,args.roi)
    except ValueError as e: p.error(str(e))
    args.out.parent.mkdir(parents=True,exist_ok=True)
    args.out.write_text(json.dumps(trace,allow_nan=False))
    samples=trace['samples']
    print(f'{len(samples)} frames, {sum(len(s["poses"])==1 for s in samples)} single-pose frames')
if __name__=='__main__': main()
