import test from 'node:test';import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';import {readFileSync} from 'node:fs';
import {defaultHomeArrangement,parseHomeArrangement,moveHomeEntry,effectiveHomeArrangement,parseHomeLayout,homeLayoutStore} from '../lib/home-layout.ts';
function fixture(t){const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());sql.exec("CREATE TABLE account_deletions(user_id TEXT PRIMARY KEY); CREATE TABLE training_sessions(id TEXT PRIMARY KEY); INSERT INTO training_sessions VALUES('unchanged');"+readFileSync(new URL('../drizzle/0065_home_layouts.sql',import.meta.url),'utf8'));const db={prepare(query){return{bind(...values){return{async first(){return sql.prepare(query).get(...values)??null}}}}}};return {sql,store:homeLayoutStore(db)};}
const rearranged={primary:['consult','progress','training'],secondary:['learning','support','metrics']};
test('home order is a strict permutation, and pinning never mutates the saved choice',()=>{
 const defaults=defaultHomeArrangement();assert.deepEqual(moveHomeEntry(defaults.primary,'progress',-1),['progress','training','consult']);
 assert.deepEqual(parseHomeArrangement(rearranged),rearranged);
 assert.deepEqual(effectiveHomeArrangement(rearranged,true),{primary:['training','consult','progress'],secondary:rearranged.secondary});
 assert.deepEqual(effectiveHomeArrangement(rearranged,false),rearranged);assert.equal(rearranged.primary[0],'consult');
 for(const invalid of [null,{}, {...rearranged,primary:['training','training','consult']},{...rearranged,secondary:['learning','support','__proto__']}])assert.throws(()=>parseHomeArrangement(invalid));
});
test('owner-scoped settings persist with optimistic version checks and never alter workouts',async t=>{
 const {sql,store}=fixture(t);
 assert.deepEqual(await store.get('one'),{ownerId:'one',arrangement:defaultHomeArrangement(),version:0});
 const saved=await store.save('one',{expectedOwnerId:'one',arrangement:rearranged,version:0});assert.equal(saved.version,1);
 assert.deepEqual((await store.get('one')).arrangement,rearranged);assert.deepEqual((await store.get('two')).arrangement,defaultHomeArrangement());
 await assert.rejects(()=>store.save('one',{expectedOwnerId:'two',arrangement:rearranged,version:1}),e=>e.status===409);
 await assert.rejects(()=>store.save('one',{expectedOwnerId:'one',arrangement:defaultHomeArrangement(),version:0}),e=>e.status===409);
 assert.equal((await store.save('one',{expectedOwnerId:'one',arrangement:defaultHomeArrangement(),version:1})).version,2);
 assert.equal(sql.prepare('SELECT id FROM training_sessions').get().id,'unchanged');
 assert.throws(()=>parseHomeLayout(saved,'two'));assert.deepEqual(parseHomeLayout(saved,'one'),saved);
});
test('deletion guards protect both insert and update, and malformed values never overwrite',async t=>{
 const {sql,store}=fixture(t);await store.save('one',{expectedOwnerId:'one',version:0,arrangement:rearranged});
 for(const payload of [{version:1,arrangement:{primary:[],secondary:[]}},{version:-1,arrangement:rearranged},{version:'1',arrangement:rearranged}])await assert.rejects(()=>store.save('one',{expectedOwnerId:'one',...payload}));
 sql.exec("INSERT INTO account_deletions VALUES('one'),('two')");
 await assert.rejects(()=>store.save('one',{expectedOwnerId:'one',version:1,arrangement:defaultHomeArrangement()}));await assert.rejects(()=>store.save('two',{expectedOwnerId:'two',version:0,arrangement:rearranged}));
 assert.equal((await store.get('one')).version,1);assert.equal((await store.get('two')).version,0);
});
