import test from 'node:test';
import assert from 'node:assert/strict';
import {staffClientHref,staffClientTarget,visibleStaffClients} from '../lib/staff-navigation.ts';
test('staff links preserve encoded client identity and restrict destinations to known file sections',()=>{
 const id='test+person&tab=documents';
 assert.deepEqual(staffClientTarget(staffClientHref(id,'messages')),{client:id,tab:'messages'});
 assert.deepEqual(staffClientTarget('#team?client=abc&tab=admin'),{client:'abc',tab:'summary'});
 assert.deepEqual(staffClientTarget('#care?client=abc'),{client:null,tab:'summary'});
});
test('pending filter searches only supplied authorized roster and orders by pending work without mutating it',()=>{
 const base={goal:'Strength',updatedAt:'2026-10-14',pendingCheckins:0,pendingVideos:0};
 const clients=[{...base,userId:'1',name:'First'},{...base,userId:'2',name:'Second',pendingCheckins:1},{...base,userId:'3',name:'Third',pendingVideos:2}];
 assert.deepEqual(visibleStaffClients(clients,' strength ',true).map(c=>c.userId),['3','2']);
 assert.deepEqual(visibleStaffClients(clients,' SECOND ',true).map(c=>c.userId),['2']);
 assert.deepEqual(clients.map(c=>c.userId),['1','2','3']);
 assert.equal(visibleStaffClients(clients,'missing').length,0);
});
test('file metric shortcuts preserve only recognized tab-specific destinations and the current client',()=>{
 const client='client&tab=messages',program='program + & ? #',session='session&client=other';
 assert.deepEqual(staffClientTarget(staffClientHref(client,'programs','active-program',program)),{client,tab:'programs',focus:'active-program',record:program});
 assert.deepEqual(staffClientTarget(staffClientHref(client,'progress','session',session)),{client,tab:'progress',focus:'session',record:session});
 for(const [tab,focus] of [['recovery','readiness'],['recovery','return'],['nutrition','daily'],['nutrition','weekly'],['checkins','pending'],['videos','pending'],['documents','medical-documents'],['summary','notes'],['progress','week']]){
  assert.deepEqual(staffClientTarget(staffClientHref(client,tab,focus)),{client,tab,focus});
 }
 assert.deepEqual(staffClientTarget('#team?client=abc&tab=programs&focus=medical-documents&record=secret'),{client:'abc',tab:'programs'});
 assert.deepEqual(staffClientTarget('#team?client=abc&tab=progress&focus=week&record=other'),{client:'abc',tab:'progress',focus:'week'});
 assert.deepEqual(staffClientTarget(staffClientHref(client,'progress','session','x'.repeat(201))),{client,tab:'progress',focus:'session'});
});

test('clinical board links retain exact clinical file focus without carrying patient content',()=>{
 for(const focus of ['joint-plan','referrals','joint-workspace','followup','communication'])assert.deepEqual(staffClientTarget(staffClientHref('synthetic-client','nutrition',focus)),{client:'synthetic-client',tab:'nutrition',focus});
});
