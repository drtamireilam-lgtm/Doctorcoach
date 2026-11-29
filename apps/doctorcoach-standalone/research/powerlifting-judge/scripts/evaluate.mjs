import {writeFile} from 'node:fs/promises';
import {replay} from '../src/engine.mjs';
import {scoreCues} from '../src/scoring.mjs';
import {fixtureCases,makeTrace} from '../fixtures/synthetic.mjs';
// Windows fixed from the synthetic frame schedule, not from recorded app decisions.
const windows={Start:[.30,.55],Squat:[.30,.55],Press:[1.45,1.75],Rack:{bench:[2.65,3.05],squat:[2.25,2.65]},Down:[1.60,2.0]};
const rows=fixtureCases.map(c=>{
 const labels=c.expected.map(command=>{const [min,max]=command==='Rack'?windows.Rack[c.lift]:windows[command];return {command,min,max,status:'expected'};});
 if(c.variant==='no-contact')labels.push({command:'Press',status:'abstain'});
 if(c.variant==='missing-knee')labels.push({command:c.lift==='squat'?'Rack':'Down',status:'abstain'});
 if(c.variant==='no-lift')labels.push({command:'Down',status:'abstain'});
 const r=replay(c.lift,makeTrace(c.lift,c.variant));return {id:c.id,lift:c.lift,labels,commands:r.commands,score:scoreCues(r.events,labels)};
});
await writeFile(new URL('../docs/synthetic-evaluation.json',import.meta.url),JSON.stringify({kind:'synthetic fixtures only',rows},null,2)+'\n');
console.log(rows.map(r=>r.id+': '+JSON.stringify(r.score.counts)).join('\n'));if(rows.some(r=>!r.score.passed))process.exitCode=1;
