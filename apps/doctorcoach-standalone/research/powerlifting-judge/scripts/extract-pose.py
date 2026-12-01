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

def extract_trace(clip, model, start=0, duration=60):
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
            rgb=cv2.cvtColor(frame,cv2.COLOR_BGR2RGB)
            result=model.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=rgb))
            poses=[[dict(x=float(q.x),y=float(q.y),visibility=float(q.visibility),presence=float(q.presence)) for q in pose] for pose in result.pose_landmarks]
            samples.append(dict(t=round(next_t-start,3),poses=poses))
            next_t+=.2
    finally: cap.release()
    if not samples: raise ValueError('No decoded frames')
    return dict(schema='dc-pose-samples-v1',width=w,height=h,samples=samples)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('clip',type=Path)
    p.add_argument('--model',required=True,type=Path)
    p.add_argument('--out',required=True,type=Path)
    p.add_argument('--start',type=float,default=0)
    p.add_argument('--duration',type=float,default=60)
    args=p.parse_args()
    try:
        with create_model(args.model) as model:
            trace=extract_trace(args.clip,model,args.start,args.duration)
    except ValueError as e: p.error(str(e))
    args.out.parent.mkdir(parents=True,exist_ok=True)
    args.out.write_text(json.dumps(trace,allow_nan=False))
    samples=trace['samples']
    print(f'{len(samples)} frames, {sum(len(s["poses"])==1 for s in samples)} single-pose frames')
if __name__=='__main__': main()
