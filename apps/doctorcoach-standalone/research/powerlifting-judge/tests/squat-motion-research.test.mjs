import test from 'node:test';
import assert from 'node:assert/strict';
import {researchSquatMotion} from '../scripts/squat-motion-research.mjs';
const dims={width:500,height:500};
function sample(t,angle,y,status='measured'){
 const points=Array(33).fill(null);
 for(const [i,x,py] of [[11,.4,y-.22],[23,.4,y],[25,.5,.75],[27,.5,.95]])points[i]={x,y:py,visibility:1};
 return {t,points,status,personCount:status==='ambiguous'?2:1,angles:{leftKnee:angle,leftHip:angle}};
}
const trace=[sample(0,175,.4),sample(.2,173,.41),sample(.4,140,.47),sample(.6,90,.58),sample(.8,120,.53),sample(1,160,.43),sample(1.2,174,.4)];
test('research motion detects observed descent and return without issuing a ruling',()=>{
 const r=researchSquatMotion(trace,dims);assert.equal(r.events.length,1);assert.equal(r.events[0].officialJudgment,null);
 assert.equal(r.events[0].bottomAt,.6);
});
test('research motion does not bridge a long gap or infer missing body points',()=>{
 assert.equal(researchSquatMotion(trace.map((s,i)=>({...s,t:s.t+(i>=3?1:0)})),dims).events.length,0);
 assert.equal(researchSquatMotion(trace.map(s=>({...s,status:'ambiguous',personCount:2})),dims).events.length,0);
});
test('full motion requires both angle and relative hip displacement',()=>{
 assert.equal(researchSquatMotion(trace.map(s=>sample(s.t,s.angles.leftKnee,.4)),dims).events.length,0);
});
