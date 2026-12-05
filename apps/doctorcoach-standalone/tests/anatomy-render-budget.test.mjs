import test from 'node:test';
import assert from 'node:assert/strict';
import {anatomyRenderBudget,anatomyAssetCacheLimit} from '../lib/anatomy-render-budget.ts';
const phone={nativeRatio:3,coarsePointer:true,viewportWidth:390};
test('mobile auto and economy reduce framebuffer area without changing CSS dimensions or source geometry',()=>{
 const detail=anatomyRenderBudget('detail',390,440,phone),auto=anatomyRenderBudget('auto',390,440,phone),economy=anatomyRenderBudget('economy',390,440,phone);
 assert.equal(detail.ratio,1.5);assert.equal(auto.ratio,1.25);assert.equal(economy.ratio,1);
 assert.equal(auto.fps,24);assert.equal(economy.fps,20);
 assert.ok(1-(auto.ratio/detail.ratio)**2>.30);assert.ok(1-(economy.ratio/detail.ratio)**2>.55);
});
test('low-memory and coarse-pointer devices use smaller public byte cache; desktop default retains the prior budget',()=>{
 assert.equal(anatomyAssetCacheLimit(phone),16*1024*1024);
 const desktop={nativeRatio:2,coarsePointer:false,viewportWidth:1200};
 assert.equal(anatomyAssetCacheLimit(desktop),32*1024*1024);assert.equal(anatomyRenderBudget('auto',600,500,desktop).ratio,1.5);
 assert.equal(anatomyRenderBudget('auto',390,440,{...phone,deviceMemory:2}).ratio,1);
 assert.equal(anatomyRenderBudget('detail',390,440,{...phone,deviceMemory:2}).ratio,1.5);
});
test('large scenes have a bounded pixel ratio and low native DPR is not upscaled',()=>{
 const desktop={nativeRatio:3,coarsePointer:false,viewportWidth:1920},b=anatomyRenderBudget('detail',1920,1080,desktop);
 assert.ok(1920*1080*b.ratio*b.ratio<=b.maxPixels+1);
 assert.equal(anatomyRenderBudget('auto',390,440,{...phone,nativeRatio:.9}).ratio,.9);
 assert.ok(Number.isFinite(anatomyRenderBudget('auto',NaN,0,{...phone,nativeRatio:NaN}).ratio));
});
