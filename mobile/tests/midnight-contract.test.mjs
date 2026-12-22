import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Source contract checks, not native instrumentation or device evidence.
const ios = readFileSync(new URL('../ios/DoctorCoach/StepsReader.swift', import.meta.url), 'utf8');
const android = readFileSync(new URL('../android/app/src/main/java/com/doctorcoach/mobile/StepsReader.kt', import.meta.url), 'utf8');

test('Android resolves local date from the same observation instant used for the query', () => {
  assert.match(android, /val now = Instant\.now\(\); val today = now\.atZone\(zone\)\.toLocalDate\(\)/);
  assert.doesNotMatch(android, /LocalDate\.now\(/);
});
test('Android does not submit empty time ranges to Health Connect or fabricate zero', () => {
  assert.match(android, /val queryEnd = minOf\(end, now\)\s+[\s\S]*?val count = if \(start < queryEnd\) \{[\s\S]*?TimeRangeFilter\.between\(start, queryEnd\)[\s\S]*?\} else null/);
  assert.match(android, /put\("steps", count \?: JSONObject\.NULL\)/);
});
test('iOS leaves an empty midnight observation missing rather than querying HealthKit', () => {
  assert.match(ios, /let queryEnd = min\(end, now\)[\s\S]*?if start < queryEnd \{[\s\S]*?withStart: start, end: queryEnd[\s\S]*?\} else \{ quantity = nil \}/);
  assert.match(ios, /"steps": quantity\.map[\s\S]*?\?\? NSNull\(\)/);
});

test('both native readers delegate actual query windows to calendar policies', () => {
  assert.match(android,/StepsDayWindow\.forDate\(day, zone\) \?: continue/);
  assert.match(android,/val start = window\.start; val end = window\.end/);
  assert.match(ios,/for window in try StepsDayWindows\.recent\(now: now, zone: zone\)/);
  assert.match(ios,/let start = window\.start\s+let end = window\.end/);
});
