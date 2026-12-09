"""Image evidence for an observed leg. Keeps anatomical points distinct from model centres.
All processing is offline; no face or identity features are collected."""
import json,sys,subprocess,math
from pathlib import Path
import numpy as np
from PIL import Image,ImageDraw

SIDES={"left":[23,25,27],"right":[24,26,28]}
def valid(p,min_score=.65):
    return p and all(math.isfinite(p.get(k,float("nan"))) for k in ("x","y","visibility")) and 0<=p["x"]<=1 and 0<=p["y"]<=1 and min_score<=p["visibility"]<=1

def segment_hist(img,a,b):
    w,h=img.size
    p=np.array([a["x"]*w,a["y"]*h]);q=np.array([b["x"]*w,b["y"]*h]);d=q-p;length=np.linalg.norm(d)
    if length<15:return None
    n=np.array([-d[1],d[0]])/length;half=max(2,min(9,length*.11))
    u=p+.25*d;v=p+.75*d
    polygon=[u+n*half,v+n*half,v-n*half,u-n*half]
    mask=Image.new("1",(w,h));ImageDraw.Draw(mask).polygon([tuple(p) for p in polygon],fill=1)
    pixels=np.asarray(img)[np.asarray(mask)]
    if len(pixels)<35:return None
    q=pixels.astype(np.uint16)//64;idx=q[:,0]*16+q[:,1]*4+q[:,2]
    hist=np.bincount(idx,minlength=64).astype(float);hist/=hist.sum()
    return [round(float(v),5) for v in hist]

def enrich(video,data):
    w,h=data["width"],data["height"];rows=data["rows"]
    if not (32<=w<=1024 and 32<=h<=1024 and 1<=len(rows)<=300):raise ValueError("Invalid scan")
    times=[r["t"] for r in rows]
    if any(not math.isfinite(t) or t<0 or t>60 for t in times) or any(b<=a for a,b in zip(times,times[1:])):raise ValueError("Invalid times")
    # Reuse the same uniformly sampled frame grid as the original inference.
    delta=times[1]-times[0] if len(times)>1 else .2;fps=round(1/delta)
    if fps not in (5,30) or any(abs((b-a)-1/fps)>.008 for a,b in zip(times,times[1:])):raise ValueError("Invalid frame grid")
    start=times[0];end=times[-1]+1/fps
    cmd=["ffmpeg","-nostdin","-v","error","-protocol_whitelist","file,pipe","-i",video,"-map","0:v:0","-an","-sn","-vf",f"trim=start={start}:end={end},setpts=PTS-STARTPTS,fps={fps},scale={w}:{h},setsar=1","-frames:v",str(len(rows)),"-pix_fmt","rgb24","-f","rawvideo","-"]
    proc=subprocess.Popen(cmd,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
    try:
        for row in rows:
            raw=proc.stdout.read(w*h*3)
            if len(raw)!=w*h*3:raise ValueError("Incomplete frame")
            img=Image.frombytes("RGB",(w,h),raw)
            for obs in row.get("observations",[]):
                p=obs["landmarks"];legs={}
                for side,ids in SIDES.items():
                    a,b,c=[p[i] for i in ids]
                    if not all(valid(q) for q in [a,b,c]):continue
                    thigh,shin=segment_hist(img,a,b),segment_hist(img,b,c)
                    if thigh and shin:legs[side]={"thigh":thigh,"shin":shin}
                obs["legAppearance"]=legs
        if proc.wait(timeout=30):raise ValueError("Decoder failure")
    finally:
        if proc.poll() is None:proc.kill();proc.wait()
    return data

if __name__=="__main__":
    video,src,out=sys.argv[1:]
    result=enrich(video,json.loads(Path(src).read_text()))
    Path(out).write_text(json.dumps(result,separators=(",",":"),allow_nan=False))
