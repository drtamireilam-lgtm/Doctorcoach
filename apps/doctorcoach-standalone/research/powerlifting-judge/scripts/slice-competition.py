"""Cut timestamped attempts from authorized LOCAL broadcast files and extract poses.

Input index: JSON rows as used by evaluate-competition.mjs. Broadcast map:
JSON object mapping video_id to a local media path. No network access or
download. Candidate timestamps are not verified start/end or official rulings.
"""
import argparse
import json
import math
from pathlib import Path
import re
import subprocess
import sys

def run(args):
    return subprocess.run(args, check=True, text=True, capture_output=True)

def duration(path):
    result = run(['ffprobe','-v','error','-show_entries','format=duration',
                  '-of','default=noprint_wrappers=1:nokey=1',str(path)])
    value = float(result.stdout.strip())
    if not math.isfinite(value) or value <= 0:
        raise ValueError('Invalid source duration')
    return value

def cut(source, output, start, length):
    run(['ffmpeg','-nostdin','-v','error','-y','-ss',str(start),'-i',
         str(source),'-t',str(length),'-map','0:v:0','-an',
         '-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p',
         '-movflags','+faststart',str(output)])
    actual = duration(output)
    if abs(actual-length)>0.5:
        raise ValueError(f'Unexpected clip duration {actual:.3f}s for {length:.3f}s')
    return actual

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('index',type=Path)
    p.add_argument('broadcast_map',type=Path)
    p.add_argument('--model',required=True,type=Path)
    p.add_argument('--out',required=True,type=Path)
    p.add_argument('--before',type=float,default=8)
    p.add_argument('--after',type=float,default=25)
    args=p.parse_args()
    if not all(math.isfinite(v) and v>=0 for v in (args.before,args.after)) or not 0<args.before+args.after<=60:
        p.error('Window must be greater than 0 and at most 60 seconds')
    rows=json.loads(args.index.read_text())
    mapping=json.loads(args.broadcast_map.read_text())
    if not isinstance(rows,list) or not isinstance(mapping,dict):
        p.error('Invalid index or map')
    seen=set()
    for r in rows:
        rid=r.get('id')
        if not isinstance(rid,str) or not re.fullmatch(r'[a-zA-Z0-9_-]{1,120}',rid) or rid in seen:
            p.error('Invalid or duplicate attempt ID')
        seen.add(rid)
    out=args.out.resolve(); out.mkdir(parents=True,exist_ok=True)
    clips=out/'clips'; traces=out/'traces'
    clips.mkdir(exist_ok=True); traces.mkdir(exist_ok=True)
    lengths={}
    result=[]
    for row in rows:
        r=dict(row); r['trace']=None
        r['clip']=None; r['clip_status']='missing-source'; r['window_verified']=False
        key=r.get('video_id')
        source=mapping.get(key)
        if not source:
            result.append(r); continue
        path=Path(source).expanduser().resolve()
        if not path.is_file():
            result.append(r); continue
        try:
            timestamp=float(r['seconds'])
            if not math.isfinite(timestamp): raise ValueError('Invalid timestamp')
            if path not in lengths: lengths[path]=duration(path)
            total=lengths[path]
            if timestamp<0 or timestamp>=total: raise ValueError('Timestamp outside source')
            # Explicit human-reviewed bounds take precedence over provisional window.
            explicit = 'start_seconds' in r and 'end_seconds' in r
            start=float(r['start_seconds']) if explicit else max(0,timestamp-args.before)
            end=float(r['end_seconds']) if explicit else min(total,timestamp+args.after)
            if not all(math.isfinite(x) for x in (start,end)) or not 0<=start<end<=total or end-start>60:
                raise ValueError('Invalid clip bounds')
            clip=clips/f'{r["id"]}.mp4'; trace=traces/f'{r["id"]}.json'
            actual=cut(path,clip,start,end-start)
            r.update(clip=str(clip),clip_status='clipped',clip_start_seconds=start,clip_end_seconds=end,clip_duration=actual)
            run([sys.executable,str(Path(__file__).with_name('extract-pose.py')),str(clip),'--model',
                 str(args.model.resolve()),'--out',str(trace),'--duration',str(min(60,end-start))])
            r.update(trace=str(trace),clip_status='processed')
        except (ValueError,KeyError,TypeError,OSError,subprocess.CalledProcessError) as e:
            r['clip_status']='error'
            r['clip_error']=str(e)[:400]
        result.append(r)
        print(r['id'],r['clip_status'],flush=True)
    manifest=out/'manifest-local.json'
    manifest.write_text(json.dumps(result,ensure_ascii=False,indent=2))
    print(json.dumps({s:sum(r['clip_status']==s for r in result) for s in ['processed','missing-source','error']}))
if __name__=='__main__':
    main()
