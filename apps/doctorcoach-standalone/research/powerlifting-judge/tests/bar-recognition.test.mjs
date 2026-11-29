import test from 'node:test';import assert from 'node:assert/strict';
import {recognitionFeatures,recognitionScore,recognizeBarProposals,addBarAnnotation} from '../src/bar-recognition.mjs';
import {BAR_MODEL} from '../src/bar-model.mjs';
function sample({positive=true,empty=false}={}){
 const w=120,h=160,x=64,y=76,r=25,a=new Uint8Array(w*h*4);
 for(let yy=0;yy<h;yy++)for(let xx=0;xx<w;xx++){
  const d=Math.hypot(xx-x,yy-y)/r;
  let c=[42,46,50];if(!empty&&d<=1)c=[20,102,195];
  if(positive&&!empty){if(d>=.9&&d<=1)c=[204,197,178];if(d<=.35)c=[215,210,205];if(d<=.16)c=[28,38,44];}
  a.set([...c,255],(yy*w+xx)*4);
 }return {a,w,h,x,y,r};
}
test('learned ranker distinguishes generated hub pattern from simple disk at known location',()=>{
 const p=sample(),n=sample({positive:false});const score=q=>recognitionScore(recognitionFeatures(q.a,q.w,q.h,q.x,q.y,q.r),BAR_MODEL);
 assert.ok(score(p)>=BAR_MODEL.threshold);assert.ok(score(n)<BAR_MODEL.threshold);
});
test('dense detector proposes generated hub without provided location',()=>{
 const p=sample();const rows=recognizeBarProposals(p.a,p.w,p.h,BAR_MODEL);
 assert.ok(rows.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<=8),JSON.stringify(rows));
});
test('empty image and malformed model inputs do not produce a seed',()=>{
 const p=sample({empty:true});assert.equal(recognizeBarProposals(p.a,p.w,p.h,BAR_MODEL).length,0);
 assert.throws(()=>recognizeBarProposals(p.a,p.w,p.h,{}));
});
test('annotation saves normalized coordinates only and replaces same frame',()=>{
 const p={session:'session-1',time:1.23,lift:'squat',visibility:'visible',x:.25,y:.5};
 let rows=addBarAnnotation([],p);assert.deepEqual(rows,[p]);
 rows=addBarAnnotation(rows,{...p,visibility:'obscured'});assert.equal(rows.length,1);assert.equal(rows[0].x,null);assert.equal(rows[0].y,null);
 assert.throws(()=>addBarAnnotation([],{...p,session:'person@example.com'}));assert.throws(()=>addBarAnnotation([],{...p,x:1.1}));
});
