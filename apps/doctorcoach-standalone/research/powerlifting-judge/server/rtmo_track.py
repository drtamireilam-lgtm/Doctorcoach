"""Private bar-guided RTMO observation pass. No face embeddings or identity lookup."""
import json,sys,subprocess
from pathlib import Path
from rtmo_native import verify_model,choose_dets,as_pose

def garment_hist(img,pose):
    import numpy as np
    from PIL import Image,ImageDraw
    ids=[11,12,24,23]
    if any(pose[i]["visibility"]<.65 for i in ids):return None
    w,h=img.size
    pts=np.array([[pose[i]["x"]*w,pose[i]["y"]*h] for i in ids])
    # Shrink torso polygon; exclude head, background near outlines and lower body.
    pts[2]=pts[1]+.72*(pts[2]-pts[1]);pts[3]=pts[0]+.72*(pts[3]-pts[0])
    pts=pts.mean(0)+.66*(pts-pts.mean(0))
    mask=Image.new("1",(w,h));ImageDraw.Draw(mask).polygon([tuple(p) for p in pts],fill=1)
    pixels=np.asarray(img)[np.asarray(mask)]
    if len(pixels)<40:return None
    quant=(pixels.astype(np.uint16)//64)
    bins=quant[:,0]*16+quant[:,1]*4+quant[:,2]
    hist=np.bincount(bins,minlength=64).astype(float);hist/=hist.sum()
    return [round(float(x),5) for x in hist]

def main():
    import numpy as np
    import onnxruntime as ort
    from PIL import Image
    video,model_path,width,height,plan_path=sys.argv[1:]
    w,h=int(width),int(height);plan=json.loads(Path(plan_path).read_text())
    start,end,fps=float(plan["start"]),float(plan["end"]),int(plan["fps"])
    if not (32<=w<=1024 and 32<=h<=1024 and 0<=start<end<=60 and end-start<=10 and fps in (5,30)) or (fps==30 and end-start>2):raise ValueError("Invalid track window")
    samples=plan["trace"]
    if len(samples)>601:raise ValueError("Trace limit")
    model=verify_model(model_path);opts=ort.SessionOptions();opts.intra_op_num_threads=2;opts.inter_op_num_threads=1
    session=ort.InferenceSession(str(model),sess_options=opts,providers=["CPUExecutionProvider"]);inp=session.get_inputs()[0]
    def detect(img,rect,view):
        crop=img.crop(rect);cw,ch=crop.size
        if cw<48 or ch<48:return []
        ratio=min(640/cw,640/ch);nw,nh=int(cw*ratio),int(ch*ratio)
        padded=np.full((640,640,3),114,np.uint8)
        padded[:nh,:nw]=np.asarray(crop.resize((nw,nh),Image.Resampling.BILINEAR))[:,:,::-1]
        out=session.run(None,{inp.name:np.ascontiguousarray(padded.transpose(2,0,1)[None],dtype=np.float32)})
        box=next((x for x in out if x.ndim==3 and x.shape[-1]==5),None)
        pose=next((x for x in out if x.ndim==4 and x.shape[-2:]==(17,3)),None)
        if box is None or pose is None or box.shape[1]!=pose.shape[1]:raise ValueError("RTMO format")
        obs=[]
        for j in choose_dets(box[0,:,:4],box[0,:,4],limit=8):
            p=as_pose(pose[0,j,:,:2]/ratio,pose[0,j,:,2],cw,ch)
            if not p:continue
            for x in p:
                if x["visibility"]>0:
                    x["x"]=(rect[0]+x["x"]*cw)/w;x["y"]=(rect[1]+x["y"]*ch)/h
            obs.append({"view":view,"landmarks":p,"garment":garment_hist(img,p)})
        return obs
    n=min(300,int((end-start)*fps+.999))
    cmd=["ffmpeg","-nostdin","-v","error","-protocol_whitelist","file,pipe","-i",video,"-map","0:v:0","-an","-sn","-vf",f"trim=start={start}:end={end},setpts=PTS-STARTPTS,fps={fps},scale={w}:{h},setsar=1","-frames:v",str(n),"-pix_fmt","rgb24","-f","rawvideo","-"]
    proc=subprocess.Popen(cmd,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
    try:
        for i in range(n):
            raw=proc.stdout.read(w*h*3)
            if not raw:break
            if len(raw)!=w*h*3:raise ValueError("Incomplete frame")
            t=start+i/fps;near=min(samples,key=lambda e:abs(e["t"]-t),default=None)
            pair=near.get("pair") if near and abs(near["t"]-t)<=.11 else None
            obs=[]
            if pair:
                a,b=pair["a"],pair["b"];span=b["x"]-a["x"]; cx=(a["x"]+b["x"])/2;cy=(a["y"]+b["y"])/2
                if .2<=span<=.8:
                    img=Image.frombytes("RGB",(w,h),raw)
                    obs+=detect(img,(0,0,w,h),"full")
                    crop_width=max(.40,min(.68,span*1.06))
                    # Two complementary crops on either side plus center; no assumed camera direction.
                    upper=max(.12,min(.22,.48*span*w/h));lower=max(.32,min(.56,1.55*span*w/h))
                    for shift in [-.22,0,.22]:
                        c=cx+shift*span
                        rect=(max(0,int((c-crop_width/2)*w)),max(0,int((cy-upper)*h)),min(w,int((c+crop_width/2)*w)),min(h,int((cy+lower)*h)))
                        obs+=detect(img,rect,str(shift))
            print(json.dumps({"t":t,"observations":obs},allow_nan=False),flush=True)
        if proc.wait(timeout=30):raise ValueError("Decoder error")
    finally:
        if proc.poll() is None:proc.kill();proc.wait()
if __name__=="__main__":main()
