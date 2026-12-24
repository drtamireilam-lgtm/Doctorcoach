import test from 'node:test';
import assert from 'node:assert/strict';
import {parseProgramDictation,spokenNumber,PROGRAM_DICTATION_LIMIT} from '../lib/program-dictation.ts';
import {parseRestSeconds} from '../lib/rest-prescription.ts';
import {finalizeImport,matchExerciseForRow} from '../lib/program-import.ts';
test('Hebrew conversational example resolves actual values and leaves unspecified weight blank',()=>{
 const p=parseProgramDictation('יום ראשון, אימון חזה ויד אחורית. לחיצת חזה במוט, ארבעה סטים, שמונה חזרות, RPE 8, מנוחה שתי דקות. לאחר מכן לחיצת חזה בשיפוע, שלושה סטים, עשר חזרות, RPE 7.');
 assert.equal(p.rows.length,2);assert.equal(p.unassigned.length,0);assert.deepEqual(p.rows.map(({name,dayId,sets,reps,rpe,rest,weight,issues})=>({name,dayId,sets,reps,rpe,rest,weight,issues})),[
 {name:'לחיצת חזה במוט',dayId:'1',sets:'4',reps:'8',rpe:'8',rest:'120',weight:'',issues:[]},
 {name:'לחיצת חזה בשיפוע',dayId:'1',sets:'3',reps:'10',rpe:'7',rest:'',weight:'',issues:[]}]);
});
test('English prefix and suffix fields, range, decimal, mass, explicit rest and tempo',()=>{
 const p=parseProgramDictation('Monday. Bench press, sets 4, reps eight to ten, RPE seven point five, weight fifty kg, rest two minutes, tempo 3-0-2-0.',{language:'en'});
 const r=p.rows[0];assert.equal(r.name,'Bench press');assert.equal(r.dayId,'2');assert.equal(r.sets,'4');assert.equal(r.reps,'8-10');assert.equal(r.rpe,'7.5');assert.equal(r.weight,'50');assert.equal(r.weightUnit,'kg');assert.equal(r.rest,'120');assert.equal(r.tempo,'3-0-2-0');assert.deepEqual(r.issues,[]);
});
test('Days and sections: warmup and durations, stretch, selected default day',()=>{
 const p=parseProgramDictation('חימום. הליכה 1 סט 5 דקות. מתיחות. מתיחת ירך 2 סטים 30 שניות. יום 7. סקוואט 3 סטים 8 חזרות RPE 8.',{defaultDay:'4'});
 assert.deepEqual(p.rows.map(r=>[r.dayId,r.section,r.reps,r.unit]),[['4','warmup','5','minutes'],['4','stretch','30','seconds'],['7','main','8','reps']]);assert.ok(p.rows.every(r=>!r.issues.length));
});
test('Combined dose, pounds per side, clock rest and spoken decimal',()=>{
 const p=parseProgramDictation('Day 3: bench press 3x8, 100 lb per side, RPE 7.5, rest 1:30',{language:'en'}),r=p.rows[0];
 assert.equal(r.sets,'3');assert.equal(r.reps,'8');assert.equal(r.weight,'100');assert.equal(r.weightUnit,'lb');assert.equal(r.loadBasis,'per-side');assert.equal(r.rest,'1:30');assert.equal(spokenNumber('שבע נקודה חמש'),'7.5');assert.deepEqual(r.issues,[]);
});
test('Missing, ambiguous, contradictory and unknown data need review; never invented',()=>{
 let p=parseProgramDictation('יום ראשון לחיצת חזה. סקוואט 3 סטים 8 חזרות RPE 7 RPE 8 מנוחה 2. יום 8.');
 assert.equal(p.rows[0].name,'לחיצת חזה');assert.equal(p.rows[0].sets,'');assert.ok(p.rows[0].issues.length>=2);assert.equal(p.rows[1].rpe,'');assert.equal(p.rows[1].rest,'');assert.ok(p.rows[1].issues.length>=2);assert.deepEqual(p.unassigned,['יום 8']);
 p=parseProgramDictation('Bench press, 3 sets, 8 reps, RPE 8, weight -5 kg',{language:'en'});assert.equal(p.rows[0].weight,'');assert.ok(p.rows[0].issues.length);
});
test('Explicit supersets stay as notes, individual exercises retained',()=>{
 const p=parseProgramDictation('סופר סט: לחיצת חזה ארבעה סטים שמונה חזרות RPE 8 ואז פרפר 4 סטים 10 חזרות RPE 7. סיום סופר סט. סקוואט 3 סטים 8 חזרות RPE 7.');
 assert.equal(p.rows.length,3);assert.equal(p.rows[0].name,'לחיצת חזה');assert.equal(p.rows[1].name,'פרפר');assert.match(p.rows[0].notes,/סופר־סט 1/);assert.match(p.rows[1].notes,/סופר־סט 1/);assert.equal(p.rows[2].notes,'');
});
test('Local parser enforces limits without silently truncating rows',()=>{
 assert.throws(()=>parseProgramDictation('x'.repeat(PROGRAM_DICTATION_LIMIT+1)));
 assert.throws(()=>parseProgramDictation(Array.from({length:61},()=> 'Bench press 3 sets 8 reps RPE 8').join('\n')));
});
test('Existing import recognition, validation and finalization with sourced values',()=>{
 const p=parseProgramDictation('Day 1. Barbell bench press, four sets, eight reps, RPE 8, rest two minutes. Day 2. Squat, three sets, six to eight reps, RPE 7, weight 60 kg.',{language:'en'});
 const rows=p.rows.map(row=>({...row,...matchExerciseForRow(row.name)})),items=finalizeImport(rows);
 assert.equal(items.length,2);assert.equal(items[0].sets,4);assert.equal(items[0].reps,8);assert.equal(items[0].targetRpe,8);assert.equal(items[0].restSeconds,120);assert.equal(items[0].weightUnspecified,true);assert.equal(items[1].dayId,'2');assert.equal(items[1].reps,6);assert.equal(items[1].repsMax,8);assert.equal(items[1].weight,60);assert.equal(items[1].targetRpe,7);assert.equal(items[0].importSource.sheet,'Program dictation');
 assert.throws(()=>finalizeImport(parseProgramDictation('Bench press',{language:'en'}).rows.map(row=>({...row,...matchExerciseForRow(row.name)}))));
});

test('workout plans preserve fractional loads and keep dictated RIR as a target in its own scale',()=>{
 for(const [text,weight,rpe,rir] of [
  ['Bench press 3 sets 8 reps .5 kg RPE seven and a half','0.5','7.5',''],
  ['לחיצת חזה 3 סטים 8 חזרות שמונים וחצי קילו אר אי אר שתיים וחצי','80.5','','2.5'],
  ['לחיצת חזה 3 סטים 8 חזרות 80 קילו אר פי איי שבע וחצי','80','7.5',''],
 ]){
  const r=parseProgramDictation(text).rows[0];
  assert.deepEqual([r.weight,r.rpe,r.rir,r.issues],[weight,rpe,rir,[]],text);
 }
 for(const value of ['-.5 kg','−0.5 kg','weight -5 kg','- 5 kg']){
  const r=parseProgramDictation('Bench press 3 sets 8 reps '+value+' RPE 7').rows[0];
  assert.equal(r.weight,'',value);assert.ok(r.issues.length,value);
 }
});

test('confirmed program import converts a spoken reserve target once and preserves the fractional load',()=>{
 const rows=parseProgramDictation('Barbell bench press, 3 sets 8 reps .5 kg אר אי אר שתיים וחצי').rows;
 const [item]=finalizeImport(rows.map(row=>({...row,...matchExerciseForRow(row.name)})));
 assert.deepEqual([item.weight,item.effortScale,item.targetRpe],[0.5,'rir',7.5]);
});

test('program review keeps the full spoken mass separate from the exercise name and preserves the source',()=>{
 for(const [text,language,name,weight,unit,basis] of [
  ['Squat one hundred and twenty-five kg 3x8 RPE 7','en','Squat','125','kg',''],
  ['סקוואט מאה עשרים וחמש קילו 3 סטים 8 חזרות RPE 7','he','סקוואט','125','kg',''],
  ['Squat 3x8 RPE 7 weight two hundred and five and a half pounds per side','en','Squat','205.5','lb','per-side'],
  ['סקוואט 3x8 RPE 7 משקל מאה ועשרים וחמש נקודה אפס חמש קילו','he','סקוואט','125.05','kg',''],
  ['Squat 3x8 RPE 7 one hundred point two five kilos','en','Squat','100.25','kg',''],
 ]){
  const [r]=parseProgramDictation(text,{language}).rows;
  assert.deepEqual([r.name,r.weight,r.weightUnit,r.loadBasis,r.sets,r.reps,r.rpe,r.issues,r.sourceRow],
   [name,weight,unit,basis,'3','8','7',[],[text]],text);
  if(unit==='kg'){
   const [item]=finalizeImport([{...r,...matchExerciseForRow(r.name)}]);
   assert.deepEqual([item.weight,item.targetRpe,item.importSource.sourceRow],[Number(weight),7,[text]]);
  }
 }
});

test('dictated conflicting units, side basis or unresolved numbers cannot become a smaller or different load',()=>{
 for(const load of ['100 kg 100 lb','100 פאונד 100 קילו','80 kg per side 80 kg','80 קילו 80 קילו לכל צד',
  'one hundred and 20 kg','מאה ומאתיים קילו','מאה ולא עשרים קילו','80 point two hundred kg','-one hundred kg']){
  const [r]=parseProgramDictation('Squat '+load+' 3x8 RPE 7',{language:'en'}).rows;
  assert.equal(r.weight,'',load);
  assert.ok(r.issues.length,load);
  assert.throws(()=>finalizeImport([{...r,...matchExerciseForRow(r.name)}]),undefined,load);
 }
 const [r]=parseProgramDictation('Squat 3x8 RPE 7 100 kg 100 kilograms').rows;
 assert.deepEqual([r.weight,r.weightUnit,r.issues],['100','kg',[]]);
});

test('hyphenated repetition counts and both range endpoints survive program import',()=>{
 for(const [dose,low,high] of [
  ['3 sets twenty-five reps',25],['3 sets reps twenty-five',25],['3x twenty-five',25],
  ['3 sets twenty-one to twenty-five reps',21,25],['3x twenty-five–thirty-five',25,35],
  ['3 sets 8-10 reps',8,10],['3 סטים עשרים-וחמש חזרות',25],['3 סטים עשרים ואחת עד עשרים וחמש חזרות',21,25],
 ]){
  const [r]=parseProgramDictation('Squat '+dose+' RPE 7',{language:'en'}).rows;
  assert.deepEqual([r.reps,r.issues],[high?low+'-'+high:String(low),[]],dose);
  const [item]=finalizeImport([{...r,...matchExerciseForRow(r.name)}]);
  assert.deepEqual([item.sets,item.reps,item.repsMax,item.unit,item.targetRpe],[3,low,high,'reps',7],dose);
 }
});

test('explicit repetitions override a timed exercise default while unlabelled doses keep it',()=>{
 for(const [text,unit] of [
  ['Suitcase carry 3 sets 8 reps RPE 7','reps'],['נשיאת מזוודה 3 סטים 8 חזרות RPE 7','reps'],
  ['Suitcase carry 3x8 reps RPE 7','reps'],['Suitcase carry 3x8 RPE 7','seconds'],
  ['Suitcase carry 3 sets 8 seconds RPE 7','seconds'],['Walk 3 sets 8 repetitions RPE 7','reps'],
 ]){
  const [r]=parseProgramDictation(text).rows;
  assert.deepEqual(r.issues,[],text);
  const [item]=finalizeImport([{...r,...matchExerciseForRow(r.name)}]);
  assert.deepEqual([item.reps,item.unit],[8,unit],text);
 }
});

test('equal numbers in incompatible dose units require review, including a partial rest duration',()=>{
 for(const dose of ['3 sets 8 reps 8 seconds','3 סטים 8 שניות 8 חזרות','3 sets 8 minutes 8 seconds',
  '3x8 8 seconds','3 sets 8 reps rest 1 minute 8 seconds']){
  const [r]=parseProgramDictation('Squat '+dose+' RPE 7').rows;
  assert.ok(r.issues.length,dose);
  assert.deepEqual([r.reps,r.unit],['',''],dose);
  assert.throws(()=>finalizeImport([{...r,...matchExerciseForRow(r.name)}]));
 }
 const [r]=parseProgramDictation('Squat 3 sets 8 reps 8 seconds rest RPE 7').rows;
 assert.deepEqual([r.reps,r.unit,r.rest,r.issues],['8','reps','8',[]]);
});

test('a detached decimal comma cannot inflate a prescribed load or leave a stale mass unit',()=>{
 for(const [text,language] of [
  ['Squat ,75 kg 3x8 RPE 7','en'],
  ['Squat 3 sets 8 reps ,75 lb per side RPE 7','en'],
  ['Squat 3 sets 8 reps RPE 7 ,75 kg 75 kg','en'],
  ['Squat 3 sets 8 reps,,75 kg RPE 7','en'],
  ['Squat 3 sets 8 reps RPE 7 -,75 kg','en'],
  ['Squat 3 sets 8 reps RPE 7 .,75 kg','en'],
  ['סקוואט 3 סטים 8 חזרות ،75 קילו RPE 7','he'],
  ['סקוואט 3 סטים 8 חזרות ,75 קילו RPE 7','he'],
  ['סקוואט 3 סטים 8 חזרות RPE 7 משקל ,75 ק״ג לכל צד','he'],
 ]){
  const [r]=parseProgramDictation(text,{language}).rows;
  assert.deepEqual([r.weight,r.weightUnit,r.loadBasis,r.sets,r.reps,r.rpe,r.sourceRow],['','','','3','8','7',[text]],text);
  assert.match(r.issues.join(' '),language==='he'?/פסיק/:/comma/i);
  assert.throws(()=>finalizeImport([{...r,...matchExerciseForRow(r.name)}]),undefined,text);
 }
});

test('detached commas in targets, counts, timed doses and rests require coach review',()=>{
 for(const [text,field] of [
  ['Squat 3x8 ,5 RIR','rir'],['סקוואט 3 סטים 8 חזרות ,5 אר פי אי','rpe'],
  ['Squat ,3 sets 8 reps RPE 7','sets'],['Squat ,3x8 RPE 7','sets'],
  ['Squat 3 sets ,5 reps RPE 7','reps'],['Squat 3 sets ,5 seconds RPE 7','reps'],
  ['Squat 3x8 ,5 minutes rest RPE 7','rest'],
 ]){
  const [r]=parseProgramDictation(text).rows;
  assert.equal(r[field],'',text);
  if(field==='reps')assert.equal(r.unit,'');
  assert.ok(r.issues.length,text);
  assert.throws(()=>finalizeImport([{...r,...matchExerciseForRow(r.name)}]));
 }
});

test('confirmed program retains decimal loads, reserve targets and compact field separators',()=>{
 for(const [text,weight] of [
  ['Squat 3 sets 8 reps 0,75 kg RIR 0,5',0.75],
  ['סקוואט 3 סטים 8 חזרות 0,75 קילו אר אי אר 0,5',0.75],
  ['Squat,3 sets,8 reps,75 kg,RIR 0.5',75],
  ['Squat 3 sets, 8 reps, .75 kg, RIR 0.5',0.75],
 ]){
  const [r]=parseProgramDictation(text).rows;
  assert.deepEqual(r.issues,[],text);
  const [item]=finalizeImport([{...r,...matchExerciseForRow(r.name)}]);
  assert.deepEqual([item.sets,item.reps,item.weight,item.effortScale,item.targetRpe],[3,8,weight,'rir',9.5],text);
 }
});

test('balance and body weight names do not consume the set count as a load',()=>{
 for(const [name,dose] of [['שיווי משקל','3 סטים 30 שניות'],['שווי משקל','שלושה סטים שלושים שניות'],['Body weight','3 sets 8 reps'],['Body-weight','three sets eight reps']]){
  const [row]=parseProgramDictation(name+' '+dose+' RPE 7').rows;
  assert.deepEqual([row.name,row.sets,row.weight,row.issues],[name,'3','',[]]);
  const [item]=finalizeImport([{...row,...matchExerciseForRow(row.name)}]);
  assert.equal(item.weightUnspecified,true);
  if(name==='שיווי משקל')assert.equal(item.customExercise.name,name);
 }
 for(const source of ['שיווי משקל 3 סטים 30 שניות משקל 5 קילו','שיווי משקל 5 קילו 3 סטים 30 שניות','Squat weight 5 kg 3x8']){
  const [row]=parseProgramDictation(source+' RPE 7').rows;
  assert.deepEqual([row.name,row.sets,row.weight,row.weightUnit,row.issues],[source.startsWith('Squat')?'Squat':'שיווי משקל','3','5','kg',[]]);
 }
});

test('work duration before a rest instruction stays separate through import',()=>{
 for(const [source,rest] of [['שיווי משקל, 3 סטים 30 שניות מנוחה 2 דקות',120],['Balance 3 sets thirty seconds rest two minutes',120],['Balance 3 sets 30 seconds rest 1:15',75],['Balance 3×30 seconds rest 2:30',150],['Balance 3 sets 30 seconds, 1 minute rest',60]]){
  const [row]=parseProgramDictation(source+' RPE 7').rows;
  assert.deepEqual(row.issues,[],source);
  const [item]=finalizeImport([{...row,...matchExerciseForRow(row.name)}]);
  assert.deepEqual([item.sets,item.reps,item.unit,item.restSeconds,item.targetRpe],[3,30,'seconds',rest,7],source);
 }
});

test('timed shorthand overrides the library unit and preserves a separate rest',()=>{
 for(const [source,reps,unit] of [['Single leg balance 3×30 seconds',30,'seconds'],['Walk 3x30seconds',30,'seconds'],['שיווי משקל 3*2 דקות',2,'minutes'],['Balance three x two minutes',2,'minutes']]){
  const [row]=parseProgramDictation(source+' rest 1 minute RPE 7').rows;
  assert.deepEqual(row.issues,[],source);
  const [item]=finalizeImport([{...row,...matchExerciseForRow(row.name)}]);
  assert.deepEqual([item.sets,item.reps,item.unit,item.restSeconds],[3,reps,unit,60],source);
 }
 for(const dose of ['3x30-45 seconds','3x30 seconds 30 reps','3x30 seconds rest','3x30 seconds rest 2']){
  const [row]=parseProgramDictation('Balance '+dose+' RPE 7').rows;
  assert.ok(row.issues.length,dose);
  assert.throws(()=>finalizeImport([{...row,...matchExerciseForRow(row.name)}]));
 }
});

test('balance rest boundaries preserve adjacent loads and flag ambiguous extra seconds',()=>{
 const [row]=parseProgramDictation('Squat 3 sets 8 reps 30 seconds rest 50 kg RPE 7').rows;
 assert.deepEqual([row.rest,row.weight,row.reps,row.issues],['30','50','8',[]]);
 for(const source of ['Balance 3x30 seconds rest 2 minutes 30 seconds RPE 7','שיווי משקל 3 סטים 30 שניות מנוחה 2 דקות 30 שניות RPE 7']){
  const [ambiguous]=parseProgramDictation(source).rows;
  assert.ok(ambiguous.issues.length);
  assert.deepEqual([ambiguous.rest,ambiguous.reps,ambiguous.unit],['','','']);
  assert.throws(()=>finalizeImport([{...ambiguous,...matchExerciseForRow(ambiguous.name)}]));
 }
});

test('a space after a detached comma cannot inflate a prescribed load or reserve',()=>{
 for(const [text,field] of [
  ['Squat 3 sets 8 reps , 75 lb per side RPE 7','weight'],
  ['סקוואט 3 סטים 8 חזרות ، 75 קילו RPE 7','weight'],
  ['Squat 3x8 , 5 RIR','rir'],['סקוואט 3 סטים 8 חזרות , 5 אר אי אר','rir'],
 ]){
  const [r]=parseProgramDictation(text).rows;
  assert.equal(r[field],'',text);
  assert.deepEqual([r.weightUnit,r.loadBasis,r.sourceRow],['','',[text]]);
  assert.ok(r.issues.length);
  assert.throws(()=>finalizeImport([{...r,...matchExerciseForRow(r.name)}]));
 }
 const [valid]=parseProgramDictation('Squat 3 sets, 8 reps, 75 kg, 5 RIR').rows;
 assert.deepEqual([valid.weight,valid.rir,valid.issues],['75','5',[]]);
});

test('signed suffixes cannot silently become positive effort targets, doses or rest times',()=>{
 for(const [text,field] of [
  ['Deadlift 3 sets 8 reps 0.75 kg -0.5 RIR','rir'],
  ['דדליפט 3 סטים 8 חזרות 0,75 קילו −0,5 אר אי אר','rir'],
  ['Squat 3x8, − 2 RIR 2 RIR','rir'],
  ['Squat 3 sets 8 reps -2 RIR','rir'],
  ['Squat 3 sets 8 reps, - 2 RIR','rir'],
  ['Squat 3 sets 8 reps −two RIR','rir'],
  ['סקוואט 3 סטים 8 חזרות, -שתיים אר אי אר','rir'],
  ['Squat 3 sets 8 reps, -5 RPE','rpe'],
  ['Squat -3x8 RPE 7','sets'],
  ['Squat -3 sets 8 reps RPE 7','sets'],
  ['Squat 3 sets, -8 reps RPE 7','reps'],
  ['Plank 3 sets, −30 seconds RPE 7','reps'],
  ['Squat 3x8 RPE 7 -90 seconds rest','rest'],
 ]){
  const [r]=parseProgramDictation(text,{language:'en'}).rows;
  assert.equal(r[field],'',text);
  if(field==='rir')assert.deepEqual([r.sets,r.reps],['3','8']);
  if(field==='reps'||text.includes('-3x8'))assert.deepEqual([r.reps,r.unit],['','']);
  assert.match(r.issues.join(' '),/negative/i);
  assert.deepEqual(r.sourceRow,[text]);
  assert.throws(()=>finalizeImport([{...r,...matchExerciseForRow(r.name)}]),undefined,text);
 }
});

test('legitimate hyphens, ranges, tempo and zero reserves remain importable',()=>{
 const [r]=parseProgramDictation('Squat - 3 sets 8-10 reps 75 kg 0 RIR tempo 3-0-2-0').rows;
 assert.deepEqual([r.issues,r.sets,r.reps,r.tempo,r.rir],[[],'3','8-10','3-0-2-0','0']);
 const [item]=finalizeImport([{...r,...matchExerciseForRow(r.name)}]);
 assert.deepEqual([item.weight,item.effortScale,item.targetRpe],[75,'rir',10]);
});

test('dictated load grouping cannot silently scale a plan by a thousand',()=>{
 for(const [language,load] of [['en','1,000lb'],['he','משקל 1,000 קילו'],['en','weight 1,250 pounds per side'],['he','2,200 פאונד']]){
  const row=parseProgramDictation('Leg press 3x8, '+load+', RPE 8',{language}).rows[0];
  assert.deepEqual([row.weight,row.weightUnit,row.loadBasis,row.sets,row.reps,row.rpe],['','','','3','8','8'],load);
  assert.match(row.issues.join(' '),language==='he'?/פסיק/:/comma/i);
 }
 for(const [load,value] of [['1000 lb','1000'],['1.250 lb','1.250'],['96,375 kg','96.375']]){
  const row=parseProgramDictation('Leg press 3x8, '+load+', RPE 8',{language:'en'}).rows[0];
  assert.deepEqual([row.weight,row.issues],[value,[]]);
 }
});
test('Decimal minutes in dictated rest survive review and import as whole seconds',()=>{
 for(const [text,seconds] of [
  ['סקוואט 3x8 RPE 7 מנוחה 2.05 דקות',123],
  ['Squat 3x8 RPE 7 rest 4.1 minutes',246],
  ['Squat 3x8 RPE 7 4.15 minutes rest',249]
 ]){
  const [row]=parseProgramDictation(text).rows;
  assert.equal(row.rest,String(seconds),text);
  const [item]=finalizeImport([{...row,...matchExerciseForRow(row.name)}]);
  assert.equal(item.restSeconds,seconds);
  assert.equal(item.targetRpe,7);
 }
 const [fraction]=parseProgramDictation('Squat 3x8 RPE 7 rest 4.01 minutes').rows;
 assert.throws(()=>finalizeImport([{...fraction,...matchExerciseForRow(fraction.name)}]),/Rest/);
});
test('Decimal minutes in manual rest preserve the whole-second and 30-minute limits',()=>{
 assert.equal(parseRestSeconds('4.1 minutes'),246);
 assert.equal(parseRestSeconds('4.15 דקות'),249);
 assert.equal(parseRestSeconds('30 min'),1800);
 for(const raw of ['4.01 min','2.06 דקות','30.05 min','4.1 seconds'])assert.throws(()=>parseRestSeconds(raw),/Rest/,raw);
});

test('a malformed rest clock cannot supply a load or an effort target during import',()=>{
 for(const [text,language] of [
  ['Squat 3x8 rest 0:01:30 kg RPE 8','en'],
  ['סקוואט 3x8 מנוחה 0:01:30 קילו RPE 8','he'],
  ['Squat 3x8 rest 0:01:30kg RPE 8','en'],
  ['Squat 3x8 rest 1:30:05 RPE','en'],
  ['סקוואט 3x8 מנוחה 1:30:05 RIR','he']
 ]){
  const [row]=parseProgramDictation(text,{language}).rows;
  assert.deepEqual([row.rest,row.weight,row.rpe,row.rir],['','',text.endsWith('8')?'8':'',''],text);
  assert.match(row.issues.join(' '),language==='he'?/מנוחה/:/rest/i);
  assert.throws(()=>finalizeImport([{...row,...matchExerciseForRow(row.name)}]),undefined,text);
 }
});

test('reject the entire bad clock while retaining timed work and the explicit RPE',()=>{
 for(const clock of ['1:5','1:90','30:01','0:01:05','1::05','1:30.5','2:30:04.5']){
  const [row]=parseProgramDictation('Balance 3 sets 30 seconds rest '+clock+' RPE 7',{language:'en'}).rows;
  assert.deepEqual([row.sets,row.reps,row.unit,row.rest,row.rpe],['3','30','seconds','','7'],clock);
  assert.match(row.issues.join(' '),/rest/i);
 }
});

test('valid clock rests preserve adjacent explicit weight and target through import',()=>{
 for(const [source,seconds] of [
  ['Squat 3x8 rest 1:30 75 kg RPE 7',90],
  ['סקוואט 3x8 מנוחה: 1 : 05 75 קילו RPE 7',65],
  ['Squat 3x8 rest 30:00, 75 kg RPE 7',1800],
  ['Squat 3x8 rest 0:00 75 kg RPE 7',0]
 ]){
  const [row]=parseProgramDictation(source).rows;
  assert.deepEqual(row.issues,[],source);
  const [item]=finalizeImport([{...row,...matchExerciseForRow(row.name)}]);
  assert.deepEqual([item.restSeconds,item.weight,item.targetRpe],[seconds,75,7],source);
 }
});
