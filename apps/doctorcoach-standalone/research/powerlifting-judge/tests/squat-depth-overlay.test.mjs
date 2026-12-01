import test from 'node:test';
import assert from 'node:assert/strict';
import {squatDepthOverlay,matchingDepthReview,squatBottomTimes} from '../src/squat-depth-overlay.mjs';
import {assessDepth} from '../src/engine.mjs';
const marks=(hip,knee)=>({hip:{x:.4,y:hip},knee:{x:.7,y:knee}});
test('green line uses patella y and red dot uses hip crease; positive image y is below',()=>{
 const below=squatDepthOverlay(marks(.6,.55),1080,1920,{confirmed:true});assert.equal(below.lineY,.55);assert.deepEqual(below.hip,{x:.4,y:.6});assert.equal(below.differencePixels,96);assert.equal(below.result,'below');
 const above=squatDepthOverlay(marks(.5,.55),1920,1080,{confirmed:true});assert.equal(above.differencePixels,-54);assert.equal(above.result,'above');
});
test('near parallel, missing landmarks, non-level or unconfirmed view never pass',()=>{
 assert.equal(squatDepthOverlay(marks(.55,.55),1080,1920,{confirmed:true}).result,'indeterminate');
 assert.equal(squatDepthOverlay(marks(.554,.55),1080,1920,{confirmed:true}).reason,'boundary-uncertainty');
 assert.equal(squatDepthOverlay(marks(.7,.55),1080,1920).result,'indeterminate');
 assert.equal(squatDepthOverlay({knee:{x:.7,y:.55}},1080,1920,{confirmed:true}).result,'indeterminate');
 assert.equal(squatDepthOverlay(marks(1.1,.55),1080,1920,{confirmed:true}).differencePixels,null);
 assert.equal(squatDepthOverlay(marks(.7,.55),0,0,{confirmed:true}).result,'indeterminate');
});
test('geometry sign agrees with existing engine for all confirmed surface comparisons',()=>{
 for(const hip of [.4,.5,.548,.55,.557,.6,.8])assert.equal(squatDepthOverlay(marks(hip,.55),1080,1920,{confirmed:true}).result,assessDepth({hip,knee:.55,lateral:true,visible:true,sameSide:true,bottom:true}).result);
});
test('review frame matching never interpolates and pose candidates exclude partial movements',()=>{
 const reviews=[{t:1,result:'below'},{t:2,result:'above'}];assert.equal(matchingDepthReview(reviews,1.01),reviews[0]);assert.equal(matchingDepthReview(reviews,1.2),null);assert.equal(matchingDepthReview(reviews,2),reviews[1]);
 assert.deepEqual(squatBottomTimes([{kind:'pose-cycle-candidate',bottomAt:2},{kind:'pose-cycle-candidate',bottomAt:1},{kind:'pose-cycle-candidate',bottomAt:2},{kind:'pose-partial-extension',bottomAt:3},{kind:'pose-cycle-candidate',bottomAt:NaN}]),[1,2]);
});
