import {test} from 'node:test';
import assert from 'node:assert/strict';
import {doctorInitialDestination,doctorHomeEnabled,doctorHomeCounts,doctorDashboardVisible} from '../lib/doctor-home.ts';

test('default medical home requires a verified clinician, not cached role, admin or coach',()=>{
 for(const access of ['loading','signedOut','error','staff','member'])for(const careRole of ['coach','dietitian','coordinator','clinician',null]){
  const account={access,careRole},expected=['staff','member'].includes(access)&&careRole==='clinician';
  assert.equal(doctorHomeEnabled(account),expected);
  assert.equal(doctorInitialDestination('',account),expected?'dashboard':null);
  assert.equal(doctorInitialDestination('#launch',account),expected?'dashboard':'plan');
 }
});
test('explicit deep links and personal home remain intentional',()=>{
 const account={access:'staff',careRole:'clinician'};
 for(const hash of ['#home','#team?client=fixture&tab=documents','#plan','#settings','#appointments','#dashboard','#recovery?tab=rehab','#unknown'])assert.equal(doctorInitialDestination(hash,account),null);
});
test('today uses Israel day, excludes non-scheduled and duplicate appointments, reports are scoped',()=>{
 const activity={week:'2026-11-29',completedThisWeek:0,completedTotal:0,lastCompletedAt:null,programTitle:null,programStarted:null,pendingCheckins:2};
 const now=new Date('2026-11-30T22:40:00Z'); // Dec 1 in Israel
 const clients=[{activity,appointments:[{id:'1',state:'scheduled',startsAt:'2026-11-30T22:00:00Z'},{id:'2',state:'scheduled',startsAt:'2026-12-01T21:59:00Z'},{id:'3',state:'requested',startsAt:'2026-12-01T11:00:00Z'},{id:'4',state:'scheduled',startsAt:'2026-12-01T22:00:00Z'},{id:'5',state:'scheduled',startsAt:'invalid'}]},{activity:null,appointments:[{id:'1',state:'scheduled',startsAt:'2026-11-30T22:00:00Z'}]}];
 assert.deepEqual(doctorHomeCounts(clients,now),{today:2,pendingReports:2,partialReports:true});
 assert.deepEqual(doctorHomeCounts([clients[1]],now),{today:1,pendingReports:null,partialReports:true});
 assert.deepEqual(doctorHomeCounts([],now),{today:0,pendingReports:0,partialReports:false});
 // Summer timezone offset.
 assert.equal(doctorHomeCounts([{appointments:[{id:'6',state:'scheduled',startsAt:'2026-07-03T21:01:00Z'}]}],new Date('2026-07-04T05:00:00Z')).today,1);
});

test('doctor shell is independent of the pending or timed out roster, but explicit denial wins',()=>{
 for(const status of [0,200,408,500,502,503])assert.equal(doctorDashboardVisible(true,null,status),true);
 for(const status of [401,403,404])for(const role of [null,'clinician'])assert.equal(doctorDashboardVisible(true,role,status),false);
 for(const role of ['coach','dietitian','coordinator','admin'])assert.equal(doctorDashboardVisible(true,role,200),false);
 assert.equal(doctorDashboardVisible(false,null,0),false);
 assert.equal(doctorDashboardVisible(false,'clinician',200),true);
});
