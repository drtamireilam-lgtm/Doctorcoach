import test from 'node:test';
import assert from 'node:assert/strict';
import {assessDeadliftShoulder,observeDeadliftReturn} from '../src/deadlift-review.mjs';
import {simpleReviewRows,simpleRepVerdict} from '../src/simple-review.mjs';
const marks=(x)=>({bar:{x:.5,y:.65},deltoid:{x,y:.3}});
const evidence={facing:'right',finish:true,sideLevel:true,visible:true};
test('deltoid vs vertical bar projection follows facing direction and evidence',()=>{
 assert.equal(assessDeadliftShoulder(marks(.45),evidence).state,'pass');
 assert.equal(assessDeadliftShoulder(marks(.55),evidence).state,'fail');
 assert.equal(assessDeadliftShoulder(marks(.55),{...evidence,facing:'left'}).state,'pass');
 assert.equal(assessDeadliftShoulder(marks(.5),evidence).state,'unknown');
 for(const key of ['finish','sideLevel','visible'])assert.equal(assessDeadliftShoulder(marks(.4),{...evidence,[key]:false}).state,'unknown');
 assert.equal(assessDeadliftShoulder(marks(.4),{...evidence,facing:'unknown'}).state,'unknown');
});
test('deadlift white requires verified shoulders and control, not a pose estimate',()=>{
 const manual={knees:'pass',hips:'pass',control:'pass'};
 assert.equal(simpleRepVerdict('deadlift',simpleReviewRows('deadlift',{manual}),{allChecked:true}).light,'pending');
 const shoulder=assessDeadliftShoulder(marks(.45),evidence);
 assert.equal(simpleRepVerdict('deadlift',simpleReviewRows('deadlift',{manual,deadliftShoulder:shoulder}),{allChecked:true}).light,'white');
 assert.deepEqual(simpleRepVerdict('deadlift',simpleReviewRows('deadlift',{manual,deadliftShoulder:assessDeadliftShoulder(marks(.55),evidence)}),{allChecked:true}).reasons,[{key:'shoulders',color:'red'}]);
});
const c={kind:'pose-ascent-candidate',bottomAt:0,ascentEnd:1};
const trace=[.7,.61,.5,.4,.32,.3,.3,.31,.33,.4,.52,.65,.7].map((barY,i)=>({t:i*.2,barY,tracked:true,metricEligible:true}));
test('observed lowering reports time only, refuses interrupted or unbracketed evidence',()=>{
 const r=observeDeadliftReturn(trace,c);assert.equal(r.status,'observed');assert.equal(r.officialJudgment,null);assert.ok(r.duration>0);
 assert.equal(observeDeadliftReturn(trace.map((x,i)=>i===8?{...x,metricEligible:false}:x),c).status,'unknown');
 assert.equal(observeDeadliftReturn(trace.filter((_,i)=>i!==8),c).status,'unknown');
 assert.equal(observeDeadliftReturn(trace.slice(0,7),c).status,'unknown');
 assert.equal(observeDeadliftReturn(trace.map(x=>({...x,barY:.5})),c).status,'unknown');
});
