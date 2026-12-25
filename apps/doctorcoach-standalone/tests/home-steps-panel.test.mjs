import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {homeSummary} from '../lib/home-summary.ts';
const home=readFileSync(new URL('../components/premium-home.tsx',import.meta.url),'utf8');
test('today steps keep missing values distinct from zero and preserve the personal goal',()=>{
 assert.equal(homeSummary(null,null).steps,null);
 for(const today of [null,0,6543]){
  const view=homeSummary({summary:{today},goal:{dailyTarget:8000}},null);
  assert.equal(view.steps,today);
  assert.equal(view.stepGoal,8000);
 }
});
test('home opens the scoped step panel only on demand and refreshes the total after closing',()=>{
 assert.ok(home.includes('returning&&<section data-home-steps'));
 assert.ok(home.includes('stepScope===expandedScope'));
 assert.ok(home.includes('stepsOpen&&<Suspense'));
 assert.ok(home.includes('<HomeStepsPanel key={stepScope} expanded'));
 assert.ok(home.includes('setExpandedScope(null);void activity.reload()'));
 assert.ok(home.includes('aria-controls="dc-today-steps"'));
});
test('while the account is being checked the previous step count is hidden',()=>{
 assert.ok(home.includes('returning&&!activity.loading&&!activity.error'));
 assert.ok(home.includes('disabled={!stepScope&&activity.loading}'));
});
