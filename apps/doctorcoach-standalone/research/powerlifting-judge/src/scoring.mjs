/** Score a command against independently defined fixture windows; one matching event per label.
 * Boundary is inclusive; explicitly uncertain windows are reported unresolved, not counted pass.
 */
export function scoreCues(events,labels){
 const commands=events.filter(e=>e.kind==='command'),used=new Set(),rows=[];
 for(const label of labels){
  const matches=commands.map((e,i)=>({e,i})).filter(({e,i})=>!used.has(i)&&e.command===label.command&&e.rep===(label.rep??1));
  if(label.status==='unresolved'){for(const m of matches)used.add(m.i);rows.push({command:label.command,outcome:'unresolved'});continue;}
  if(label.status==='abstain'){for(const m of matches)used.add(m.i);rows.push({command:label.command,outcome:matches.length?'false-cue':'justified-abstention'});continue;}
  const selected=matches.find(({e})=>e.t>=label.min&&e.t<=label.max)??matches[0];
  if(!selected){rows.push({command:label.command,outcome:'missed'});continue;}
  used.add(selected.i);rows.push({command:label.command,t:selected.e.t,outcome:selected.e.t<label.min?'early':selected.e.t>label.max?'late':'in-window'});
 }
 for(const [i,e] of commands.entries())if(!used.has(i))rows.push({command:e.command,t:e.t,outcome:labels.some(l=>l.command===e.command&&(l.rep??1)===e.rep)?'duplicate':'unexpected-cue'});
 const counts={};for(const r of rows)counts[r.outcome]=(counts[r.outcome]??0)+1;
 return {rows,counts,passed:rows.every(r=>['in-window','justified-abstention','unresolved'].includes(r.outcome))};
}
