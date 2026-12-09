"""Bounded bar-guided multi-view inference; coordinates are mapped back to source.
Only public model and the local private video are accessed."""
import hashlib
from pathlib import Path
import json
import subprocess
import sys
import math

def approved_model(path):
    manifest=json.loads(Path(__file__).with_name("model-manifest.json").read_text())
    limit=max(m["bytes"] for m in manifest["models"])
    with open(path,"rb") as f:
        model=f.read(limit+1)
    digest=hashlib.sha256(model).hexdigest()
    if not any(len(model)==m["bytes"] and digest==m["sha256"] for m in manifest["models"]):
        raise ValueError("Unapproved model artifact")
    return model

def main():
    video, model_path, width, height, plan_path = sys.argv[1:]
    w, h = int(width), int(height)
    with open(plan_path, encoding="utf-8") as f:
        plan = json.load(f)
    start, end, fps = float(plan["start"]), float(plan["end"]), int(plan["fps"])
    samples = plan["samples"]
    if not (32 <= w <= 1024 and 32 <= h <= 1024 and 0 <= start < end <= 60
            and end-start <= 10 and fps in (5, 30) and len(samples) <= 300):
        raise ValueError("Invalid ROI plan")
    if fps == 30 and end-start > 2:
        raise ValueError("Fine ROI window too long")
    model = approved_model(model_path)
    import mediapipe as mp
    import numpy as np
    from mediapipe.tasks.python import BaseOptions
    from mediapipe.tasks.python.vision import PoseLandmarker, PoseLandmarkerOptions, RunningMode
    options = PoseLandmarkerOptions(base_options=BaseOptions(model_asset_buffer=model, delegate=BaseOptions.Delegate.CPU),
                                    running_mode=RunningMode.IMAGE, num_poses=3,
                                    min_pose_detection_confidence=.5, min_pose_presence_confidence=.5)
    count = min(300, int((end-start)*fps+.999))
    cmd = ["ffmpeg","-nostdin","-v","error","-protocol_whitelist","file,pipe","-i",video,
           "-map","0:v:0","-an","-sn","-vf",f"trim=start={start}:end={end},setpts=PTS-STARTPTS,fps={fps},scale={w}:{h},setsar=1",
           "-frames:v",str(count),"-pix_fmt","rgb24","-f","rawvideo","-"]
    def nearest(t):
        valid=[s for s in samples if s.get("pair") and abs(s["t"]-t)<=.11]
        return min(valid,key=lambda x:abs(x["t"]-t))["pair"] if valid else None
    with PoseLandmarker.create_from_options(options) as model:
        proc=subprocess.Popen(cmd,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
        try:
            for i in range(count):
                data=proc.stdout.read(w*h*3)
                if not data: break
                if len(data)!=w*h*3: raise ValueError("Incomplete ROI frame")
                t=start+i/fps
                pair=nearest(t)
                observations=[]
                if pair:
                    a,b=pair["a"],pair["b"];span=b["x"]-a["x"]
                    if .2<=span<=.8 and all(math.isfinite(p[k]) and 0<=p[k]<=1 for p in [a,b] for k in ["x","y"]):
                        cx=(a["x"]+b["x"])/2;cy=(a["y"]+b["y"])/2
                        rgb=np.frombuffer(data,dtype=np.uint8).reshape(h,w,3)
                        crop_width=max(.34,min(.64,span*.94))
                        upper=max(.12,min(.23,span*w/h*.45))
                        lower=max(.28,min(.56,span*w/h*1.5))
                        rects=[("full",0,0,w,h)]
                        for shift in [-.23,0,.23]:
                            c=cx+shift*span
                            x0=max(0,int((c-crop_width/2)*w));x1=min(w,int((c+crop_width/2)*w))
                            y0=max(0,int((cy-upper)*h));y1=min(h,int((cy+lower)*h))
                            if x1-x0>=48 and y1-y0>=48:rects.append((str(shift),x0,y0,x1,y1))
                        for view,x0,y0,x1,y1 in rects:
                            crop=np.ascontiguousarray(rgb[y0:y1,x0:x1])
                            result=model.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=crop))
                            for pose in result.pose_landmarks:
                                pts=[{"x":(x0+p.x*(x1-x0))/w,"y":(y0+p.y*(y1-y0))/h,
                                      "z":p.z*(x1-x0)/w,"visibility":p.visibility,"presence":p.presence} for p in pose]
                                observations.append({"view":view,"landmarks":pts})
                print(json.dumps({"t":t,"observations":observations},allow_nan=False),flush=True)
            if proc.wait(timeout=30): raise ValueError("ROI decoder error")
        finally:
            if proc.poll() is None:proc.kill();proc.wait()

if __name__=="__main__":main()
