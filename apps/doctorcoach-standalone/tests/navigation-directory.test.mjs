import test from 'node:test';
import assert from 'node:assert/strict';
import {navigationDirectory,visibleDirectory,searchDirectory,directoryGroups,directoryLabel} from '../lib/navigation-directory.ts';
test('every task is uniquely categorized and has bilingual copy',()=>{
 assert.equal(new Set(navigationDirectory.map(e=>e.id)).size,navigationDirectory.length);
 for(const e of navigationDirectory){assert.ok(directoryGroups.some(g=>g.id===e.group));for(const k of ['he','en','detailHe','detailEn'])assert.ok(e[k]);assert.equal(directoryLabel(e.id,'he'),e.he);assert.equal(directoryLabel(e.id,'en'),e.en);}
});
test('search finds real tasks using Hebrew, English, synonyms and multi-term queries',()=>{
 const entries=visibleDirectory();
 for(const [query,id] of [['סקוואט','library'],['תּוֹר','appointments'],['כאב טווח','recovery'],['anatomy','learn'],['e1rm','history'],['מנוי','membership'],['video','videos'],['settings','settings']])assert.ok(searchDirectory(query,entries).some(e=>e.id===id),query);
 assert.equal(searchDirectory('anatomy',entries)[0].id,'learn');
 assert.deepEqual(searchDirectory('unknownwordxyz',entries),[]);
});
test('staff directory is authorization-filtered, and active workout shortcut is conditional',()=>{
 const entries=visibleDirectory();
 assert.ok(!entries.some(e=>e.group==='staff'||e.id==='workout'));
 assert.ok(!searchDirectory('manage users',entries).some(e=>e.group==='staff'));
 const staff=visibleDirectory({staffIds:['team','dashboard'],activeWorkout:true});
 assert.deepEqual(staff.filter(e=>e.group==='staff').map(e=>e.id),['team','dashboard']);
 assert.ok(staff.some(e=>e.id==='workout'));
 assert.ok(!staff.some(e=>e.id==='users'));
});

test('topic selectors and actual destinations cannot have identical names in either language',()=>{
 for(const language of ['he','en']){
  const labels=[...directoryGroups.map(g=>[g[language],'category:'+g.id]),...navigationDirectory.map(e=>[e[language],e.id])];
  const seen=new Map();
  for(const [label,id] of labels){const key=label.normalize('NFKC').toLowerCase().trim();assert.ok(!seen.has(key)||seen.get(key)===id,`${language}: ${label} has more than one target`);seen.set(key,id);}
 }
});
test('similar health and team destinations use different icons',()=>{
 const ids=['readiness','recovery','consult','messages','contact','team','users'];
 const entries=ids.map(id=>navigationDirectory.find(e=>e.id===id));
 assert.equal(new Set(entries.map(e=>e.icon)).size,ids.length);
});

test('Powerlifting Judge is discoverable with an independent icon, only in LAB',()=>{
 assert.ok(!visibleDirectory().some(e=>e.id==='judge'));
 const entries=visibleDirectory({judgeAvailable:true});
 const judge=entries.find(e=>e.id==='judge');
 assert.equal(judge.icon,'judge');
 for(const q of ['powerlifting judge','שופט','פאוורליפטינג'])assert.equal(searchDirectory(q,entries)[0]?.id,'judge',q);
});
