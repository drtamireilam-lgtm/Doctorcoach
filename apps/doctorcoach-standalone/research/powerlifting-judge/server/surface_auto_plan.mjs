// Automatic, local timing intake. No model, images or network upload here.
import {scanAutomaticSurfacePlan,inspectVideo} from './analyze.mjs';
import {readFile} from 'node:fs/promises';
import {basename} from 'node:path';
import {createHash} from 'node:crypto';
const [file]=process.argv.slice(2);
if(!file||process.argv.length!==3)throw Error('Usage: surface_auto_plan.mjs LOCAL_VIDEO');
const v=await inspectVideo(file),hash=async()=>createHash('sha256').update(await readFile(v.path)).digest('hex'),before=await hash();
const result=await scanAutomaticSurfacePlan(v);
if(await hash()!==before)throw Error('Source changed during timing scan');
console.log(JSON.stringify({name:basename(v.path),sha256:before,width:v.width,height:v.height,duration:v.duration,...result,anatomicalDepthVerified:false,officialJudgment:null,releaseEligible:false}));
