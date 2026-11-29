"""Run actual inference on source crops, with optional quarter turns. Local raw
observations only; the JS reviewer restores image coordinates before geometry."""
import argparse,hashlib,json,pathlib,subprocess
import cv2,numpy as np,mediapipe as mp
from mediapipe.tasks.python import vision
from mediapipe.tasks.python.core.base_options import BaseOptions
ROOT=pathlib.Path(__file__).resolve().parents[1]
PIN='59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a'
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def main():
 p=argparse.ArgumentParser();p.add_argument('clips',type=pathlib.Path);p.add_argument('plans',type=pathlib.Path);p.add_argument('out',type=pathlib.Path);a=p.parse_args()
 a.out.mkdir(parents=True,exist_ok=True);path=ROOT/'local-models/pose_landmarker_lite.task'
 if sha(path)!=PIN or mp.__version__!='0.10.32':raise ValueError('model/runtime mismatch')
 model=vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(base_options=BaseOptions(model_asset_path=str(path)),running_mode=vision.RunningMode.IMAGE,num_poses=2,min_pose_detection_confidence=.6,min_pose_presence_confidence=.6))
 def detect(img,v):
  x,y,w,h=(v['crop'][k] for k in ['x','y','w','h']);ih,iw=img.shape[:2];rot=v['rotation'];max_side=v['maxSide']
  if min(x,y)<0 or min(w,h)<32 or x+w>iw or y+h>ih or rot not in [-90,0,90] or max_side!=768:raise ValueError('invalid focus crop')
  im=img[y:y+h,x:x+w]
  if rot:im=cv2.rotate(im,cv2.ROTATE_90_CLOCKWISE if rot==90 else cv2.ROTATE_90_COUNTERCLOCKWISE)
  ih,iw=im.shape[:2];s=min(1,max_side/max(iw,ih));dw,dh=max(16,round(iw*s/2)*2),max(16,round(ih*s/2)*2)
  result=model.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=cv2.resize(im,(dw,dh),interpolation=cv2.INTER_AREA)))
  return [[{'x':float(k.x),'y':float(k.y),'visibility':float(k.visibility),'presence':float(k.presence)} for k in person] for person in result.pose_landmarks]
 for f in sorted([*a.clips.glob('*.webm'),*a.clips.glob('*.mp4')]):
  plan=a.plans/(f.stem+'.json');d=json.loads(plan.read_text());w,h=d['scope']['width'],d['scope']['height'];req={round(r['t']*5):r['variants'] for r in d['requests']};rows=[]
  if req:
   proc=subprocess.Popen(['ffmpeg','-v','error','-threads','1','-i',str(f),'-map','0:v:0','-vf','fps=5,format=rgb24','-frames:v',str(max(req)+1),'-threads','1','-f','rawvideo','-'],stdout=subprocess.PIPE)
   try:
    for j in range(max(req)+1):
     data=proc.stdout.read(w*h*3)
     if len(data)!=w*h*3:raise ValueError('short frame')
     if j in req:
      im=np.frombuffer(data,np.uint8).reshape(h,w,3);rows.append({'t':j/5,'liftFocus':[{'id':v['id'],'poses':detect(im,v)} for v in req[j]]})
   finally:
    proc.stdout.close()
    if proc.wait():raise RuntimeError('decode failed')
  (a.out/(f.stem+'.json')).write_text(json.dumps({'schema':'dc-native-lift-focus-v1','videoSha256':sha(f),'planSha256':sha(plan),'modelSha256':PIN,'runtimeVersion':mp.__version__,'samples':rows},allow_nan=False,separators=(',',':')))
  print(f.stem,len(rows),flush=True)
 model.close()
if __name__=='__main__':main()
