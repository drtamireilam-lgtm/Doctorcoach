"""Compare pinned MediaPipe observations to an external published frame-indexed table.
No raw media, labels by participant, filenames, landmarks or per-frame data are exported.
CSV angle definitions and annotation provenance are not independently established.
Requires numpy, mediapipe, ffmpeg/ffprobe, and the pinned model asset.
"""
import argparse,csv,json,math,hashlib,pathlib,subprocess,concurrent.futures,statistics,os
import numpy as np
import mediapipe as mp
from mediapipe.tasks.python import vision
from mediapipe.tasks.python.core.base_options import BaseOptions
PIN='59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a'
MODEL=None
CHANNELS=('leftKnee','rightKnee','leftHip','rightHip','torsoLean')
def init(model):
 global MODEL
 p=pathlib.Path(model)
 if hashlib.sha256(p.read_bytes()).hexdigest()!=PIN:raise ValueError('model digest mismatch')
 MODEL=vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(base_options=BaseOptions(model_asset_path=str(p)),running_mode=vision.RunningMode.IMAGE,num_poses=2,min_pose_detection_confidence=.6,min_pose_presence_confidence=.6))
def angles(poses,w,h):
 if len(poses)!=1 or len(poses[0])!=33:return {}
 p=[np.array([x.x*w,x.y*h]) if 0<=x.x<=1 and 0<=x.y<=1 and .65<=x.visibility<=1 and (x.presence is None or .65<=x.presence<=1) else None for x in poses[0]]
 def angle(i,j,k):
  if any(p[q] is None for q in (i,j,k)):return None
  a,b=p[i]-p[j],p[k]-p[j];na,nb=np.linalg.norm(a),np.linalg.norm(b)
  if min(na,nb)<min(w,h)*.025:return None
  return round(math.degrees(math.acos(float(np.clip(np.dot(a,b)/(na*nb),-1,1)))),1)
 out={k:angle(*ids) for k,ids in {'leftKnee':(23,25,27),'rightKnee':(24,26,28),'leftHip':(11,23,25),'rightHip':(12,24,26)}.items()}
 if all(p[i] is not None for i in (11,12,23,24)):
  d=(p[11]+p[12]-p[23]-p[24])/2
  if np.linalg.norm(d)>=min(w,h)*.025:out['torsoLean']=round(math.degrees(math.atan2(abs(d[0]),abs(d[1]))),1)
 return {k:v for k,v in out.items() if v is not None}
def extract(task):
 file,rows=task;f=pathlib.Path(file)
 info=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_streams','-show_frames','-show_entries','stream=width,height,avg_frame_rate:frame=best_effort_timestamp_time','-of','json',str(f)]));stream=info['streams'][0];pts=[float(a['best_effort_timestamp_time']) for a in info['frames']]
 if len(pts)!=len(rows) or [int(r['Frame']) for r in rows]!=list(range(1,len(pts)+1)) or any(b<=a for a,b in zip(pts,pts[1:])):return {'skipped':True}
 numerator,denominator=map(int,stream['avg_frame_rate'].split('/'));fps=numerator/denominator;stride=max(1,round(fps/5));indices=list(range(0,len(pts),stride))
 scale=min(1,512/max(stream['width'],stream['height']));w=max(16,round(stream['width']*scale/2)*2);h=max(16,round(stream['height']*scale/2)*2)
 raw=subprocess.check_output(['ffmpeg','-v','error','-threads','1','-i',str(f),'-map','0:v:0','-vf',f'select=not(mod(n\\,{stride})),scale={w}:{h},format=rgb24','-fps_mode','vfr','-threads','1','-f','rawvideo','-'],timeout=90);framebytes=w*h*3
 if len(raw)!=len(indices)*framebytes:return {'skipped':True}
 errors={k:[] for k in CHANNELS};requested={k:0 for k in CHANNELS};cols={'leftKnee':'Sudut_Lutut','rightKnee':'Sudut_Lutut','leftHip':'Sudut_Pinggul','rightHip':'Sudut_Pinggul','torsoLean':'Sudut_Punggung_Vertikal'}
 sample_angles=[]; sample_refs=[]
 for j,i in enumerate(indices):
  a=np.frombuffer(raw[j*framebytes:(j+1)*framebytes],dtype=np.uint8).reshape(h,w,3);p=angles(MODEL.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=a)).pose_landmarks,w,h)
  sample_angles.append(p);reference={}
  for k,c in cols.items():
   try:r=float(rows[i][c].replace(',','.'))
   except (ValueError,AttributeError):continue
   if not math.isfinite(r) or not 0<=r<=(90 if k=='torsoLean' else 180):continue
   requested[k]+=1;reference[k]=r
   if k in p:errors[k].append(p[k]-r)
  sample_refs.append(reference)
 temporal={k:{'raw':[],'median':[]} for k in CHANNELS}
 for j in range(1,len(indices)-1):
  if max(pts[indices[j]]-pts[indices[j-1]],pts[indices[j+1]]-pts[indices[j]])>.25+1e-9:continue
  for k in CHANNELS:
   if k not in sample_refs[j] or any(k not in sample_angles[z] for z in (j-1,j,j+1)):continue
   v=[sample_angles[z][k] for z in (j-1,j,j+1)]
   if max(v)-min(v)>25:continue
   target=sample_refs[j][k];temporal[k]['raw'].append(v[1]-target);temporal[k]['median'].append(statistics.median(v)-target)
 return {'temporal':temporal,'skipped':False,'samples':len(indices),'errors':errors,'requested':requested,'split':rows[0]['Split'] if all(r['Split']==rows[0]['Split'] for r in rows) else 'mixed'}
def summary(results):
 out={'clips':len(results),'sampledOriginalFrames':sum(r['samples'] for r in results),'channels':{},'temporalOnIdenticalFrames':{}}
 for k in CHANNELS:
  e=[x for r in results for x in r['errors'][k]];n=len(e);out['channels'][k]={'referenceFrames':sum(r['requested'][k] for r in results),'matched':n,'maeDegrees':round(statistics.mean(map(abs,e)),2) if n else None,'rmseDegrees':round(math.sqrt(statistics.mean(x*x for x in e)),2) if n else None,'signedMeanDifferenceDegrees':round(statistics.mean(e),2) if n else None}
  raw=[x for r in results for x in r['temporal'][k]['raw']];med=[x for r in results for x in r['temporal'][k]['median']];out['temporalOnIdenticalFrames'][k]={'matched':len(raw),'rawMaeDegrees':round(statistics.mean(map(abs,raw)),2) if raw else None,'medianMaeDegrees':round(statistics.mean(map(abs,med)),2) if med else None}
 return out
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('videos',type=pathlib.Path);p.add_argument('csv',type=pathlib.Path);p.add_argument('model',type=pathlib.Path);p.add_argument('output',type=pathlib.Path);a=p.parse_args();by={}
 with a.csv.open() as f:
  for row in csv.DictReader(f,delimiter=';'):by.setdefault(row['Video'],[]).append(row)
 files=sorted(a.videos.glob('*.mp4'));tasks=[(str(f),by.get(f.name,[])) for f in files];os.environ['OMP_NUM_THREADS']='1'
 with concurrent.futures.ProcessPoolExecutor(max_workers=3,initializer=init,initargs=(str(a.model),)) as pool:
  results=list(pool.map(extract,tasks))
 valid=[r for r in results if not r['skipped']];out={'schema':'dc-external-angle-table-audit-v2','modelSha256':PIN,'clipsSelected':len(tasks),'skippedFrameAlignment':len(tasks)-len(valid),'all':summary(valid),'byPublishedSplit':{k:summary([r for r in valid if r['split']==k]) for k in sorted({r['split'] for r in valid})},'limitations':['Exact decoded original frame indices matched published 1-based rows only where counts and sequences agree; CSV index convention is inferred, not independently confirmed.','External table angle definitions, side, annotation method and validity are unknown. Left and right compared separately, not selected by smaller error.','Descriptive disagreement only, not independent ground truth or lockout/technique classification.','Selected development sample, not a blinded test; model not retrained.','Temporal comparison uses the same three-neighbor angle values, no missing samples, gap <= 0.25 s, angle range <=25 degrees and identical eligible frames. App additionally requires same-side position/torso continuity within an event; angle-table comparison is descriptive, not event accuracy.']};a.output.write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out,indent=2))
