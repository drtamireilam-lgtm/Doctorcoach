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
 // The hosted Judge keeps its own local analysis UI but offers a clear return
 // to the main app. Offline exports are not changed by this decoration.
 html=html.replace('<div class="brand"><span class="brandmark">DC</span><div><b>DoctorCoach</b><small>POWERLIFTING LAB</small></div></div>','<a id="doctorcoach-home" class="brand" href="/?lang=he#home" aria-label="DoctorCoach — חזרה לדף הבית" style="color:inherit;text-decoration:none;min-height:44px"><span class="brandmark">DC</span><div><b>DoctorCoach</b><small>POWERLIFTING LAB</small></div></a>');
 if(!html.includes('id="doctorcoach-home"'))throw Error('Judge return-home link could not be installed');
 html=html.replace('</body>', '<script>document.addEventListener("DOMContentLoaded",()=>{const link=document.getElementById("doctorcoach-home");const sync=()=>{const en=document.documentElement.lang==="en";link.href="/?lang="+(en?"en":"he")+"#home";link.setAttribute("aria-label",en?"DoctorCoach — back to home":"DoctorCoach — חזרה לדף הבית")};if(new URLSearchParams(location.search).get("lang")==="en"&&document.documentElement.lang!=="en")document.getElementById("language").click();sync();new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]})});</script></body>');
 html=html.replace('<head>','<head>\n<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\' \'unsafe-inline\' \'wasm-unsafe-eval\'; style-src \'self\' \'unsafe-inline\'; media-src blob:; img-src data: blob:; connect-src \'self\'; base-uri \'none\'; form-action \'none\'">');
 await mkdir(new URL('pose-assets/wasm/',target),{recursive:true});
 await writeFile(new URL('index.html',target),html);
 const model=await readFile(new URL('local-models/pose_landmarker_lite.task',research));
 if(sha(model)!=='59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a')throw Error('Motion model digest mismatch');
 await writeFile(new URL('pose-assets/model.task',target),model);
 const manifest=JSON.parse(await readFile(new URL('runtime-sha256.json',research),'utf8'));
 for(const f of ['vision_bundle.mjs','wasm/vision_wasm_internal.js','wasm/vision_wasm_internal.wasm','wasm/vision_wasm_nosimd_internal.js','wasm/vision_wasm_nosimd_internal.wasm']){const bytes=await readFile(new URL('local-runtime/'+f,research));if(sha(bytes)!==manifest[f])throw Error('Motion runtime digest mismatch: '+f);await writeFile(new URL('pose-assets/'+f,target),bytes);}
}
export async function cleanMotionLab(){await rm(target,{recursive:true,force:true});}
if(process.argv[1]===fileURLToPath(import.meta.url))await prepareMotionLab(process.env.DC_ISOLATED_STAGING_BUILD==='true');
