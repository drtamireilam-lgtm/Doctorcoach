// Offline intake audit. Results records are not video observations or algorithm predictions.
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
export function auditLabeledDataset(rows){
 if(!Array.isArray(rows))throw Error('Expected attempt array');
 const ids=new Set(),attemptKeys=new Set(),splits=new Map(),buckets={};
 const counts={attempts:0,recordedMade:0,recordedMissed:0,primaryVerified:0,primaryMade:0,primaryMissed:0,timestampIndexed:0,timestampMissing:0,videoAnalyzed:0,officialAccuracy:null};
 for(const r of rows){
  if(!r||typeof r.id!=='string'||!r.id||!r.event||!r.group||!['squat','bench','deadlift'].includes(r.lift)||![1,2,3].includes(r.attempt)||!['development','holdout'].includes(r.split)||!['made','missed'].includes(r.recordedResult)||!Number.isFinite(r.recordedSignedKg)||!r.recordedSignedKg||!r.labelSource||Math.abs(r.recordedSignedKg)!==r.weightKg||(r.recordedSignedKg>0)!==(r.recordedResult==='made'))throw Error('Invalid result metadata');
  const attemptKey=[r.event,r.group,r.lift,r.attempt].join('|');
  if(ids.has(r.id)||attemptKeys.has(attemptKey))throw Error('Duplicate attempt');
  ids.add(r.id);attemptKeys.add(attemptKey);
  if(splits.has(r.group)&&splits.get(r.group)!==r.split)throw Error('Group leakage: '+r.group);
  splits.set(r.group,r.split);
  if(r.officialResult&&(r.officialResult!==r.recordedResult||!r.primarySource||r.primaryStatus!=='official-score-sheet-agrees'))throw Error('Unverified official label');
  if(r.mediaStatus==='indexed-only'){
   if(!Number.isInteger(r.seconds)||r.seconds<0||!r.video_id||typeof r.video_url!=='string')throw Error('Invalid timestamp index');
   const v=new URL(r.video_url);
   if(v.hostname!=='www.youtube.com'||v.searchParams.get('v')!==r.video_id||v.searchParams.get('t')!==r.seconds+'s')throw Error('Timestamp mismatch');
   counts.timestampIndexed++;
  }else if(r.mediaStatus==='timestamp-missing'){
   if(r.seconds!==null||r.video_url)throw Error('Invented timestamp');
   counts.timestampMissing++;
  }else throw Error('Unknown media status');
  if(r.trace||r.algorithmResult)throw Error('Metadata-only index cannot assert analyzed video or algorithm verdict');
  counts.attempts++;counts[r.recordedResult==='made'?'recordedMade':'recordedMissed']++;
  if(r.officialResult){counts.primaryVerified++;counts[r.officialResult==='made'?'primaryMade':'primaryMissed']++;}
  const b=buckets[r.lift]??={made:0,missed:0,primary:0,timestampIndexed:0};
  b[r.recordedResult]++;b.primary+=Number(Boolean(r.officialResult));b.timestampIndexed+=Number(r.mediaStatus==='indexed-only');
 }
 return {...counts,athleteGroups:splits.size,byLift:buckets,interpretation:'Metadata only; not paired video or judging validation.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(!process.argv[2]) throw Error('Usage: node scripts/audit-labeled-dataset.mjs index.json');
 console.log(JSON.stringify(auditLabeledDataset(JSON.parse(fs.readFileSync(process.argv[2],'utf8'))),null,2));
}
