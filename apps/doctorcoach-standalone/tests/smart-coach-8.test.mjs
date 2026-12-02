import test from 'node:test';
import assert from 'node:assert/strict';
import {coachBoardRows,coachBoardTotals,matchesCoachBoard,clinicBoardRoster,readCoachBoardDecisions,coachDecisionPageLimit} from '../lib/smart-coach-board.ts';
const now=new Date('2026-12-02T10:00:00Z');
const activity=(completedThisWeek,extra={})=>({programTitle:'Shared plan',programStarted:true,completedThisWeek,lastCompletedAt:'2026-12-01T10:00:00Z',...extra});
const decision=(id,kind,exercises=[])=>({clientId:id,kind,programId:'p',exercises:exercises.map(kind=>({kind}))});
test('known activity and scoped trends drive disjoint triage; missing data is not stable or zero',()=>{
 const roster=[{id:'a',name:'A',activity:activity(2),unread:0},{id:'b',name:'B',activity:activity(1),unread:2},{id:'c',name:'C',activity:activity(3),unread:0},{id:'d',name:'D',activity:activity(0,{programTitle:null,programStarted:null,lastCompletedAt:null}),pendingVideos:1},{id:'e',name:'E',activity:null},{id:'f',name:'F',activity:activity(0,{lastCompletedAt:'2026-11-20T10:00:00Z'})},{id:'g',name:'G',activity:activity(0,{programStarted:false,lastCompletedAt:null})}];
 const rows=coachBoardRows(roster,[decision('a','progressing'),decision('b','progressing',['decline']),decision('c','stable'),decision('other','decline')],now);
 assert.deepEqual(Object.fromEntries(rows.map(r=>[r.id,r.reason])),{a:'progressing',b:'decline',c:'stable',d:'no-program',e:'insufficient',f:'no-recent-workout',g:'not-started'});
 assert.equal(rows[0].id,'b');assert.ok(!rows.some(r=>r.id==='other'));
 assert.deepEqual(coachBoardTotals(rows),{clients:7,attention:4,progress:1,stable:1,unknown:1,messages:1,pending:1,completed:6,trained:3,activityCoverage:6,messageCoverage:3,goalCoverage:0,planned:0,goalCompleted:0});
 assert.deepEqual(rows.filter(r=>matchesCoachBoard(r,'messages')).map(r=>r.id),['b']);assert.deepEqual(rows.filter(r=>matchesCoachBoard(r,'progress','A')).map(r=>r.id),['a']);
});
test('no recorded workout is not flagged just because the week has started; unknown and stable remain separate',()=>{
 const rows=coachBoardRows([{id:'a',name:'A',activity:activity(0)},{id:'b',name:'B',activity:null}],[],now);
 assert.ok(rows.every(r=>r.status==='unknown'));assert.equal(coachBoardTotals(rows).activityCoverage,1);assert.equal(coachBoardTotals(rows).completed,0);
});
test('clinic roster is authoritative; metadata from unassigned users cannot leak, missing counts remain missing',()=>{
 const roster=clinicBoardRoster([{userId:'a',name:'Authorized name',goal:'',pendingCheckins:1,pendingVideos:2},{userId:'b',name:'Second',goal:'',pendingCheckins:0,pendingVideos:0}],[{id:'a',name:'STALE',activity:activity(2),unread:3},{id:'other',name:'PRIVATE',activity:activity(100),unread:99}]);
 assert.deepEqual(roster.map(r=>[r.id,r.name,r.activity?.completedThisWeek,r.unread]),[['a','Authorized name',2,3],['b','Second',undefined,undefined]]);
 assert.equal(coachBoardTotals(coachBoardRows(roster,[],now)).pending,1);
});
test('all scoped decision pages are read; unrelated IDs excluded, stable totals enforced, cancellation checked',async()=>{
 const calls=[],all=[decision('a','progressing'),decision('b','stable'),decision('other','decline'),decision('c','plateau')];
 const read=page=>{calls.push(page);return Promise.resolve({page,pageSize:2,total:all.length,clients:all.slice(page*2,page*2+2)});};
 const data=await readCoachBoardDecisions(read,new Set(['a','b','c']),()=>true);
 assert.deepEqual(calls,[0,1]);assert.deepEqual(data.decisions.map(d=>d.clientId),['a','b','c']);assert.equal(data.limited,false);
 await assert.rejects(readCoachBoardDecisions(async page=>({...await read(page),total:page===1?5:4}),new Set(['a']),()=>true),/changed/);
 await assert.rejects(readCoachBoardDecisions(async page=>({...await read(page),clients:page===1?all.slice(0,2):all.slice(0,2)}),new Set(['a']),()=>true),/duplicate/);
 let current=true;await assert.rejects(readCoachBoardDecisions(async page=>{current=false;return read(page)},new Set(['a']),()=>current),/cancelled/);
 await assert.rejects(readCoachBoardDecisions(async page=>{if(page===1)throw Object.assign(Error('revoked'),{status:403});return read(page)},new Set(['a']),()=>true),/revoked/);
});
test('pagination cap is explicit and an empty roster requests no data',async()=>{
 let calls=0;const r=await readCoachBoardDecisions(async page=>{calls++;return {page,pageSize:1,total:coachDecisionPageLimit+2,clients:[decision('a'+page,'unknown')]}},new Set(['a0']),()=>true);
 assert.equal(calls,coachDecisionPageLimit);assert.equal(r.limited,true);assert.equal(r.decisions.length,1);
 await readCoachBoardDecisions(async()=>{throw Error('no request')},new Set(),()=>true);
});

test('goal completion includes only explicit positive goals with comparable recorded activity',()=>{
 const rows=coachBoardRows([{id:'a',name:'A',activity:activity(5,{weeklyGoal:4})},{id:'b',name:'B',activity:activity(1,{weeklyGoal:3})},{id:'c',name:'C',activity:activity(10)},{id:'d',name:'D',activity:activity(0,{weeklyGoal:0})}],[],now);
 const totals=coachBoardTotals(rows);assert.equal(totals.goalCoverage,2);assert.equal(totals.planned,7);assert.equal(totals.goalCompleted,6);assert.equal(totals.completed,16);
});
