"""Private reference-video renderer, not an automatic judge or trained detector.
The overlay belongs to exactly one decoded frame. Prior annotations may only
be displayed as explicitly provisional; missing landmarks never get fabricated.
"""
import argparse, json, math, subprocess, tempfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from surface_dataset import sha, frame_times

def run(args, timeout=120):
    return subprocess.check_output(args, stderr=subprocess.PIPE, timeout=timeout)

def point(p,w,h):
    return isinstance(p,list) and len(p)==2 and all(type(x) in (int,float) and math.isfinite(x) for x in p) and 0<=p[0]<w and 0<=p[1]<h

def overlay(img, ref):
    img=img.convert('RGB'); w,h=img.size
    d=ImageDraw.Draw(img); scale=max(1,min(w,h)/512)
    font=ImageFont.load_default(size=round(17*scale))
    tags=ImageFont.load_default(size=round(15*scale))
    estimate=ref.get('previousEstimate')
    valid=isinstance(estimate,dict) and estimate.get('independent') is False and estimate.get('status')=='provisional' and point(estimate.get('hipCreasePx'),w,h) and point(estimate.get('topOfKneePx'),w,h)
    if valid:
        hx,hy=estimate['hipCreasePx'];kx,ky=estimate['topOfKneePx'];radius=round(5*scale);weight=max(2,round(2*scale))
        # Image-horizontal comparison only. These are historical review estimates,
        # not a verified athlete surface or camera-level measurement.
        d.line((0,ky,w-1,ky),fill='#54ecaa',width=weight)
        d.line((hx,hy,hx,ky),fill='#ffdf79',width=weight)
        for x,y,c in [(hx,hy,'#ff6868'),(kx,ky,'#54ecaa')]:
            d.ellipse((x-radius,y-radius,x+radius,y+radius),fill=c,outline='white',width=weight)
    lines=[f"REFERENCE FRAME  {ref['timestamp']:.3f}s",
           'PROVISIONAL ANATOMY - NOT A VERDICT' if valid else 'LANDMARKS NOT VERIFIED - NO VERDICT']
    footer=['Red: estimated hip crease  |  Green: estimated knee line'] if valid else ['No anatomical line: insufficient landmark evidence']
    # Fit text to narrow portrait videos; add a dark backing for legibility.
    def strip(lines, y, textfont):
        size=textfont.size if hasattr(textfont,'size') else 15
        pad=max(5,round(7*scale)); step=size+5
        d.rectangle((0,y,w-1,y+len(lines)*step+2*pad),fill='#111820')
        for i,line in enumerate(lines):
            f=textfont
            while d.textbbox((0,0),line,font=f)[2]>w-2*pad and size>7:
                size-=1;f=ImageFont.load_default(size=size)
            d.text((pad,y+pad+i*step),line,font=f,fill='white')
    strip(lines,0,font)
    strip(footer,h-(tags.size+5+2*max(5,round(7*scale))),tags)
    return img,valid

def verify_motion(video, output, w, h, n, idx, freeze, end):
    """Sample original and slow-motion segments; ensure freeze overlay does not leak."""
    import numpy as np
    middle=idx+(end-idx)//2
    source=sorted(set([0,idx-1,idx,middle,end-1,end,n-1]))
    def mapped(i):
        if i<idx:return i
        if i<end:return idx+freeze+2*(i-idx)
        return i+freeze+(end-idx)
    def samples(path, choices):
        select='+'.join(f'eq(n\\,{i})' for i in choices)
        raw=run(['ffmpeg','-v','error','-nostdin','-i',str(path),'-vf','select='+select,'-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo','-'])
        return np.frombuffer(raw,dtype=np.uint8).reshape(len(choices),h,w,3).astype(np.int16)
    a=samples(video,source);b=samples(output,[mapped(i) for i in source])
    errors=np.mean(np.abs(a-b),axis=(1,2,3)).tolist()
    if max(errors)>8:raise ValueError('Moving source frame mismatch')
    return errors

def build(video, root, frame, output, ascent_end):
    video=Path(video).resolve(); root=Path(root).resolve(); output=Path(output).resolve()
    if output==video or output.exists():raise ValueError('Output must be new and distinct from source')
    if video.name!=frame.get('sourceFile') or sha(video)!=frame.get('sourceSha256'):raise ValueError('Source mismatch')
    srcimg=(root/frame['image']).resolve()
    if not srcimg.is_relative_to(root) or sha(srcimg)!=frame['imageSha256']:raise ValueError('Image mismatch')
    ts=frame_times(video); n=len(ts); idx=frame.get('frameIndex')
    if type(idx) is not int or not 1<=idx<n-2 or abs(ts[idx]-frame['timestamp'])>1e-6:raise ValueError('Frame mismatch')
    # Explicit CFR-only renderer. Refuse VFR instead of guessing playback time.
    fps=round((n-1)/(ts[-1]-ts[0]))
    if not 15<=fps<=60 or abs(ts[0])>.001 or max(abs(t-i/fps) for i,t in enumerate(ts))>.0015:raise ValueError('Unsupported source timing')
    if not math.isfinite(ascent_end) or not ts[idx]+.2<=ascent_end<=min(ts[-1],ts[idx]+6):raise ValueError('Invalid reference ascent end')
    end=min(range(idx+1,n),key=lambda i:abs(ts[i]-ascent_end))
    if end>=n-1:raise ValueError('No post-ascent frames')
    freeze=round(1.5*fps); output.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='dc-surface-render-') as directory:
        tmp=Path(directory); still=tmp/'decoded.png'; marked=tmp/'marked.png'
        run(['ffmpeg','-v','error','-nostdin','-protocol_whitelist','file,pipe','-i',str(video),'-map','0:v:0','-vf',f'select=eq(n\\,{idx})','-frames:v','1','-threads','1',str(still)])
        with Image.open(still) as a, Image.open(srcimg) as b:
            if a.size!=b.size or a.size!=(frame['width'],frame['height']) or a.convert('RGB').tobytes()!=b.convert('RGB').tobytes():raise ValueError('Reference image not the decoded source frame')
            w,h=a.size
            if min(w,h)<128 or w%2 or h%2:raise ValueError('Unsupported source dimensions')
            picture,marks=overlay(a,frame); picture.save(marked)
        # Four exact frame-count segments: original, annotated freeze, 2x slow
        # ascent, original remainder. FPS duplication retains actual images.
        f=(f'[0:v]trim=end_frame={idx},setpts=PTS-STARTPTS,setsar=1,format=yuv420p[pre];'
           f'[1:v]trim=end_frame={freeze},setpts=PTS-STARTPTS,setsar=1,format=yuv420p[hold];'
           f'[0:v]trim=start_frame={idx}:end_frame={end},setpts=2*(PTS-STARTPTS),fps={fps},tpad=stop_mode=clone:stop=1,trim=end_frame={2*(end-idx)},setsar=1,format=yuv420p[slow];'
           f'[0:v]trim=start_frame={end},setpts=PTS-STARTPTS,setsar=1,format=yuv420p[post];'
           '[pre][hold][slow][post]concat=n=4:v=1:a=0[out]')
        staging=tmp/'result.mp4'
        run(['ffmpeg','-v','error','-nostdin','-i',str(video),'-loop','1','-framerate',str(fps),'-i',str(marked),'-filter_complex_threads','1','-filter_complex',f,'-map','[out]','-an','-c:v','libx264','-preset','fast','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart','-r',str(fps),str(staging)],180)
        outts=frame_times(staging); expected=n+freeze+(end-idx)
        if len(outts)!=expected or max(abs(t-i/fps) for i,t in enumerate(outts))>.0015:raise ValueError(f'Unexpected output frame timeline: {len(outts)} != {expected}')
        # Verify the hold is actually rendered (decoded samples, not just metadata).
        # Tolerate small lossy encoder differences. Sample at start/middle/end.
        test=tmp/'verify.rgb'
        choices=[idx,idx+freeze//2,idx+freeze-1]
        sel='+'.join(f'eq(n\\,{i})' for i in choices)
        run(['ffmpeg','-v','error','-nostdin','-i',str(staging),'-vf','select='+sel,'-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo',str(test)])
        import numpy as np
        a=np.frombuffer(test.read_bytes(),dtype=np.uint8)
        if a.size!=3*w*h*3:raise ValueError('Missing frozen frames')
        a=a.reshape((3,h,w,3)).astype(np.int16)
        target=np.asarray(picture,dtype=np.int16)
        err=[float(np.abs(v-target).mean()) for v in a]
        if max(err)>8:raise ValueError('Rendered freeze does not match annotation')
        movement=verify_motion(video,staging,w,h,n,idx,freeze,end)
        # Move only an independently verified completed output.
        import shutil
        shutil.move(staging,output)
    return {'schema':'dc-private-reference-render-v1','sourceSha256':frame['sourceSha256'],'sourceFrame':idx,'sourceTimestamp':ts[idx],'sourceFrames':n,'fps':fps,'referenceAscentEnd':ts[end],'freezeOutputFrames':[idx,idx+freeze-1],'freezeSeconds':freeze/fps,'slowFactor':2,'outputFrames':expected,'outputSha256':sha(output),'freezeDecodedMeanErrors':err,'motionDecodedMeanErrors':movement,'previousEstimateShown':marks,'automaticAnalysis':False,'officialJudgment':None,'anatomicalDepthVerified':False,'releaseEligible':False,'audio':'omitted for reference playback'}

if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('manifest');a.add_argument('media_root');a.add_argument('frame_id');a.add_argument('ascent_end',type=float);a.add_argument('output')
    p=a.parse_args();m=Path(p.manifest);doc=json.loads(m.read_text());frames=[f for f in doc['frames'] if f['frameId']==p.frame_id]
    if len(frames)!=1:raise ValueError('Expected unique frame')
    r=build(Path(p.media_root)/frames[0]['sourceFile'],m.parent,frames[0],p.output,p.ascent_end)
    print(json.dumps(r,indent=2))
