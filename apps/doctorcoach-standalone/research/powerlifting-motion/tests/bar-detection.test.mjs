import test from 'node:test';import assert from 'node:assert/strict';
import {detectBarProposals,barPoseContext} from '../src/bar-detection.mjs';
function plateImage(w,h,plates,{occlusion=false}={}){
 const a=new Uint8Array(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){
 let c=[36,42,46];for(const p of plates){const d=Math.hypot((x-p.x)/(p.ratio??1),y-p.y);if(d<=p.r)c=p.color;if(d<=p.r*.30)c=[200,205,210];if(d<=p.r*.15)c=[48,55,59];}
 if(occlusion&&x<65&&x>48&&y>40&&y<90)c=[36,42,46];
 a.set([...c,255],(y*w+x)*4);
 }return a;
}
for(const [name,color,r,ratio] of [['red',[205,38,44],24,1],['blue',[41,114,210],17,1],['silver',[165,170,177],30,.8],['black',[5,7,9],26,1]]){
 test('geometric locator proposes '+name+' plate centre',()=>{const p=detectBarProposals(plateImage(140,180,[{x:65,y:70,r,ratio,color}]),140,180);assert.ok(p.some(q=>Math.hypot(q.x-65,q.y-70)<=5),JSON.stringify(p));});
}
test('uniform image yields no proposals',()=>assert.equal(detectBarProposals(plateImage(140,180,[]),140,180).length,0));
test('multiple plates retained as proposals rather than implicit choice',()=>{const p=detectBarProposals(plateImage(140,180,[{x:35,y:55,r:21,color:[190,60,30]},{x:100,y:120,r:25,color:[30,90,220]}]),140,180);for(const [x,y] of [[35,55],[100,120]])assert.ok(p.some(q=>Math.hypot(q.x-x,q.y-y)<=5));});
test('pose context is time-bound, same-video, and excludes ambiguity',()=>{const points=Array(33).fill(null);points[15]={x:.5,y:.5};const p={x:50,y:60};const cfg={time:1,width:100,height:120,sameVideo:true};const s=[{t:1,status:'measured',points}];assert.deepEqual(barPoseContext(p,s,cfg).wristDistanceImageHeights,[0,null]);assert.equal(barPoseContext(p,s,{...cfg,sameVideo:false}),null);assert.equal(barPoseContext(p,s,{...cfg,time:2}),null);assert.equal(barPoseContext(p,[{...s[0],status:'ambiguous'}],cfg),null);});
test('partially obscured plate can still be proposed without assuming identity',()=>{const p=detectBarProposals(plateImage(140,180,[{x:65,y:70,r:27,color:[180,70,40]}],{occlusion:true}),140,180);assert.ok(p.some(q=>Math.hypot(q.x-65,q.y-70)<=8));});
test('malformed frame and unbounded dimensions rejected',()=>{assert.throws(()=>detectBarProposals(new Uint8Array(8),100,100));assert.throws(()=>detectBarProposals(new Uint8Array(500*500*4),500,500));});
