"""Native public-video scope inference: actual selected region and full-frame
observations are separate, and transient scene signatures are never exported."""
import argparse,hashlib,json,pathlib,subprocess,math
import cv2
import numpy as np
import mediapipe as mp
from mediapipe.tasks.python import vision
from mediapipe.tasks.python.core.base_options import BaseOptions
ROOT=pathlib.Path(__file__).resolve().parents[1]
PIN='59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a'
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def main():
 parser=argparse.ArgumentParser();parser.add_argument('clips',type=pathlib.Path);parser.add_argument('regions',type=pathlib.Path);parser.add_argument('out',type=pathlib.Path);a=parser.parse_args()
 a.out.mkdir(parents=True,exist_ok=True);path=ROOT/'local-models/pose_landmarker_lite.task'
 if sha(path)!=PIN or mp.__version__!='0.10.32':raise ValueError('model/runtime mismatch')
 model=vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(base_options=BaseOptions(model_asset_path=str(path)),running_mode=vision.RunningMode.IMAGE,num_poses=2,min_pose_detection_confidence=.6,min_pose_presence_confidence=.6))
 for name,c in json.loads(a.regions.read_text()).items():
  f=a.clips/(name+'.'+c['extension']);info=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','json',str(f)]))['streams'][0];w,h=info['width'],info['height']
  x=math.floor(min(c['a']['x'],c['b']['x'])*w);y=math.floor(min(c['a']['y'],c['b']['y'])*h);cw=math.ceil(max(c['a']['x'],c['b']['x'])*w)-x;ch=math.ceil(max(c['a']['y'],c['b']['y'])*h)-y
  if min(x,y)<0 or x+cw>w or y+ch>h or min(cw,ch)<32:raise ValueError('bad scope')
  proc=subprocess.Popen(['ffmpeg','-v','error','-threads','1','-i',str(f),'-map','0:v:0','-vf','fps=5,format=rgb24','-frames:v','300','-threads','1','-f','rawvideo','-'],stdout=subprocess.PIPE)
  def detect(img,max_side):
   ih,iw=img.shape[:2];s=min(1,max_side/max(iw,ih));dw,dh=max(16,round(iw*s/2)*2),max(16,round(ih*s/2)*2)
   result=model.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=cv2.resize(img,(dw,dh),interpolation=cv2.INTER_AREA)))
   return [[{'x':float(k.x),'y':float(k.y),'visibility':float(k.visibility),'presence':float(k.presence)} for k in person] for person in result.pose_landmarks]
  rows=[]
  try:
   for j in range(300):
    data=proc.stdout.read(w*h*3)
    if not data:break
    if len(data)!=w*h*3:raise ValueError('short frame')
    img=np.frombuffer(data,np.uint8).reshape(h,w,3)
    thumb=cv2.cvtColor(cv2.resize(img,(32,18),interpolation=cv2.INTER_AREA),cv2.COLOR_RGB2RGBA)
    rows.append({'t':j/5,'fullPoses':detect(img,512),'cropPoses':detect(img[y:y+ch,x:x+cw],640),'signatureBytes':thumb.reshape(-1).tolist()})
  finally:
   proc.stdout.close()
   if proc.wait():raise RuntimeError('decode failed')
  (a.out/(name+'.json')).write_text(json.dumps({'schema':'dc-native-scope-observations-v1','videoSha256':sha(f),'modelSha256':PIN,'runtimeVersion':mp.__version__,'width':w,'height':h,'crop':{'x':x,'y':y,'w':cw,'h':ch},'samples':rows},allow_nan=False,separators=(',',':')))
  print(name,len(rows),flush=True)
 model.close()
if __name__=='__main__':main()
