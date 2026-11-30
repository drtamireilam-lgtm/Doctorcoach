import test from 'node:test';
import assert from 'node:assert/strict';
import {navigationTourSteps} from '../lib/navigation-tour.ts';
import {traineeAreas} from '../lib/mobile-navigation.ts';
import {readFileSync} from 'node:fs';
test('onboarding overview follows the same seven areas as trainee navigation',()=>{
 const cards=JSON.parse(readFileSync(new URL('../lib/prepared/welcome-cards.json',import.meta.url),'utf8'));
 assert.deepEqual(cards.map(c=>({id:c.id,label:c.title_he})),traineeAreas);
});
test('guide follows all seven main areas on phone and desktop',()=>{
 for(const mobile of [true,false])assert.deepEqual(navigationTourSteps(mobile,false).map(s=>s.section),traineeAreas.map(a=>a.id));
});
test('guide never redirects to an active workout or an obsolete More screen',()=>{
 const steps=navigationTourSteps(true,true);
 assert.deepEqual(steps,navigationTourSteps(false,false));
 assert.ok(!steps.some(s=>['workout','more'].includes(s.section)));
 assert.ok(steps.every(s=>!s.target.startsWith('mobile-')));
});
test('guide explains consolidated progress, settings and contact',()=>{
 const steps=navigationTourSteps(false,false);
 assert.match(steps.find(s=>s.section==='history').text,/תזונה ומדידות/);
 assert.match(steps.find(s=>s.section==='care').text,/מנוי/);
 assert.match(steps.find(s=>s.section==='contact').text,/האינסטגרם/);
});
test('personalized guides are short, distinct and illustrated in both languages',async()=>{
 const {tourPreference,illustratedTourSteps}=await import('../lib/navigation-tour.ts');
 const base={completed:true,blocked:false,personal:true};
 for(const [path,expected] of Object.entries({patient:['home','care','contact','library'],independent:['home','plan','library','history'],unsure:['home','library','learn','contact']})){
  const route=tourPreference({...base,path}),steps=illustratedTourSteps(route);
  assert.deepEqual(steps.map(s=>s.section),expected);
  for(const step of steps){assert.ok(step.titleEn&&step.textEn&&step.cover);assert.ok(readFileSync(new URL('../public/doctorcoach-clear/'+step.cover+'-cover.webp',import.meta.url)).length>0);}
 }
 for(const path of ['patient','independent','unsure',undefined]){
  assert.equal(tourPreference({...base,path,blocked:true}),'review');
  assert.equal(tourPreference({...base,path,personal:false}),'general');
  assert.equal(tourPreference({...base,path,completed:false}),'general');
 }
 assert.deepEqual(illustratedTourSteps('review').map(s=>s.section),['messages','care','library','home']);
 assert.deepEqual(illustratedTourSteps('general'),[]);
});
