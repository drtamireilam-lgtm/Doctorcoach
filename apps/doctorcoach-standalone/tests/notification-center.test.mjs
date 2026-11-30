import test from 'node:test';import assert from 'node:assert/strict';
import {notificationGroups,notificationCopy,notificationDismissible,notificationKind} from '../lib/notification-center.ts';
import {workoutRecordNotifications} from '../lib/workout-record-notifications.ts';
const item=(weight,extra={})=>({exerciseId:'barbell-bench',occurrenceId:'bench-1',name:'Private exercise name',unit:'reps',sets:2,workoutSection:'main',results:[{done:true,amount:5,weight,actualRpe:8},{done:false,amount:5,weight:999,actualRpe:8}],...extra});
const session=(id,day,weight,extra={})=>({id,version:1,status:'completed',planMode:'self',programId:null,startedAt:day+'T08:00:00Z',finishedAt:day+'T09:00:00Z',items:[item(weight)],...extra});
const now=new Date('2026-11-30T12:00:00Z');
test('recent record alerts use the finish-screen definition and stable workout IDs without exercise data in text',()=>{
 const history=[session('a','2026-11-18',100),session('b','2026-11-25',90),session('c','2026-11-29',105)];
 const alerts=workoutRecordNotifications(history,now);
 assert.equal(alerts.length,1);assert.equal(alerts[0].id,'record:c');assert.equal(alerts[0].count,2);assert.equal(alerts[0].category,'progress');assert.ok(!alerts[0].text.includes('Private'));assert.ok(!alerts[0].text.includes('105'));
 assert.deepEqual(workoutRecordNotifications(history,now),alerts);
 assert.equal(workoutRecordNotifications([session('first','2026-11-29',105)],now).length,0);
});
test('records exclude unperformed, cancelled, future, incompatible and superseded results',()=>{
 const h=[session('a','2026-11-18',100),session('b','2026-11-29',90),session('b','2026-11-29',200,{version:2,status:'cancelled'}),session('future','2026-12-01',200),session('other','2026-11-29',200,{programId:'different'}),session('tie','2026-11-28',100)];
 assert.deepEqual(workoutRecordNotifications(h,now),[]);
});
test('group counts remain unique; record and appointment copy is localized; persistent tasks cannot be dismissed',()=>{
 const record={id:'record:c',category:'progress',section:'history',text:'Generic',count:2},appointment={id:'appointments:abc',category:'appointments',section:'appointments',text:'Generic'};
 assert.equal(notificationKind(record),'record');assert.equal(notificationGroups([record,appointment,record]).all,2);assert.equal(notificationGroups([record,appointment]).counts.progress,1);
 assert.match(notificationCopy(record,'en').description,/2 new bests/);assert.match(notificationCopy(record,'he').description,/2 שיאים/);
 assert.equal(notificationCopy(appointment,'en').title,'Upcoming appointment');
 for(const id of ['messages:1','appointments:abc','program:one','invalid/abc'])assert.equal(notificationDismissible(id),false);
 assert.equal(notificationDismissible('record:c'),true);assert.equal(notificationDismissible('weekly:2026-11-22'),true);
});
