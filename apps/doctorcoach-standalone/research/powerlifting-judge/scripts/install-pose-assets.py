"""Fetch pinned official public assets, verify byte hashes, never contact athlete data."""
import urllib.request, pathlib, tarfile, io, hashlib
root=pathlib.Path(__file__).resolve().parents[1]
def get(url,expected,limit):
 with urllib.request.urlopen(url,timeout=60) as response: data=response.read(limit+1)
 if len(data)>limit or hashlib.sha256(data).hexdigest()!=expected:raise RuntimeError('Asset integrity mismatch')
 return data
model=get('https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task','59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a',10_000_000)
sdk=get('https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.21.tgz','343736570f433c0100ffc360dbe70f09cc502a5fc573f5cd95954692edc9cfde',20_000_000)
model_dir=root/'local-models';model_dir.mkdir(exist_ok=True);(model_dir/'pose_landmarker_lite.task').write_bytes(model)
person=get('https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite','0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb',10_000_000)
(model_dir/'efficientdet_lite0.tflite').write_bytes(person)
runtime=root/'local-runtime';runtime.mkdir(exist_ok=True)
allowed=['vision_bundle.mjs','README.md','package.json','wasm/vision_wasm_internal.js','wasm/vision_wasm_internal.wasm','wasm/vision_wasm_nosimd_internal.js','wasm/vision_wasm_nosimd_internal.wasm']
with tarfile.open(fileobj=io.BytesIO(sdk),mode='r:gz') as tf:
 for rel in allowed:
  data=tf.extractfile('package/'+rel).read();dest=runtime/rel;dest.parent.mkdir(exist_ok=True,parents=True);dest.write_bytes(data)
print('Verified model and SDK installed.')
