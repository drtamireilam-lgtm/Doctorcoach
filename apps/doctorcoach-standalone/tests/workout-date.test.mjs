import test from 'node:test';
import assert from 'node:assert/strict';
import {formatDate} from '../lib/training.ts';

test('workout dates follow the selected language across Jerusalem midnight in both seasons',()=>{
  for(const [stamp,expected] of [
    ['2026-12-31T21:59:59Z','31 Dec 2026'],
    ['2026-12-31T22:00:00Z','1 Jan 2027'],
    ['2026-06-30T20:59:59Z','30 Jun 2026'],
    ['2026-06-30T21:00:00Z','1 Jul 2026'],
    ['2026-06-30 21:00:00','1 Jul 2026'],
    ['2026-07-01T00:00:00+03:00','1 Jul 2026'],
  ]){
    const original=formatDate(stamp);
    assert.match(original,/[א-ת]/);
    assert.equal(formatDate(stamp,'en'),expected);
    assert.equal(formatDate(stamp,'he'),original);
  }
});
test('unreadable workout timestamps have a localized fallback',()=>{
  assert.equal(formatDate('invalid','en'),'Date unavailable');
  assert.equal(formatDate('invalid','he'),'תאריך לא זמין');
});
