import test from 'node:test';
import assert from 'node:assert/strict';
import {unverifiedCalendarCancellation} from '../lib/appointments.ts';

const visit={provider:'tamir',state:'cancelled',startsAt:'2026-12-29T10:00:00Z'};

test('a local cancellation remains unverified until there is a Calendar receipt',()=>{
 for(const status of ['pending','error','disabled',undefined]){
  assert.equal(unverifiedCalendarCancellation(visit,status),true);
 }
 assert.equal(unverifiedCalendarCancellation(visit,'synced'),false);
});

test('do not flag unrelated visits or requests without a calendar event',()=>{
 assert.equal(unverifiedCalendarCancellation(visit,'none'),false);
 for(const change of [{provider:'lior'},{state:'scheduled'},{state:'completed'},{startsAt:null}]){
  assert.equal(unverifiedCalendarCancellation({...visit,...change},'error'),false);
 }
});
