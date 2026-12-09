"""Experimental RTMO multi-person CPU adapter; no runtime downloads.
Input/output contract follows OpenMMLab RTMO ONNX export, 17 COCO keypoints."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import math

# COCO 17 -> MediaPipe-compatible slots, only actual matching joints.
COCO_MAP = [0,2,5,7,8,11,12,13,14,15,16,23,24,25,26,27,28]
SOURCE = "https://download.openmmlab.com/mmpose/v1/projects/rtmo/onnx_sdk/rtmo-m_16xb16-600e_body7-640x640-39e78cc4_20231211.zip"

MODEL_SHA = "750d872151ff4652f02c738efc3a547e112ce9b688fe920bc17f948e8c3afdac"
MODEL_BYTES = 89269977

def verify_model(path):
    p=Path(path).resolve(); m=json.loads(p.with_name("model-provenance.json").read_text())
    if m.get("source")!=SOURCE or m.get("sha256")!=MODEL_SHA or p.stat().st_size!=MODEL_BYTES or p.stat().st_size!=m.get("bytes"):
        raise ValueError("Unexpected model provenance")
    with p.open("rb") as f:
        if hashlib.file_digest(f,"sha256").hexdigest()!=m.get("sha256"):raise ValueError("Model checksum mismatch")
    return p

def as_pose(keypoints, scores, w, h):
    slots=[{"x":0.0,"y":0.0,"visibility":0.0} for _ in range(33)]
    for i,k in enumerate(COCO_MAP):
        x,y,c=float(keypoints[i][0])/w,float(keypoints[i][1])/h,float(scores[i])
        if all(math.isfinite(v) for v in [x,y,c]) and 0<=x<=1 and 0<=y<=1 and 0<c<=1:
            slots[k]={"x":x,"y":y,"visibility":c}
    # Reject empty or non-body detections; confidence is a model score, not observed visibility.
    if sum(slots[i]["visibility"]>=.5 for i in [11,12,23,24,25,26,27,28])<4:return None
    return slots

def choose_dets(boxes, scores, limit=16):
    import numpy as np
    order=np.argsort(-scores)
    chosen=[]
    for i in order:
        if not np.isfinite(scores[i]) or scores[i]<.5:continue
        b=boxes[i]
        if not np.isfinite(b).all() or b[2]<=b[0] or b[3]<=b[1]:continue
        conflict=False
        for j in chosen:
            a=boxes[j]
            inter=max(0,min(a[2],b[2])-max(a[0],b[0]))*max(0,min(a[3],b[3])-max(a[1],b[1]))
            union=(a[2]-a[0])*(a[3]-a[1])+(b[2]-b[0])*(b[3]-b[1])-inter
            if union>0 and inter/union>.45:conflict=True;break
        if not conflict:chosen.append(i)
        if len(chosen)>=limit:break
    return chosen

def main():
    video, model_path, width, height, duration, *window=sys.argv[1:]
    w,h,d=int(width),int(height),float(duration)
    start,end,fps=(0.,d,5) if not window else (float(window[0]),float(window[1]),int(window[2]))
    if not (32<=w<=1024 and 32<=h<=1024 and 0<=start<end<=d<=60 and fps in (5,30)) or (fps==30 and end-start>2):raise ValueError("Invalid video window")
    model=verify_model(model_path)
    import numpy as np
    import onnxruntime as ort
    from PIL import Image
    opts=ort.SessionOptions();opts.intra_op_num_threads=2;opts.inter_op_num_threads=1
    session=ort.InferenceSession(str(model),sess_options=opts,providers=["CPUExecutionProvider"])
    inp=session.get_inputs()[0]
    if len(inp.shape)!=4 or inp.shape[-2:]!=[640,640]:raise ValueError("Unexpected model input")
    max_frames=min(300,int((end-start)*fps+.999))
    cmd=["ffmpeg","-nostdin","-v","error","-protocol_whitelist","file,pipe","-i",video,"-map","0:v:0","-an","-sn","-vf",f"trim=start={start}:end={end},setpts=PTS-STARTPTS,fps={fps},scale={w}:{h},setsar=1","-frames:v",str(max_frames),"-pix_fmt","rgb24","-f","rawvideo","-"]
    proc=subprocess.Popen(cmd,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
    try:
        for i in range(max_frames):
            raw=proc.stdout.read(w*h*3)
            if not raw:break
            if len(raw)!=w*h*3:raise ValueError("Incomplete decoded frame")
            ratio=min(640/w,640/h);nw,nh=int(w*ratio),int(h*ratio)
            im=Image.frombytes("RGB",(w,h),raw).resize((nw,nh),Image.Resampling.BILINEAR)
            padded=np.full((640,640,3),114,dtype=np.uint8)
            padded[:nh,:nw]=np.asarray(im)[:,:,::-1]
            tensor=np.ascontiguousarray(padded.transpose(2,0,1)[None],dtype=np.float32)
            outputs=session.run(None,{inp.name:tensor})
            box=next((x for x in outputs if x.ndim==3 and x.shape[-1]==5),None)
            pose=next((x for x in outputs if x.ndim==4 and x.shape[-2:]==(17,3)),None)
            if box is None or pose is None or box.shape[1]!=pose.shape[1]:raise ValueError("Unexpected RTMO outputs")
            poses=[]
            for j in choose_dets(box[0,:,:4],box[0,:,4]):
                p=as_pose(pose[0,j,:,:2]/ratio,pose[0,j,:,2],w,h)
                if p:poses.append(p)
            print(json.dumps({"t":start+i/fps,"poses":poses,"model":"rtmo-m","keypointScoreType":"model-confidence"},allow_nan=False),flush=True)
        if proc.wait(timeout=30):raise ValueError("Decoder failure")
    finally:
        if proc.poll() is None:proc.kill();proc.wait()

if __name__=="__main__":main()
