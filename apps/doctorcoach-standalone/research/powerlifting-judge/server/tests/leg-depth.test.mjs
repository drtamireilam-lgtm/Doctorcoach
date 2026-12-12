import test from 'node:test';
import assert from 'node:assert/strict';
import {trackLowerLimbs} from '../leg-track.mjs';
import {findLegCheckpoint} from '../leg-checkpoint.mjs';
const hist=i=>Array.from({length:64},(_,k)=>i===k?1:0);
function person(y,x=.5,colour=1,view='full',occluded=false){
 const p=Array.from({length:33},()=>({x:0,y:0,visibility:0}));
 for(const [i,dx,dy] of [[11,-.04,0],[12,.04,0],[23,-.035,.19],[24,.035,.19],[25,-.04,.27],[26,.06,.27],[13,-.09,.045],[14,.09,.045],[15,-.13,-.02],[16,.13,-.02]])p[i]={x:x+dx,y:y+dy,visibility:.98};
 const d=Math.max(0,(y-.32)/.10);
 for(const [i,dx] of [[25,-.04],[26,.06]])p[i]={x:x+dx+.12*d,y:.66+.01*d,visibility:.98};
 for(const [i,dx] of [[27,-.05],[28,.055]])p[i]={x:x+dx,y:.85,visibility:.98};
 if(occluded)for(const i of [11,12,13,14,15,16])p[i].visibility=.1;
 const appearance={thigh:hist(colour),shin:hist(colour)};
 return {view,landmarks:p,garment:occluded?null:hist(colour),legAppearance:{left:appearance,right:appearance}};
}
function fixture(){
 const trace=[],rows=[];
 for(let i=0;i<16;i++){const t=i/5,y=.3+.10*Math.max(0,1-Math.abs(t-1.6)/.8);
  trace.push({t,y,segment:0,pair:{a:{x:.2,y},b:{x:.8,y},y}});
  rows.push({t,observations:[person(y+.02,.5,1,'full',i===8),person(y+.02,.5,1,'crop',i===8)]});
 }
 return {trace,rows,bounds:{descentStart:.8,bottomAt:1.6}};
}
const run=f=>trackLowerLimbs(f.rows,f.trace,f.bounds,{width:512,height:910});
test('leg may remain a provisional same-side observation when torso is missing',()=>{
 const f=fixture(),r=run(f);assert.ok(r.seedAt!==null);assert.equal(r.sides.left.bottom.t,1.6);assert.equal(r.sides.left.bottom.anatomicalDepthVerified,false);
});
test('single view or inconsistent clothing at checkpoint abstains',()=>{
 const f=fixture();f.rows[8].observations.splice(1);
 assert.equal(run(f).sides.left.bottom,null);
 const g=fixture();g.rows[8].observations=[person(.42,.5,9,'full',true),person(.42,.5,9,'crop',true)];
 assert.equal(run(g).sides.left.bottom,null);
});
test('no pre-descent body anchor cannot be replaced by a leg-only guess',()=>{
 const f=fixture();for(let i=0;i<5;i++)f.rows[i].observations=[];
 assert.equal(run(f).reason,'no-pre-descent-body-lock');
});
function motion(){return Array.from({length:43},(_,i)=>{const t=1.3+i/30,d=Math.abs(t-2);return {t,status:'candidate',hip:{x:.4,y:.63-.15*d},knee:{x:.6,y:.65},ankle:{x:.5,y:.83},flexion:70+60*d};});}
test('fine reversal can select an actual model-centre frame, never legal anatomy',()=>{
 const a=motion(),r=findLegCheckpoint(a,2);assert.equal(r.status,'provisional-model-checkpoint');assert.ok(Math.abs(r.checkpoint.t-2)<.05);assert.equal(r.anatomicalDepthVerified,false);assert.equal(r.officialJudgment,null);
});
test('missing fine observation or unsynchronised signal withholds the checkpoint',()=>{
 const a=motion();a[21]={t:a[21].t,status:'missing'};assert.equal(findLegCheckpoint(a,2).checkpoint,null);
 const b=motion();for(const x of b)x.hip.y=.63-.15*Math.abs(x.t-2.29);
 assert.equal(findLegCheckpoint(b,2).checkpoint,null);
});
import {compareSurface} from '../surface-reference-audit.mjs';
test('surface audit rejects different source and model-centre proxy results',()=>{
 const ref={reference:{sourceSha256:'abcd',bottomAt:2,estimatedHipCreasePx:[30,50],estimatedUpperKneePx:[60,48],independent:false}};
 assert.equal(compareSurface(ref,null,'other',{width:100,height:100}).referenceBound,false);
 const r=compareSurface(ref,{sourceSha256:'abcd',timestamp:2,hipCreasePx:[30,50],topOfKneePx:[60,48],anatomicalDepthVerified:false},'abcd',{width:100,height:100});
 assert.equal(r.surfaceCompared,false);assert.equal(r.releaseEligible,false);
});
