import test from 'node:test';
import assert from 'node:assert/strict';
import {warmupWeight} from '../lib/warmup-weight.ts';

test('warmup loads preserve zero, decimal precision and the kilogram limit',()=>{
  for(const [text,expected] of [['0',0],['0,5',0.5],['32,5',32.5],['32.50',32.5],['.125',0.125],[' 1000,00 ',1000]])
    assert.equal(warmupWeight(text),expected,text);
});

test('missing, malformed and out-of-range warmup loads cannot become saved numbers',()=>{
  for(const text of ['','  ','32,','32.','32,,5','3,2.5','-1','1e2','1000,1','Infinity','5 kg'])
    assert.equal(warmupWeight(text),null,text);
});

test('warmup-weight requires explicit digits when both kg interpretations fit',()=>{
  for(const [text,expected] of [['1,000',null],[' 1,000 ',null],['1000',1000],['1.000',1],['96,375',96.375],['0,125',0.125]])
    assert.equal(warmupWeight(text),expected,text);
});
