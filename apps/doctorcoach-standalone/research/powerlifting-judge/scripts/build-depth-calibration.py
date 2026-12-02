"""Build an offline, self-contained research workbench from authorized local clips.
No video upload, no network calls, no automatic surface-landmark claims.
"""
import argparse,base64,html,json,math,pathlib
import cv2

def make_frame(cap,t):
    cap.set(cv2.CAP_PROP_POS_MSEC,t*1000)
    ok,bgr=cap.read()
    if not ok:return None
    h,w=bgr.shape[:2]
    scale=min(1,720/max(h,w))
    if scale<1:bgr=cv2.resize(bgr,(round(w*scale),round(h*scale)),interpolation=cv2.INTER_AREA)
    ok,b=cv2.imencode('.jpg',bgr,[cv2.IMWRITE_JPEG_QUALITY,87])
    if not ok:return None
    return dict(t=round(t,3),width=bgr.shape[1],height=bgr.shape[0],src='data:image/jpeg;base64,'+base64.b64encode(b).decode())

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('candidates',type=pathlib.Path)
    p.add_argument('--out',required=True,type=pathlib.Path)
    a=p.parse_args()
    rows=json.loads(a.candidates.read_text()); data=[]
    for i,r in enumerate(rows):
        cap=cv2.VideoCapture(r['clip'])
        frames=[]
        for delta in [-.4,-.2,0,.2,.4]:
            t=max(0,float(r['bottomAt'])+delta)
            if any(x['t']==round(t,3) for x in frames):continue
            f=make_frame(cap,t)
            if f:frames.append(f)
        cap.release()
        if frames:
            data.append(dict(id=f'case-{i+1:03d}',frames=frames,proposedTime=r['bottomAt'],group=r['group'],split=r['split']))
    if not data:raise ValueError('No decodable frames')
    # Embed data as JSON, not executable HTML, and escape the script close boundary.
    template=pathlib.Path(__file__).with_name('depth-calibration-template.html').read_text()
    encoded=json.dumps(data,separators=(',',':')).replace('<','\\u003c')
    a.out.parent.mkdir(parents=True,exist_ok=True)
    a.out.write_text(template.replace('<!-- CALIBRATION_DATA -->',encoded),encoding='utf-8')
    print(f'{len(data)} cases; {sum(len(x["frames"]) for x in data)} frames; {a.out.stat().st_size} bytes')
if __name__=='__main__':main()
