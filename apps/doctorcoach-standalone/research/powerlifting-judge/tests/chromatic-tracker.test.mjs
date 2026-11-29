import test from 'node:test';
import assert from 'node:assert/strict';
import {ChromaticHubTracker} from '../src/chromatic-tracker.mjs';
const w=140,h=140;
function image(cx,cy,color=[25,145,90],{hide=false,texture=true,second=false}={}){
 const rgba=new Uint8Array(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const j=(y*w+x)*4,d=Math.hypot(x-cx,y-cy);let c=[180,180,180];if(!hide&&(d<23||(second&&Math.hypot(x-cx-48,y-cy)<23))){c=color;if(texture&&d<9){const z=(x-cx+20)*19+(y-cy+20)*37;c=z%7<3?[240,240,240]:[25,25,25];}}rgba.set([...c,255],j);}return rgba;
}
test('manually seeded green and red hues preserve a distinctive translating hub',()=>{
 for(const color of [[25,145,90],[180,35,35]]){const t=new ChromaticHubTracker(image(65,65,color),w,h,65,65);const a=t.next(image(67,69,color),0);assert.equal(a.ok,true);assert.equal(a.metricEligible,true);assert.ok(Math.hypot(a.x-67,a.y-69)<2);const b=t.next(image(70,73,color),.033);assert.equal(b.ok,true);}
});
test('color absence requires reseeding and time discontinuities are rejected',()=>{
 const t=new ChromaticHubTracker(image(65,65),w,h,65,65);assert.equal(t.next(image(65,65),0).ok,true);assert.equal(t.next(image(65,65,undefined,{hide:true}),.033).ok,false);assert.equal(t.next(image(65,65),.066).reason,'reseed-required');
 const t2=new ChromaticHubTracker(image(65,65),w,h,65,65);t2.next(image(65,65),0);assert.equal(t2.next(image(65,65),.5).ok,false);
});
test('no dominant hue in a gray image prevents a colored-plate seed',()=>{assert.throws(()=>new ChromaticHubTracker(image(65,65,[100,100,100]),w,h,65,65));});
