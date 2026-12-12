"""Build a private, source-bound landmark review kit. No uploads or inference."""
import hashlib,json,subprocess,sys,math
from pathlib import Path
from PIL import Image

SCHEMA="dc-surface-review-v1"
def sha(path):
    with Path(path).open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def frame_times(video):
    r=subprocess.check_output(["ffprobe","-v","error","-protocol_whitelist","file,pipe","-select_streams","v:0","-show_entries","frame=best_effort_timestamp_time","-of","json",str(video)],timeout=30)
    rows=json.loads(r).get("frames",[])
    if not rows or len(rows)>7200:raise ValueError("Invalid source frame count")
    times=[float(x["best_effort_timestamp_time"]) for x in rows]
    if any(not math.isfinite(x) for x in times) or any(b<=a for a,b in zip(times,times[1:])):raise ValueError("Invalid timestamps")
    return times

def create_kit(spec_path,media_root,out):
    spec=json.loads(Path(spec_path).read_text());root=Path(media_root).resolve();out=Path(out)
    if not spec["cases"] or len(spec["cases"])>24:raise ValueError("Invalid case count")
    frames=out/"frames";frames.mkdir(parents=True,exist_ok=True)
    metadata=[]
    for c in spec["cases"]:
        name=c["video"]
        if Path(name).name!=name or not c.get("sessionId") or not c.get("caseId"):raise ValueError("Invalid source")
        v=(root/name).resolve()
        if v.parent!=root or sha(v)!=c["sourceSha256"]:raise ValueError("Source digest mismatch")
        times=frame_times(v);anchor=float(c["referenceAt"])
        chosen=sorted({min(range(len(times)),key=lambda i:abs(times[i]-max(times[0],min(times[-1],anchor+o)))) for o in [-.6,-.4,-.2,0,.2,.4,.6]})
        center=min(chosen,key=lambda i:abs(times[i]-anchor))
        for index in chosen:
            key=f'{c["caseId"]}-{index:05d}'
            if not all(x.isalnum() or x in "-_" for x in key):raise ValueError("Invalid frame key")
            p=frames/(key+".png")
            # Exact decoded presentation frame, selected by index; no seek extrapolation.
            subprocess.run(["ffmpeg","-y","-nostdin","-v","error","-protocol_whitelist","file,pipe","-i",str(v),"-map","0:v:0","-vf",f"select=eq(n\\,{index})","-frames:v","1","-threads","1",str(p)],check=True,timeout=30)
            with Image.open(p) as im:w,h=im.size
            record={"frameId":key,"caseId":c["caseId"],"sessionId":c["sessionId"],"sourceFile":name,"sourceSha256":c["sourceSha256"],
                    "frameIndex":index,"timestamp":times[index],"image":"frames/"+p.name,"imageSha256":sha(p),"width":w,"height":h,
                    "roi":{"kind":"full-frame","x":0,"y":0,"width":1,"height":1},"reviews":[]}
            if index==center and c.get("previousEstimate"):
                e=c["previousEstimate"]
                if e["width"]!=w or e["height"]!=h:raise ValueError("Reference dimensions do not match decoded image")
                if abs(times[index]-anchor)>1/15:raise ValueError("Reference frame timing differs")
                record["previousEstimate"]={"hipCreasePx":e["hipCreasePx"],"topOfKneePx":e["topOfKneePx"],"independent":False,"status":"provisional","note":e.get("note")}
            metadata.append(record)
    doc={"schema":SCHEMA,"purpose":"private development; not an automatic judgment","frames":metadata}
    (out/"manifest.json").write_text(json.dumps(doc,indent=2,ensure_ascii=False))
    return doc

if __name__=="__main__":
    spec,media,out=sys.argv[1:];r=create_kit(spec,media,out);print(json.dumps({"frames":len(r["frames"]),"sources":len({x["sourceSha256"] for x in r["frames"]}),"sessions":len({x["sessionId"] for x in r["frames"]}),"previousEstimates":sum("previousEstimate" in x for x in r["frames"])}))
