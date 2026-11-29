// Public, pinned MediaPipe assets. No user data, authentication or remote uploads.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
const root=new URL('../',import.meta.url);
const digest=b=>createHash('sha256').update(b).digest('hex');
const expectedModel='59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a';
const expectedPerson='0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb';
const expectedArchive='343736570f433c0100ffc360dbe70f09cc502a5fc573f5cd95954692edc9cfde';
const files=JSON.parse(await readFile(new URL('runtime-sha256.json',root),'utf8'));
async function matches(rel,sha){try{return digest(await readFile(new URL(rel,root)))===sha;}catch{return false;}}
async function pinnedDownload(url,expected,limit){
 const response=await fetch(url,{signal:AbortSignal.timeout(120000)});
 if(!response.ok||!response.body)throw Error('Pinned motion asset download failed: '+response.status);
 const parts=[];let size=0;for await(const chunk of response.body){size+=chunk.length;if(size>limit)throw Error('Motion asset exceeds size limit');parts.push(chunk);}
 const bytes=Buffer.concat(parts);if(digest(bytes)!==expected)throw Error('Motion asset SHA-256 mismatch');return bytes;
}
// TAR extraction only reads an exact allowlist of regular members. No filesystem paths from the archive.
export function selectTarMembers(tar,wanted){
 const result=new Map(),names=new Set(wanted);
 for(let off=0;off+512<=tar.length;){
  const header=tar.subarray(off,off+512);if(header.every(b=>b===0))break;
  const str=(start,len)=>header.subarray(start,start+len).toString('utf8').replace(/\0.*$/s,'').trim();
  const size=parseInt(str(124,12),8);if(!Number.isSafeInteger(size)||size<0||off+512+size>tar.length)throw Error('Invalid motion runtime archive');
  const name=str(0,100),prefix=str(345,155),full=prefix?prefix+'/'+name:name;
  if(names.has(full)){if(result.has(full)||!['','0'].includes(str(156,1)))throw Error('Unexpected motion runtime member');result.set(full,tar.subarray(off+512,off+512+size));}
  off+=512+Math.ceil(size/512)*512;
 }
 if(result.size!==names.size)throw Error('Missing pinned motion runtime member');return result;
}
export async function ensurePoseAssets(){
 if(!await matches('local-models/pose_landmarker_lite.task',expectedModel)){
  const bytes=await pinnedDownload('https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',expectedModel,10_000_000);
  await mkdir(new URL('local-models/',root),{recursive:true});await writeFile(new URL('local-models/pose_landmarker_lite.task',root),bytes);
 }
 if(!await matches('local-models/efficientdet_lite0.tflite',expectedPerson)){
  const bytes=await pinnedDownload('https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite',expectedPerson,10_000_000);
  await mkdir(new URL('local-models/',root),{recursive:true});await writeFile(new URL('local-models/efficientdet_lite0.tflite',root),bytes);
 }
 if((await Promise.all(Object.entries(files).map(([f,h])=>matches('local-runtime/'+f,h)))).every(Boolean))return;
 const archive=await pinnedDownload('https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.21.tgz',expectedArchive,20_000_000);
 const members=selectTarMembers(gunzipSync(archive,{maxOutputLength:50_000_000}),Object.keys(files).map(f=>'package/'+f));
 for(const [f,h] of Object.entries(files)){const bytes=members.get('package/'+f);if(digest(bytes)!==h)throw Error('Motion runtime file digest mismatch: '+f);const path=new URL('local-runtime/'+f,root);await mkdir(new URL('./',path),{recursive:true});await writeFile(path,bytes);}
}
