import {readFile,writeFile,mkdir} from 'node:fs/promises';
const code=await Promise.all(['src/engine.mjs','src/tracker.mjs','src/bar-detection.mjs','src/bar-recognition.mjs','src/bar-model.mjs','src/bar-real-model.mjs','src/hybrid.mjs','src/dataset-choice.mjs','src/pose.mjs','src/pose-coverage.mjs','src/vbt.mjs','src/pose-motion.mjs','src/deadlift-hybrid.mjs','src/bar-coverage.mjs','src/motion.mjs','src/technique-validation.mjs','src/technique.mjs','src/technique-pilot.mjs','src/technique-intelligence.mjs','src/performance.mjs','src/biomechanics.mjs','src/validation.mjs','src/sensor.mjs','src/integration.mjs','fixtures/synthetic.mjs','src/app.mjs'].map(p=>readFile(new URL('../'+p,import.meta.url),'utf8')));
const html=await readFile(new URL('../src/index.html',import.meta.url),'utf8'),style=await readFile(new URL('../src/style.css',import.meta.url),'utf8');
// Single lexical module ensures the offline HTML needs no imports or HTTP requests.
const flat=code.map(s=>s.replace(/^import .*;$/gm,'').replace(/^export /gm,'')).join('\n');
await mkdir(new URL('../dist/',import.meta.url),{recursive:true});await writeFile(new URL('../dist/DoctorCoach-Powerlifting-Judge.html',import.meta.url),html.replace('/*__STYLE__*/',()=>style).replace('/*__SCRIPT__*/',()=>flat.replace(/<\/script/gi,'<\\/script')));
console.log('Built standalone HTML (no dependencies or external asset requests).');
