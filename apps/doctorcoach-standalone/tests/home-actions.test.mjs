import test from 'node:test';
import assert from 'node:assert/strict';
import {homeActionItems,homePrimaryTarget,hasPendingHomeProgram,homeWeeklyProgress,ownedWellness} from '../lib/home-actions.ts';
import {traineeNextStep} from '../lib/trainee-next-step.ts';
import {CONSENT_REVISION,consents} from '../lib/intake.ts';
const day='2026-11-30',now=new Date(day+'T12:00:00Z');
const context={ownerId:'one',profileReady:true,blocked:false,canTrain:true,active:false,primaryTarget:'plan',notifications:null};
const wellness=(records=[],ownerId='one')=>({ownerId,self:true,today:day,records});
const item=(id,section,at)=>({id,section,category:'team',text:'synthetic',...(at?{at}:{})});
const feed=(items=[],ownerId='one',enabled=true,quiet=false)=>({ownerId,enabled,quiet,items});
const messages=(threads=[],ownerId='one')=>({ownerId,threads});
const thread=(clientId,unread,channel='training')=>({clientId,unread,channel,available:true});
test('verified training has an optional readiness action, never a clinical clearance; today and earlier dates are distinct',()=>{
 const [missing]=homeActionItems(context,wellness(),messages(),day,now);assert.deepEqual(missing,{kind:'readiness',target:'readiness',reported:false});
 assert.equal(homeActionItems(context,wellness([{kind:'readiness',day:'2026-11-29',data:{energy:9}}]),null,day,now)[0].reported,false);
 assert.equal(homeActionItems(context,wellness([{kind:'readiness',day,data:{energy:0}}]),null,day,now)[0].reported,true);
 assert.deepEqual(homeActionItems({...context,active:true},wellness(),null,day,now),[]);
 assert.deepEqual(homeActionItems({...context,blocked:true},wellness(),null,day,now),[]);
 assert.deepEqual(homeActionItems({...context,canTrain:false},wellness(),null,day,now),[]);
 assert.deepEqual(homeActionItems(context,null,null,day,now),[]);
});
test('home uses the current account only and never mislabels training messages as coach feedback',()=>{
 const incoming=messages([thread('one',2),thread('one',1),thread('other',99)]);
 assert.deepEqual(homeActionItems(context,null,incoming,day,now),[{kind:'messages',target:'messages',count:3,trainingChannel:true}]);
 assert.equal(homeActionItems(context,null,messages([thread('one',1,'medical'),thread('one',2)]),day,now)[0].trainingChannel,false);
 assert.deepEqual(homeActionItems({...context,primaryTarget:'messages'},null,incoming,day,now),[]);
 assert.deepEqual(homeActionItems(context,wellness([],'other'),messages([thread('one',3)],'other'),day,now),[]);
 assert.equal(ownedWellness('one',{...wellness(),self:false}),null);
 assert.deepEqual(homeActionItems({...context,profileReady:false},wellness(),incoming,day,now),[]);
});
test('existing authorized prompts are ordered, deduplicated by destination, and respect quiet hours',()=>{
 const notifications=feed([item('checkin:week','care'),item('program:week','care'),item('appointments:late','appointments','2026-12-02T12:00:00Z'),item('appointments:past','appointments','2026-11-30T10:00:00Z'),item('appointments:near','appointments','2026-11-30T13:00:00Z'),item('rom:week','recovery'),item('training:session','workout')]);
 const v=homeActionItems({...context,notifications},wellness([{kind:'episode',data:{status:'active'}}]),messages([thread('one',2)]),day,now);
 assert.deepEqual(v.map(r=>r.kind),['messages','program','appointment','recovery','readiness']);assert.equal(v.find(r=>r.kind==='appointment').at,'2026-11-30T13:00:00Z');
 assert.deepEqual(homeActionItems({...context,notifications:{...notifications,quiet:true}},null,null,day,now),[]);
 assert.deepEqual(homeActionItems({...context,notifications:{...notifications,enabled:false}},null,null,day,now),[]);
 assert.deepEqual(homeActionItems({...context,notifications:{...notifications,ownerId:'other'}},null,null,day,now),[]);
 assert.deepEqual(homeActionItems({...context,notifications,blocked:true,primaryTarget:'messages'},wellness(),messages([thread('one',2)]),day,now).map(r=>r.kind),['appointment','checkin','recovery']);
 assert.equal(homeActionItems({...context,notifications,primaryTarget:'care'},null,null,day,now).some(r=>r.target==='care'),false);
});
test('weekly preview uses the same owner and exact calendar-week report, preserving zero and no target',()=>{
 const week='2026-11-29',r={ownerId:'one',self:true,week,smart:{week,workouts:0,planned:null}};
 assert.deepEqual(homeWeeklyProgress(r,'one',week),{completed:0,planned:null});assert.equal(homeWeeklyProgress(r,'other',week),null);
 assert.equal(homeWeeklyProgress({...r,self:false},'one',week),null);assert.equal(homeWeeklyProgress(r,'one','2026-11-22'),null);
 assert.deepEqual(homeWeeklyProgress({...r,smart:{week,workouts:4,planned:0}},'one',week),{completed:4,planned:0});
 assert.equal(homeWeeklyProgress({...r,smart:{week,workouts:-1,planned:4}},'one',week),null);
});
test('one current primary target: medical hold wins, then first-week journey; connected patient without a plan goes to personal care',()=>{
 const onboarding={intake:{completed:true,answers:{care_path:'patient'}},consents:Object.fromEntries(consents.map(c=>[c.id,c.required])),consentRevision:CONSENT_REVISION,firstWeek:{ownerId:'one',careConnected:true},trainingBlocked:false};
 const x={onboarding,access:{mode:'coached',canBuild:false,canStart:false},planCount:0,active:false,completedWorkouts:0};
 assert.equal(traineeNextStep(x).next,'care');assert.equal(homePrimaryTarget('care',null,false),'care');
 assert.equal(homePrimaryTarget('build','care',false),'care');assert.equal(homePrimaryTarget('ready','workout',true),'messages');
 assert.equal(traineeNextStep({...x,access:{...x.access,canStart:true},planCount:3}).next,'start');
 assert.equal(homePrimaryTarget('resume',null,false),'workout');assert.equal(homePrimaryTarget('resume','care',false),'workout');assert.equal(homePrimaryTarget('resume','tour',true),'messages');assert.equal(homePrimaryTarget('profile','tour',false),'onboarding');assert.equal(homePrimaryTarget('waiting',null,false),'contact');assert.equal(homePrimaryTarget(null,null,false),null);
});

test('an authorized pending coached program becomes the next action, not a repeated reminder',()=>{
 const notifications=feed([item('program:week','care')]);
 assert.equal(hasPendingHomeProgram('one',notifications),true);
 assert.equal(hasPendingHomeProgram('other',notifications),false);
 assert.equal(hasPendingHomeProgram('one',{...notifications,quiet:true}),false);
 const onboarding={intake:{completed:true},consents:Object.fromEntries(consents.map(c=>[c.id,c.required])),consentRevision:CONSENT_REVISION,trainingBlocked:false};
 const x={onboarding,access:{mode:'coached',canBuild:false,canStart:false},planCount:0,active:false,completedWorkouts:2,pendingProgram:true};
 assert.equal(traineeNextStep(x).next,'program');assert.equal(homePrimaryTarget('program',null,false),'care');
 assert.equal(traineeNextStep({...x,active:true}).next,'resume');
 assert.equal(traineeNextStep({...x,onboarding:{...onboarding,trainingBlocked:true}}).next,'medical');
 assert.deepEqual(homeActionItems({...context,primaryTarget:'care',notifications},null,null,day,now),[]);
});
