"""Visual-ridge probes, not an anatomical classifier.
The output cannot identify a hip crease or superior patella by itself."""
import sys,json,math,subprocess,io
import numpy as np
from PIL import Image,ImageFilter

def vertical_obstruction(gray,x,y,thigh):
    h,w=gray.shape;cx=int(round(x));cy=int(round(y))
    # Long vertical contrast that continues above and below a joint can be
    # an upright or another obstruction. It is a veto, never anatomy.
    rad=max(6,int(thigh*.28));yr=max(16,int(thigh*.9))
    x0=max(1,cx-rad);x1=min(w-2,cx+rad);y0=max(1,cy-yr);y1=min(h-1,cy+yr)
    if y1-y0<30 or x1-x0<5:return {"possible":True,"reason":"insufficient-view"}
    gx=np.abs(gray[y0:y1,x0+1:x1+1]-gray[y0:y1,x0-1:x1-1])
    support=np.mean(gx>=20,axis=0)
    lines=[x0+i for i,v in enumerate(support) if v>=.48]
    close=[p for p in lines if abs(p-cx)<=max(4,.12*thigh)]
    return {"possible":bool(close),"lineCount":len(lines),"support":round(float(max(support,default=0)),3),"reason":"possible-vertical-obstruction" if close else None}

def ridge_probes(gray,hip,knee,side):
    h,w=gray.shape;a=np.asarray(hip,dtype=float);b=np.asarray(knee,dtype=float)
    d=b-a;L=float(np.linalg.norm(d))
    if L<20:return {"status":"unverified","reason":"short-projected-thigh","candidates":[]}
    axis=d/L;normal=np.array([-axis[1],axis[0]])
    # Candidate offsets relative to a MODEL centre, not a hypothesized surface.
    low,high=(-.20,.28) if side=="proximal" else (.65,1.10)
    vals=[]
    for f in np.linspace(low,high,45):
        p=a+d*f;c=[]
        for q in np.linspace(-.14,.14,13):
            v=p+normal*(q*L);u=v-axis*2;z=v+axis*2
            ux,uy=np.rint(u).astype(int);zx,zy=np.rint(z).astype(int)
            if 1<=ux<w-1 and 1<=zx<w-1 and 1<=uy<h-1 and 1<=zy<h-1:
                c.append(float(gray[zy,zx]-gray[uy,ux]))
        if len(c)<10:continue
        # Contrast must be directionally consistent along the probe.
        arr=np.asarray(c);same=max(np.mean(arr>12),np.mean(arr< -12))
        score=float(np.median(np.abs(arr)))*float(same)
        if same>=.60 and score>=10:vals.append((score,float(f),p))
    vals.sort(key=lambda x:x[0],reverse=True);chosen=[]
    for score,f,p in vals:
        if all(abs(f-c["fraction"])>=.09 for c in chosen):
            chosen.append({"x":round(float(p[0]/w),6),"y":round(float(p[1]/h),6),"fraction":round(f,4),"contrastScore":round(score,2)})
        if len(chosen)>=3:break
    return {"status":"visual-ridge-candidates" if chosen else "unverified","reason":None if chosen else "no-consistent-ridge","candidates":chosen}

def assess_frame(img,checkpoint):
    if img.width<64 or img.height<64:raise ValueError("Invalid frame")
    w,h=img.size
    pts=[]
    for k in ("hipCentre","kneeCentre"):
        p=checkpoint.get(k)
        if not p or not all(math.isfinite(p.get(j,float("nan"))) and 0<=p[j]<=1 for j in ("x","y")):raise ValueError("Invalid point")
        pts.append([p["x"]*w,p["y"]*h])
    gray=np.asarray(img.convert("L").filter(ImageFilter.GaussianBlur(.65)),dtype=float)
    L=float(np.linalg.norm(np.asarray(pts[1])-pts[0]))
    locations={}
    for name,p,side in [("hipRegion",pts[0],"proximal"),("kneeRegion",pts[1],"distal")]:
        occ=vertical_obstruction(gray,*p,L)
        probe=ridge_probes(gray,*pts,side)
        locations[name]={"obstruction":occ,"probe":probe}
    return {"schema":"dc-visual-surface-probe-v1","status":"unverified","regions":locations,
            "hipCrease":None,"topOfKnee":None,"anatomicalDepthVerified":False,
            "reason":"image-ridges-are-not-validated-anatomical-surfaces","officialJudgment":None}

if __name__=="__main__":
    video,report=sys.argv[1:]
    q=json.load(open(report)).get("checkpoint")
    if not q or not math.isfinite(q.get("t",float("nan"))) or not 0<=q["t"]<=60:raise ValueError("Missing observed checkpoint")
    raw=subprocess.check_output(["ffmpeg","-nostdin","-v","error","-protocol_whitelist","file,pipe","-ss",str(q["t"]),"-i",video,"-map","0:v:0","-frames:v","1","-vf","scale=1024:1024:force_original_aspect_ratio=decrease:force_divisible_by=2","-c:v","png","-f","image2pipe","-"],timeout=20)
    img=Image.open(io.BytesIO(raw)).convert("RGB")
    print(json.dumps(assess_frame(img,q),allow_nan=False))
