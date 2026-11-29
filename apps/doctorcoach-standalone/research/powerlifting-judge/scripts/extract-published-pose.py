"""Local CPU inference on published exercise videos for reproducible retrospective audits.
Output transient pose JSON outside the project; no frames or images exported."""
import argparse,hashlib,json,pathlib,subprocess,os,concurrent.futures
import numpy as np
import mediapipe as mp
from mediapipe.tasks.python import vision
from mediapipe.tasks.python.core.base_options import BaseOptions
ROOT=pathlib.Path(__file__).resolve().parents[1]
PIN='59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a'
MODEL=None
def init_model():
 global MODEL
 p=ROOT/'local-models/pose_landmarker_lite.task'
 if hashlib.sha256(p.read_bytes()).hexdigest()!=PIN:raise ValueError('model mismatch')
 MODEL=vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(base_options=BaseOptions(model_asset_path=str(p)),running_mode=vision.RunningMode.IMAGE,num_poses=2,min_pose_detection_confidence=.6,min_pose_presence_confidence=.6))
def extract(task):
 f,out,fps,max_side=task;f=pathlib.Path(f);out=pathlib.Path(out)
 target=out/(f.stem+'.json')
 video_hash=hashlib.sha256(f.read_bytes()).hexdigest()
 if target.exists():
  cached=json.loads(target.read_text())
  if cached.get('videoSha256')==video_hash and cached.get('runtimeVersion')==mp.__version__ and cached.get('modelSha256')==PIN and cached.get('sampleFps')==fps and cached.get('maxSide',512)==max_side:return f.name,'cached'
 info=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','json',str(f)]))['streams'][0]
 scale=min(1,max_side/max(info['width'],info['height']));w=max(16,round(info['width']*scale/2)*2);h=max(16,round(info['height']*scale/2)*2)
 raw=subprocess.check_output(['ffmpeg','-v','error','-threads','1','-i',str(f),'-map','0:v:0','-vf',f'fps={fps},scale={w}:{h},format=rgb24','-frames:v','300','-threads','1','-f','rawvideo','-'],timeout=90);stride=w*h*3
 if len(raw)%stride or not raw:raise ValueError('invalid frame decode '+f.name)
 rows=[]
 for j in range(len(raw)//stride):
  a=np.frombuffer(raw[j*stride:(j+1)*stride],dtype=np.uint8).reshape(h,w,3)
  result=MODEL.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=a))
  rows.append({'t':j/fps,'poses':[[{'x':float(k.x),'y':float(k.y),'visibility':float(k.visibility),'presence':float(k.presence)} for k in q] for q in result.pose_landmarks]})
 data={'schema':'dc-pose-samples-v1','source':'mediapipe-python-'+mp.__version__+'-image','runtimeVersion':mp.__version__,'videoSha256':video_hash,'clip':f.stem,'modelSha256':PIN,'width':w,'height':h,'sampleFps':fps,'maxSide':max_side,'samples':rows}
 target.write_text(json.dumps(data,allow_nan=False,separators=(',',':')))
 return f.name,len(rows)
if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('input',type=pathlib.Path);parser.add_argument('output',type=pathlib.Path);parser.add_argument('--fps',type=int,default=5);parser.add_argument('--workers',type=int,default=3);parser.add_argument('--max-side',type=int,default=512);a=parser.parse_args()
 if not 1<=a.fps<=10 or not 1<=a.workers<=4 or a.max_side not in (512,768):raise ValueError('input')
 a.output.mkdir(exist_ok=True,parents=True);files=sorted(a.input.glob('*.mp4'))+sorted(a.input.glob('*.webm'))
 if not files:raise ValueError('no video files')
 os.environ['OMP_NUM_THREADS']='1'
 with concurrent.futures.ProcessPoolExecutor(max_workers=a.workers,initializer=init_model) as pool:
  tasks=[pool.submit(extract,(str(f),str(a.output),a.fps,a.max_side)) for f in files]
  for i,t in enumerate(concurrent.futures.as_completed(tasks),1):
   print('POSE',i,'/',len(files),t.result(),flush=True)
