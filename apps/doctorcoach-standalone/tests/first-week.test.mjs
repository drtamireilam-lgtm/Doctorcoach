import test from 'node:test';
import assert from 'node:assert/strict';
import {firstWeekJourney} from '../lib/first-week.ts';
import {consents,CONSENT_REVISION} from '../lib/intake.ts';
const now=Date.parse('2026-11-30T12:00:00Z');
const base=(path='patient')=>({ownerId:'synthetic-owner',now,planCount:0,active:false,completedWorkouts:0,access:{mode:'coached',canStart:false,canBuild:false,programId:null},data:{firstWeek:{ownerId:'synthetic-owner',startedAt:'2026-11-29T12:00:00Z',careConnected:false},intake:{answers:{care_path:path},completed:true,tourCompleted:false},consents:Object.fromEntries(consents.map(c=>[c.id,c.required])),consentRevision:CONSENT_REVISION,trainingBlocked:false}});
test('first week is account-scoped, follows the real start date and cannot invent completion',()=>{
 const x=base();const j=firstWeekJourney(x);
 assert.equal(j.day,2);assert.equal(j.done,1);assert.equal(j.total,2);assert.equal(j.action,'care');
 assert.equal(firstWeekJourney({...x,ownerId:'other'}),null);assert.equal(firstWeekJourney({...x,ownerId:undefined}),null);
 x.data.firstWeek.startedAt=null;assert.equal(firstWeekJourney(x).day,null);
 x.data.firstWeek.startedAt='2026-12-01T12:00:00Z';assert.equal(firstWeekJourney(x).day,null);
 x.data.firstWeek.startedAt='2026-11-20T12:00:00Z';assert.equal(firstWeekJourney(x).day,null);assert.equal(firstWeekJourney(x).action,'care');
});
test('patient completion is real care connection, not assigned workout or selected route',()=>{
 const x=base();x.access.canStart=true;x.planCount=2;x.completedWorkouts=3;
 assert.equal(firstWeekJourney(x).action,'care');assert.equal(firstWeekJourney(x).complete,false);
 x.data.firstWeek.careConnected=true;const j=firstWeekJourney(x);assert.equal(j.done,2);assert.equal(j.complete,true);assert.equal(j.action,null);assert.equal(j.tourDone,false);
 x.now+=8*86400000;assert.equal(firstWeekJourney(x),null);
 x.data.firstWeek.careConnected=false;assert.equal(firstWeekJourney(x).action,'care');
});
test('independent milestones follow actual membership, assigned plan and saved workout',()=>{
 const x=base('independent');assert.equal(firstWeekJourney(x).action,'membership');
 x.access.mode='self';x.access.canBuild=true;x.access.canStart=true;
 assert.equal(firstWeekJourney(x).action,'plan');assert.equal(firstWeekJourney(x).done,1);
 x.planCount=3;assert.equal(firstWeekJourney(x).done,2);
 x.active=true;assert.equal(firstWeekJourney(x).action,'workout');assert.equal(firstWeekJourney(x).complete,false);
 x.active=false;x.completedWorkouts=1;assert.equal(firstWeekJourney(x).complete,true);assert.equal(firstWeekJourney(x).done,3);
 x.access.canStart=false;x.planCount=0;x.now+=8*86400000;assert.equal(firstWeekJourney(x),null);
});
test('unsure journey lets the user explore rather than requiring a subscription or workout',()=>{
 const x=base('unsure');assert.equal(firstWeekJourney(x).action,'tour');
 x.data.intake.tourCompleted=true;assert.equal(firstWeekJourney(x).complete,true);assert.equal(firstWeekJourney(x).action,null);
});
test('missing consent, initial incomplete intake and medical hold take precedence over all training actions',()=>{
 const x=base('independent');x.active=true;x.access.canBuild=true;x.access.canStart=true;x.planCount=3;
 x.data.consents.health=false;assert.equal(firstWeekJourney(x).action,'onboarding');
 x.data.trainingBlocked=true;assert.equal(firstWeekJourney(x).action,'messages');assert.equal(firstWeekJourney(x).blocked,true);
 x.data.trainingBlocked=false;x.data.intake=null;x.data.firstWeek.startedAt=null;assert.equal(firstWeekJourney(x).path,'setup');assert.equal(firstWeekJourney(x).action,'onboarding');
});
test('completed legacy account without explicit preference does not get a new-user guide',()=>{
 const x=base();x.data.intake.answers={};assert.equal(firstWeekJourney(x),null);
});
