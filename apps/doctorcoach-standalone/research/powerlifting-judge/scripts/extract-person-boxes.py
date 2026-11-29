"""Pinned native person detector on public local video, transient boxes only."""
import argparse,hashlib,json,pathlib,subprocess
import cv2,numpy as np,mediapipe as mp
from mediapipe.tasks.python import vision
from mediapipe.tasks.python.core.base_options import BaseOptions
ROOT=pathlib.Path(__file__).resolve().parents[1]
PIN='0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb'
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def main():
 parser=argparse.ArgumentParser();parser.add_argument('clips',type=pathlib.Path);parser.add_argument('out',type=pathlib.Path);a=parser.parse_args()
 a.out.mkdir(parents=True,exist_ok=True);path=ROOT/'local-models/efficientdet_lite0.tflite'
 if sha(path)!=PIN or mp.__version__!='0.10.32':raise ValueError('detector/runtime mismatch')
 model=vision.ObjectDetector.create_from_options(vision.ObjectDetectorOptions(base_options=BaseOptions(model_asset_path=str(path)),running_mode=vision.RunningMode.IMAGE,category_allowlist=['person'],score_threshold=.35,max_results=15))
 for f in sorted([*a.clips.glob('*.webm'),*a.clips.glob('*.mp4')]):
  info=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','json',str(f)]))['streams'][0];ow,oh=info['width'],info['height']
  scale=min(1,640/max(ow,oh));w,h=max(16,round(ow*scale/2)*2),max(16,round(oh*scale/2)*2)
  raw=subprocess.check_output(['ffmpeg','-v','error','-threads','1','-i',str(f),'-map','0:v:0','-vf',f'fps=5,scale={w}:{h},format=rgb24','-frames:v','300','-threads','1','-f','rawvideo','-'],timeout=90);stride=w*h*3
  rows=[]
  for j in range(len(raw)//stride):
   img=np.frombuffer(raw[j*stride:(j+1)*stride],np.uint8).reshape(h,w,3)
   result=model.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=img));boxes=[]
   for d in result.detections:
    b=d.bounding_box;score=max(c.score for c in d.categories)
    boxes.append({'x':b.origin_x/w,'y':b.origin_y/h,'w':b.width/w,'h':b.height/h,'score':score})
   rows.append({'t':j/5,'people':boxes})
  (a.out/(f.stem+'.json')).write_text(json.dumps({'schema':'dc-native-person-boxes-v1','videoSha256':sha(f),'detectorSha256':PIN,'runtimeVersion':mp.__version__,'width':ow,'height':oh,'samples':rows},allow_nan=False,separators=(',',':')))
  print(f.stem,len(rows),max((len(r['people']) for r in rows),default=0),flush=True)
 model.close()
if __name__=='__main__':main()
