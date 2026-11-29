// Preserve high-recall geometry shortlist, fill only unused slots from learned proposals.
// Based on exploratory public-corpus replay; no automatic acceptance or greater confidence claim.
import {detectBarProposals} from './bar-detection.mjs';
import {recognizeRealBarProposals} from './bar-recognition.mjs';
import {BAR_REAL_MODEL} from './bar-real-model.mjs';
export function preserveGeometryShortlist(geometry,learned,{limit=5}={}){
 if(!Array.isArray(geometry)||!Array.isArray(learned)||!Number.isInteger(limit)||limit<1||limit>8)throw Error('Invalid shortlist');
 const valid=p=>p&&[p.x,p.y,p.radius,p.ratio].every(Number.isFinite)&&p.radius>=6&&p.radius<=76&&p.ratio>=.35&&p.ratio<=1;
 const rows=[];
 for(const [source,items] of [['geometry',geometry],['learned',learned]]){
  for(const p of items){if(!valid(p)||rows.some(q=>Math.hypot(p.x-q.x,p.y-q.y)<=6))continue;
   rows.push({...p,id:rows.length+1,method:source==='geometry'?'dataset-geometry':'dataset-learned',shortlistSource:source,confirmed:false});if(rows.length===limit)return rows;}
 }return rows;
}
export function detectDatasetBarProposals(rgba,w,h,{limit=5}={}){
 const geometry=detectBarProposals(rgba,w,h,{limit});
 // Do not spend time on the slower learned model when geometry already fills the shortlist.
 const candidates=preserveGeometryShortlist(geometry,[],{limit});
 if(candidates.length===limit)return candidates;
 return preserveGeometryShortlist(geometry,recognizeRealBarProposals(rgba,w,h,BAR_REAL_MODEL,{limit}),{limit});
}
