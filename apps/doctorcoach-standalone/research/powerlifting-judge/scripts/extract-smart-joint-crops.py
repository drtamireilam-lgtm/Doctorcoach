"""Evaluate selected actual video frames with two whole-body crop views.
Transient native inference only; no user data or media uploaded."""
import argparse,hashlib,json,pathlib,subprocess
import cv2
import numpy as np
import mediapipe as mp
from mediapipe.tasks.python import vision
from mediapipe.tasks.python.core.base_options import BaseOptions
ROOT=pathlib.Path(__file__).resolve().parents[1]
PIN='59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a'
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def main():
 parser=argparse.ArgumentParser();parser.add_argument('clips',type=pathlib.Path);parser.add_argument('plans',type=pathlib.Path);parser.add_argument('out',type=pathlib.Path);a=parser.parse_args()
 a.out.mkdir(parents=True,exist_ok=True)
 model_path=ROOT/'local-models/pose_landmarker_lite.task'
 if digest(model_path)!=PIN or mp.__version__!='0.10.32':raise ValueError('model/runtime mismatch')
 model=vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(base_options=BaseOptions(model_asset_path=str(model_path)),running_mode=vision.RunningMode.IMAGE,num_poses=2,min_pose_detection_confidence=.6,min_pose_presence_confidence=.6))
 for plan_file in sorted(a.plans.glob('*.json')):
  p=json.loads(plan_file.read_text());f=a.clips/(plan_file.stem+'.webm')
  if p['schema']!='dc-smart-joint-plan-v1' or len(p['requests'])>100:raise ValueError('bad plan')
  info=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','json',str(f)]))['streams'][0]
  w,h=info['width'],info['height']
  if (w,h)!=(p['width'],p['height']):raise ValueError('source geometry mismatch')
  requests={}
  for r in p['requests']:
   j=round(r['at']*10)
   if abs(j/10-r['at'])>.001 or j in requests:raise ValueError('non-grid or duplicate request')
   requests[j]=r
  rows=[]
  if requests:
   proc=subprocess.Popen(['ffmpeg','-v','error','-threads','1','-i',str(f),'-map','0:v:0','-vf','fps=10,format=rgb24','-frames:v',str(max(requests)+1),'-threads','1','-f','rawvideo','-'],stdout=subprocess.PIPE)
   try:
    for i in range(max(requests)+1):
     data=proc.stdout.read(w*h*3)
     if len(data)!=w*h*3:raise ValueError('missing requested video frame')
     if i not in requests:continue
     frame=np.frombuffer(data,np.uint8).reshape(h,w,3);r=requests[i]
     for v in r['variants']:
      c=v['crop'];x,y,cw,ch=c['x'],c['y'],c['w'],c['h']
      if not all(isinstance(n,int) for n in (x,y,cw,ch)) or min(x,y)<0 or min(cw,ch)<16 or x+cw>w or y+ch>h:raise ValueError('invalid crop')
      crop=frame[y:y+ch,x:x+cw];scale=min(1,v['maxSide']/max(cw,ch));dw,dh=max(16,round(cw*scale/2)*2),max(16,round(ch*scale/2)*2)
      image=cv2.resize(crop,(dw,dh),interpolation=cv2.INTER_AREA)
      result=model.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=image))
      rows.append({'id':r['id'],'variant':v['id'],'t':i/10,'poses':[[{'x':float(k.x),'y':float(k.y),'visibility':float(k.visibility),'presence':float(k.presence)} for k in person] for person in result.pose_landmarks]})
   finally:
    proc.stdout.close()
    if proc.wait():raise RuntimeError('decode failed')
  out={'schema':'dc-smart-joint-crop-observations-v1','videoSha256':digest(f),'planSha256':digest(plan_file),'modelSha256':PIN,'runtimeVersion':mp.__version__,'results':rows}
  (a.out/plan_file.name).write_text(json.dumps(out,allow_nan=False,separators=(',',':')))
  print(plan_file.stem,len(rows),flush=True)
 model.close()
if __name__=='__main__':main()
