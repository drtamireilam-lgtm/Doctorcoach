import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {downloadDetailedSource} from './download-detailed.mjs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {detailedAreas} from './detailed-labels.mjs';
import {convertDetailedAtlas} from './detailed-asset.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
const cache=resolve(root,'.sites-runtime/detailed-source.glb');
await mkdir(resolve(root,'.sites-runtime'),{recursive:true});
let source;
try{
 source=await readFile(cache);
}catch(error){
 if(error.code!=='ENOENT')throw error;
 source=await downloadDetailedSource();
 await writeFile(cache,source);
}
const catalogue=JSON.parse(await readFile(resolve(root,'lib/prepared/musculoskeletal-model.json'),'utf8')).structures;
const cards=JSON.parse(await readFile(resolve(root,'lib/prepared/anatomy-learning.json'),'utf8'));
const muscleNames=JSON.parse(await readFile(resolve(root,'lib/prepared/muscles.json'),'utf8'));
for(const card of cards){
 const existing=muscleNames.find(m=>m.slug===card.slug);
 const he=existing?.name_he??({'rectus-abdominis':'הישר הבטני','internal-oblique':'האלכסוני הפנימי'}[card.slug]);
 if(he)catalogue.push({id:card.slug,learningId:card.slug,regionId:card.region,layer:'muscle',side:'both',en:existing?.name_en??card.slug.replaceAll('-',' '),he});
}
const {bytes,asset}=convertDetailedAtlas(source,catalogue);
const output=JSON.stringify(asset,null,2)+'\n';
const manifest=resolve(root,'lib/prepared/detailed-model.json');
if(process.argv.includes('--generate-manifest')){await writeFile(manifest,output);await writeFile(resolve(root,'lib/prepared/detailed-areas.json'),JSON.stringify(detailedAreas,null,2)+'\n');}
else if((await readFile(manifest,'utf8')).replaceAll('\r\n','\n')!==output)throw Error('Detailed manifest does not match the pinned source and catalogue');
await writeFile(resolve(root,'public/anatomy/detailed.glb'),bytes);
await writeFile(resolve(root,'public/anatomy/detailed-source-and-license.json'),output);
console.log(`Detailed whole-body asset verified: ${asset.structures.length} structures, ${bytes.length} bytes.`);
