import test from 'node:test';import assert from 'node:assert/strict';
import {preserveGeometryShortlist,detectDatasetBarProposals} from '../src/dataset-choice.mjs';
const p=(x,y)=>({x,y,radius:12,ratio:1,coverage:.8,score:.9});
test('geometry shortlist cannot be displaced by learned scores',()=>{const geo=[p(10,20),p(30,30),p(50,40),p(70,50),p(90,60)],r=preserveGeometryShortlist(geo,[p(1,1),p(100,110)]);assert.deepEqual(r.map(q=>[q.x,q.y]),geo.map(q=>[q.x,q.y]));assert.ok(r.every(q=>!q.confirmed&&q.method==='dataset-geometry'));});
test('fill unused places without duplicates, never auto-confirm',()=>{const r=preserveGeometryShortlist([p(20,20)],[p(22,22),p(60,60),p(90,90)],{limit:3});assert.deepEqual(r.map(q=>q.x),[20,60,90]);assert.equal(r[1].method,'dataset-learned');assert.equal(r[2].confirmed,false);assert.deepEqual(r.map(q=>q.id),[1,2,3]);});
test('blank image does not generate fabricated proposal',()=>{const a=new Uint8Array(80*80*4);for(let i=3;i<a.length;i+=4)a[i]=255;assert.deepEqual(detectDatasetBarProposals(a,80,80),[]);});
