import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
// Only the isolated LAB receives the experimental analysis app and its pinned runtime.
const root=new URL('../../',import.meta.url);
const research=new URL('research/powerlifting-judge/',root);
const target=new URL('public/lab-motion/',root);
const sha=b=>createHash('sha256').update(b).digest('hex');
export async function prepareMotionLab(enabled){
 await rm(target,{recursive:true,force:true});
 if(!enabled)return;
 const {ensurePoseAssets}=await import(new URL('scripts/install-pose-assets.mjs',research));await ensurePoseAssets();
 await import(new URL('scripts/build.mjs',research));
 let html=await readFile(new URL('dist/DoctorCoach-Powerlifting-Judge.html',research),'utf8');
 html=html.replaceAll('/pose-assets/','/lab-motion/pose-assets/');
 html=html.replace('<head>','<head>\n<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\' \'unsafe-inline\' \'wasm-unsafe-eval\'; style-src \'self\' \'unsafe-inline\'; media-src blob:; img-src data: blob:; connect-src \'self\'; base-uri \'none\'; form-action \'none\'">');
 await mkdir(new URL('pose-assets/wasm/',target),{recursive:true});
 await writeFile(new URL('index.html',target),html);
 const model=await readFile(new URL('local-models/pose_landmarker_lite.task',research));
 if(sha(model)!=='59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a')throw Error('Motion model digest mismatch');
 await writeFile(new URL('pose-assets/model.task',target),model);
 const detector=await readFile(new URL('local-models/efficientdet_lite0.tflite',research));
 if(sha(detector)!=='0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb')throw Error('Person detector digest mismatch');
 await writeFile(new URL('pose-assets/person-detector.tflite',target),detector);
 const manifest=JSON.parse(await readFile(new URL('runtime-sha256.json',research),'utf8'));
 for(const f of ['vision_bundle.mjs','wasm/vision_wasm_internal.js','wasm/vision_wasm_internal.wasm','wasm/vision_wasm_nosimd_internal.js','wasm/vision_wasm_nosimd_internal.wasm']){const bytes=await readFile(new URL('local-runtime/'+f,research));if(sha(bytes)!==manifest[f])throw Error('Motion runtime digest mismatch: '+f);await writeFile(new URL('pose-assets/'+f,target),bytes);}
}
export async function cleanMotionLab(){await rm(target,{recursive:true,force:true});}
if(process.argv[1]===fileURLToPath(import.meta.url))await prepareMotionLab(process.env.DC_ISOLATED_STAGING_BUILD==='true');
