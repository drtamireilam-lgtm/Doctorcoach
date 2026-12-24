import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {currentWeeklyActivitySections} from '../lib/activity-weekly-summary.ts';
const source=readFileSync(new URL('../components/weekly-progress.tsx',import.meta.url),'utf8');
const summary=readFileSync(new URL('../components/weekly-activity-summary.tsx',import.meta.url),'utf8');
test('weekly step print is fenced to the exact trainee, report and refresh, not merely the week',()=>{
 assert.match(source,/WeeklyProgressCardView key=\{clientId===undefined\?'self':'client:'\+clientId\}/);
 assert.match(source,/currentWeeklyActivitySections\(d,activityEpoch,activityReport\)/);
 assert.match(source,/if\(!d\|\|!printReady\)return/);
 assert.match(source,/disabled=\{!printReady\}/);
 assert.match(source,/key=\{week\+':'\+activityEpoch\}/);
});
test('weekly step cache is invalidated and re-read on refresh, week change and foreground recovery',()=>{
 assert.match(source,/reloadReport=useCallback\(\(\)=>\{setActivityEpoch\(e=>e\+1\);void r\.reload\(\);\}/);
 assert.match(source,/changeWeek=useCallback\(\(value:string\)=>\{setWeek\(value\);setActivityEpoch\(e=>e\+1\);\}/);
 assert.match(source,/document\.addEventListener\('visibilitychange',reloadVisible\)/);
 assert.match(source,/window\.addEventListener\('online',reloadVisible\)/);
 assert.match(source,/\{reportReady&&<WeeklyActivitySummary/);
 assert.match(summary,/snapshot\?\.report===report\?snapshot:null/);
 assert.match(summary,/setSnapshot\(\{report,feed:/);
 assert.match(summary,/\[url,clientId,report\]/);
});

test('actual print-cache policy rejects different trainees, same-week snapshots and old refresh epochs',()=>{
 const a={week:'2026-12-20',self:false},b={week:a.week,self:false};
 const sections=[{title:'Synthetic steps',rows:[{label:'Average',value:'11,111'}]}],cached={report:a,epoch:3,sections};
 assert.equal(currentWeeklyActivitySections(a,3,cached),sections);
 for(const [report,epoch] of [[b,3],[{...a},3],[a,4],[a,2],[null,3]])assert.equal(currentWeeklyActivitySections(report,epoch,cached),null);
 assert.equal(currentWeeklyActivitySections(a,3,null),null);
 assert.deepEqual(currentWeeklyActivitySections(b,4,{report:b,epoch:4,sections:[]}),[]);
});
