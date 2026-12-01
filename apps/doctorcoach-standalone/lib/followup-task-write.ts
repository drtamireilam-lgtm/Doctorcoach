import type {CareConfig} from './care-store.ts';
import {careConnectionGuard,combineCareGuards,staffRoleGuard} from './care-write-guard.ts';
import {SHIRA_COORDINATOR_EMAIL} from './medical-followup.ts';
import type {StaffIdentity} from './staff.ts';
type Guard={sql:string;args:(string|number)[]};
type Options={appointmentId:string;clientId:string;actor:StaffIdentity;doctorEmail:string;at:string;due:string|null;guard:Guard;changed:boolean;medical:boolean;config:CareConfig};
const snapshot="json_object('version',version,'title',title,'details',details,'assigneeEmail',assignee_email,'dueDay',due_day,'state',state)";
// Explicit coordinator identity already configured by DoctorCoach. Access is never granted by this operation.
export const shiraGuard=(clientId:string,config:CareConfig)=>combineCareGuards(staffRoleGuard(SHIRA_COORDINATOR_EMAIL,'coordinator',config),careConnectionGuard({clientId,email:SHIRA_COORDINATOR_EMAIL,role:'coordinator',scope:'coordinator'},config));
export function followupTaskWrites(db:D1Database,o:Options){
 const {appointmentId,clientId,actor,doctorEmail,at,due,guard,config}=o,email=actor.email.toLowerCase();
 const statements:D1PreparedStatement[]=[];
 const channels=o.medical?['medical','scheduling'] as const:['scheduling'] as const;
 for(const channel of channels){
  if(due){
   const recipient=channel==='medical'?{sql:'1=1',args:[]}:combineCareGuards(shiraGuard(clientId,config),{sql:"EXISTS(SELECT 1 FROM care_tasks m WHERE m.followup_appointment_id=? AND m.client_id=? AND m.channel='medical' AND m.state<>'completed' AND m.due_day IS NOT NULL)",args:[appointmentId,clientId]});
   const title=channel==='medical'?'מעקב רפואי':'תיאום מעקב';
   // No clinical content is ever copied to the scheduling task.
   const details=channel==='medical'?'מעקב לפי מועד שנקבע בייעוץ.':'לתאם מועד חזרה עם המטופל.';
   const assignee=channel==='medical'?doctorEmail:SHIRA_COORDINATOR_EMAIL;
   const date=channel==='medical'?'?':"(SELECT due_day FROM care_tasks m WHERE m.followup_appointment_id=? AND m.client_id=? AND m.channel='medical')";
   // Same date on a later shared summary does not reopen a finished task or undo a manual reschedule.
   statements.push(db.prepare(`INSERT INTO care_tasks(id,client_id,channel,title,details,assignee_email,due_day,state,creator_id,creator_email,updated_by,version,created_at,updated_at,followup_appointment_id)
    SELECT ?,?,?,?,?,?,${date}, 'open',?,?,?,1,?,?,? WHERE (${guard.sql}) AND (${recipient.sql}) AND EXISTS(SELECT 1 FROM care_profiles WHERE user_id=?) AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=? )
    ON CONFLICT(followup_appointment_id,channel) DO UPDATE SET due_day=excluded.due_day,state='open',version=care_tasks.version+1,updated_by=excluded.updated_by,updated_at=excluded.updated_at
    WHERE care_tasks.client_id=excluded.client_id AND care_tasks.channel=excluded.channel AND ((?=1 AND (care_tasks.due_day IS NOT excluded.due_day OR care_tasks.state<>'open')) OR ${channel==='scheduling'?'care_tasks.due_day IS NOT excluded.due_day':'0=1'})`).bind(crypto.randomUUID(),clientId,channel,title,details,assignee,...(channel==='medical'?[due]:[appointmentId,clientId]),actor.userId,email,email,at,at,appointmentId,...guard.args,...recipient.args,clientId,clientId,o.changed?1:0));
  }else if(o.changed){
   statements.push(db.prepare(`UPDATE care_tasks SET state='completed',version=version+1,updated_by=?,updated_at=? WHERE followup_appointment_id=? AND client_id=? AND channel=? AND state<>'completed' AND (${guard.sql})`).bind(email,at,appointmentId,clientId,channel,...guard.args));
  }
  statements.push(db.prepare(`INSERT INTO care_task_events(id,task_id,actor_email,action,snapshot_json,created_at) SELECT id||':'||version,id,updated_by,CASE WHEN version=1 THEN 'created' ELSE ? END,${snapshot},updated_at FROM care_tasks WHERE followup_appointment_id=? AND client_id=? AND channel=? AND updated_at=? AND updated_by=? AND (${guard.sql}) ON CONFLICT(id) DO NOTHING`).bind(due?'followup_date':'followup_closed',appointmentId,clientId,channel,at,email,...guard.args));
 }
 return statements;
}
