import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseDays} from '../../apps/doctorcoach-standalone/lib/activity.ts';
const ios = readFileSync(new URL('../ios/DoctorCoach/StepsReader.swift', import.meta.url),'utf8');
const android = readFileSync(new URL('../android/app/src/main/java/com/doctorcoach/mobile/StepsReader.kt', import.meta.url),'utf8');
test('native serializers emit millisecond UTC and temporal coverage', () => {
 assert.match(ios, /formatter\.formatOptions = \[\.withInternetDateTime, \.withFractionalSeconds\]/);
 assert.match(ios, /"partial": end > now/);
 assert.match(android, /DateTimeFormatterBuilder\(\)\.appendInstant\(3\)/);
 assert.match(android, /"partial", end > now/);
 assert.match(android, /"startAt", timestamp\.format\(start\)/);
 assert.match(android, /"endAt", timestamp\.format\(end\)/);
 assert.match(android, /"observedAt", timestamp\.format\(now\)/);
});
for (const platform of ['healthkit','health_connect']) test(`${platform} historical/current/DST/null snapshots satisfy real backend parser`, () => {
 const method=platform==='healthkit'?'healthkit_cumulative':'health_connect_aggregate';
 const make=(date,startAt,endAt,observedAt,steps=null)=>({date,timezone:'America/New_York',startAt,endAt,observedAt,steps,partial:Date.parse(endAt)>Date.parse(observedAt),method,provenance:['platform-aggregate']});
 const historical=make('2026-03-08','2026-03-08T05:00:00.000Z','2026-03-09T04:00:00.000Z','2026-03-09T05:00:00.123Z');
 const current=make('2026-03-09','2026-03-09T04:00:00.000Z','2026-03-10T04:00:00.000Z','2026-03-09T05:00:00.123Z',0);
 const result=parseDays([historical,current],platform);
 assert.equal(result[0].partial,false); assert.equal(result[0].steps,null);
 assert.equal(result[1].partial,true); assert.equal(result[1].steps,0);
 assert.equal(Date.parse(result[0].endAt)-Date.parse(result[0].startAt),23*3600000);
 assert.throws(()=>parseDays([{...historical,partial:true}],platform));
 assert.throws(()=>parseDays([{...current,startAt:'2026-03-09T04:00:00Z'}],platform));
});

// Midnight transitions also occur: there is no 00:00 in Santiago on this
// historical date. A skipped calendar label is not a zero-step observation.
for (const platform of ['healthkit','health_connect']) {
 const method=platform==='healthkit'?'healthkit_cumulative':'health_connect_aggregate';
 const make=(date,timezone,startAt,endAt)=>({date,timezone,startAt,endAt,observedAt:endAt,steps:123,partial:false,method,provenance:['platform-aggregate']});
 const before=make('2025-09-06','America/Santiago','2025-09-06T04:00:00.000Z','2025-09-07T04:00:00.000Z');
 const gap=make('2025-09-07','America/Santiago','2025-09-07T04:00:00.000Z','2025-09-08T03:00:00.000Z');
 const after=make('2025-09-08','America/Santiago','2025-09-08T03:00:00.000Z','2025-09-09T03:00:00.000Z');
 test(`${platform} exact midnight DST gap windows accepted`,()=>{
  assert.deepEqual(parseDays([before,gap,after],platform),[before,gap,after]);
 });
 test(`${platform} skipped civil date omitted; adjoining actual day accepted`,()=>{
  const prior=make('2011-12-29','Pacific/Apia','2011-12-29T10:00:00.000Z','2011-12-30T10:00:00.000Z');
  const next=make('2011-12-31','Pacific/Apia','2011-12-30T10:00:00.000Z','2011-12-31T10:00:00.000Z');
  assert.deepEqual(parseDays([prior,next],platform),[prior,next]);
  assert.throws(()=>parseDays([{...prior,date:'2011-12-30',startAt:prior.endAt}],platform),/window/);
 });
 test(`${platform} non-boundary and duplicate midnight still rejected`,()=>{
  assert.throws(()=>parseDays([{...gap,startAt:'2025-09-07T05:00:00.000Z'}],platform),/window/);
  assert.throws(()=>parseDays([{...before,endAt:'2025-09-07T05:00:00.000Z',observedAt:'2025-09-07T05:00:00.000Z'}],platform),/window/);
  // Havana repeats midnight at the end of DST; only its earlier occurrence is the start.
  const fold=make('2025-11-02','America/Havana','2025-11-02T04:00:00.000Z','2025-11-03T05:00:00.000Z');
  assert.deepEqual(parseDays([fold],platform),[fold]);
  assert.throws(()=>parseDays([{...fold,startAt:'2025-11-02T05:00:00.000Z'}],platform),/window/);
  // In Newfoundland's historical 00:01 rollback the date itself repeats.
  const crossDate=make('2009-11-01','America/St_Johns','2009-11-01T02:30:00.000Z','2009-11-02T03:30:00.000Z');
  assert.deepEqual(parseDays([crossDate],platform),[crossDate]);
  assert.throws(()=>parseDays([{...crossDate,startAt:'2009-11-01T03:30:00.000Z'}],platform),/window/);
 });
}
