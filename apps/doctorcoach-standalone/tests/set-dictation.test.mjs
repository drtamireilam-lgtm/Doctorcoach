import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSetDictation} from '../lib/set-dictation.ts';
import {joinDictation,readRecognitionEvent,recognitionConstructors,inspectLocalRecognition} from '../lib/consultation-dictation.ts';
import {createSetRecognitionReader,prepareWorkoutBrowserRecognition} from '../lib/training-voice-recognition.ts';
import {automaticSetDraft,previewNextSetLoad} from '../lib/set-load.ts';
const opts={unit:'reps',displayUnit:'kg'};
test('Hebrew and English report actual weight, reps, effort',()=>{
 for(const text of ['עשיתי 80 קילו, 8 חזרות, RPE 7','I did 80 kg, 8 reps, RPE 7','עשיתי שמונים קילו שמונה חזרות אר פי אי שבע']){
  assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:80,amount:8,actualRpe:7}});
 }
});
test('Half effort, spoken values, pounds and explicit weight label',()=>{
 assert.deepEqual(parseSetDictation('weight 80 reps 8 RPE seven point five',opts),{ok:true,values:{weight:80,amount:8,actualRpe:7.5}});
 const p=parseSetDictation('100 lb 8 reps RIR 2',opts);assert.equal(p.values.weight,45.359237);assert.equal(p.values.actualRpe,8);
});
test('Conflicting, missing and negated numbers cannot be silently saved',()=>{
 for(const text of ['80 kg 8 reps','80 kg 8 reps RPE 7 RPE 8','80 kg 8 reps RPE 7 not 8','80 kg 8 reps RPE 7 and 90 kg','80 kg 8 reps target RPE 7','80 kg 8 reps RPE -7','80 kg 8 reps RPE 7.2','80 kg 0 reps RPE 7','2000 kg 8 reps RPE 7','80 kg 8 reps RPE 7 pain 5'])assert.equal(parseSetDictation(text,opts).ok,false,text);
});
test('Time values and explicit units are matched without confusing repetitions',()=>{
 assert.deepEqual(parseSetDictation('0 kg 2 minutes RPE 6',{unit:'seconds',displayUnit:'kg'}),{ok:true,values:{weight:0,amount:120,actualRpe:6}});
 assert.equal(parseSetDictation('0 kg 2 minutes RPE 6',opts).reason,'unit');
 assert.equal(parseSetDictation('0 kg 90 seconds RPE 6',{unit:'minutes',displayUnit:'kg'}).reason,'invalid');
});
test('Decimal minutes in a set report must resolve to whole seconds',()=>{
 const seconds={...opts,unit:'seconds'};
 for(const [text,amount] of [
  ['0 kg 2.05 minutes RPE 6',123],['0 kg minute 2.05 RPE 6',123],['0 קילו 4,15 דקות RPE 6',249],
  ['0 kg four point one minutes RPE 6',246],['0 קילו ארבע נקודה אחת דקות RPE 6',246],
  ['0 kg 60 minutes RPE 6',3600]
 ])assert.deepEqual(parseSetDictation(text,seconds),{ok:true,values:{weight:0,amount,actualRpe:6}},text);
 for(const text of ['0 kg 4.01 minutes RPE 6','0 קילו 2.06 דקות RPE 6','0 kg 60.05 minutes RPE 6','0 kg 2.05 seconds RPE 6'])
  assert.deepEqual(parseSetDictation(text,seconds),{ok:false,reason:'invalid'},text);
});
test('Per-side and total load ambiguity is blocked',()=>{
 assert.equal(parseSetDictation('20 kg per side 8 reps RPE 7',opts).reason,'basis');
 assert.equal(parseSetDictation('20 kg total 8 reps RPE 7',{...opts,perSide:true}).reason,'basis');
 assert.deepEqual(parseSetDictation('20 kg לכל צד 8 חזרות RPE 7',{...opts,perSide:true}),{ok:true,values:{weight:20,amount:8,actualRpe:7}});
});
test('Existing next-set calculation consumes actual report; pain and target remain independent',()=>{
 const result=parseSetDictation('60 kg 10 reps RPE 6',opts);assert.equal(result.ok,true);
 const item={exerciseId:'bench',sets:2,reps:10,unit:'reps',weight:60,name:'Bench',notes:'',targetRpe:8,workoutSection:'main',results:[{done:false,amount:10,weight:60,actualRpe:null,painDuring:null},{done:false,amount:10,weight:60,actualRpe:null,painDuring:null}]};
 const draft={...item.results[0],...result.values,targetRpe:8};
 assert.ok(previewNextSetLoad(item,0,{before:0,after:null},draft,0).weight>60);
 assert.equal(previewNextSetLoad(item,0,{before:0,after:null},{...draft,painDuring:4},0).weight,null);
});

test('all accepted RIR labels convert reserves once, including Hebrew speech spellings and conjunctions',()=>{
 for(const label of ['RIR','R.I.R.','אר אי אר','אר איי אר','אראיאר','ואר אי אר','ו־אר איי אר']){
  for(const [spoken,rpe] of [['0',10],['2',8],['2.5',7.5]]){
   const text='80 קילו 8 חזרות '+label+' '+spoken;
   assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:80,amount:8,actualRpe:rpe}},text);
  }
 }
 assert.equal(parseSetDictation('80 קילו 8 חזרות 2 אר אי אר',opts).values.actualRpe,8);
 assert.equal(parseSetDictation('80 קילו 8 חזרות אר פי אי 2',opts).values.actualRpe,2);
 assert.equal(parseSetDictation('80 קילו 8 חזרות אר אי אר 10',opts).ok,false);
});

test('half steps and sub-kilogram values survive voice and keyboard review',()=>{
 for(const text of ['.5 kg 8 reps RPE seven and a half','משקל 0.5 קילו 8 חזרות אר פי אי שבע וחצי','weight .5 kg 8 reps RIR two and a half']){
  assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:0.5,amount:8,actualRpe:7.5}},text);
 }
 assert.equal(parseSetDictation('שמונים וחצי קילו שמונה חזרות אר פי אי 7 וחצי',opts).values.weight,80.5);
 for(const text of ['-.5 kg 8 reps RPE 7','..5 kg 8 reps RPE 7','80 kg 8.5 reps RPE 7','80 kg 8 reps RPE 7.5 and a half','80 kg 8 reps RPE 7 וחצי RIR 2','80 kg 8 reps RPE 7 and 8']){
  assert.equal(parseSetDictation(text,opts).ok,false,text);
 }
});

test('ambiguous decimal punctuation cannot silently become a whole load or effort',()=>{
 for(const t of ['80 kg 8 reps RIR.5','80 kg 8 reps R.P.E.7',',5 kg 8 reps RPE 7','80 kg 8 reps RPE.5']){
  assert.equal(parseSetDictation(t,opts).ok,false,t);
 }
 assert.equal(parseSetDictation('80 kg,8 reps,R.I.R. .5',opts).values.actualRpe,9.5);
 assert.equal(parseSetDictation('80,5 kg,8 reps,RPE 7,5',opts).values.weight,80.5);
});

test('a leading comma after speech or a pause cannot inflate a load, count or effort',()=>{
 for(const text of [
  'I did ,5 kg 8 reps RPE 7','עשיתי ,5 קילו 8 חזרות אר פי אי 7',
  '8 reps and ,5 lb RIR 2','80 kg ,5 reps RPE 7','80 קילו 8 חזרות ,5 אר אי אר',
  '80 kg 8 reps,,5 RIR',',5 kg 8 reps RPE 7',
 ])assert.deepEqual(parseSetDictation(text,opts),{ok:false,reason:'decimal'},text);
 for(const text of ['I did 0,5 kg,8 reps,RIR 0,5','עשיתי 0.5 קילו,8 חזרות,אר אי אר 0.5']){
  assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:0.5,amount:8,actualRpe:9.5}},text);
 }
});

test('a detached Arabic comma cannot inflate a live weight, count, duration or reserve',()=>{
 for(const [text,unit='reps'] of [
  ['עשיתי ،75 קילו 8 חזרות RPE 7'],['،75 kg 8 reps RPE 7'],
  ['80 קילו ،5 חזרות RPE 7'],['80 kg 8 reps ،5 RIR'],
  ['80 קילו 8 חזרות ،5 אר אי אר'],['80 kg 8 reps,،5 RIR'],
  ['0 kg ،5 minutes RPE 7','seconds'],['0 קילו ،5 שניות RPE 7','seconds'],
 ])assert.deepEqual(parseSetDictation(text,{...opts,unit}),{ok:false,reason:'decimal'},text);
});

test('corrected fractions and compact field separators retain actual effort for next-set preview',()=>{
 for(const text of ['80 kg،8 reps،0.5 RIR','80 קילו،8 חזרות،0,5 אר אי אר']){
  const report=parseSetDictation(text,opts);
  assert.deepEqual(report,{ok:true,values:{weight:80,amount:8,actualRpe:9.5}},text);
  const item={exerciseId:'bench',unit:'reps',targetRpe:8,results:[{done:false,amount:8},{done:false,amount:8}]};
  const preview=previewNextSetLoad(item,0,{before:0,after:null},report.values,0);
  assert.ok(preview.weight>0&&preview.weight<80);
  assert.equal(item.targetRpe,8);
 }
});

test('spoken hundreds with explicit mass, half steps and natural connectors reach set review',()=>{
 for(const [text,weight] of [
  ['עשיתי מאה ועשרים קילו שמונה חזרות אר פי אי שבע וחצי',120],
  ['מאה עשרים וחמש וחצי קילו שמונה חזרות אר אי אר שתיים וחצי',125.5],
  ['מאתיים וחצי קילו 8 חזרות RPE 7.5',200.5],
  ['שלוש מאות ועשר קילו 8 חזרות RPE 7.5',310],
  ['I did one hundred kilos for eight reps at RPE seven and a half',100],
  ['weight one hundred and twenty-five and a half kg for 8 reps at RIR 2.5',125.5],
  ['two hundred twenty five pounds for eight repetitions at RPE 7.5',225*0.45359237],
  ['90 kg for 8 reps at RPE 7.5',90],
 ])assert.deepEqual(parseSetDictation(text,{...opts,displayUnit:'lb'}),{ok:true,values:{weight,amount:8,actualRpe:7.5}},text);
});

test('natural phrasing still rejects corrections, competing loads, targets and misplaced connectors',()=>{
 for(const text of [
  'one hundred kg and twenty kg for eight reps at RPE 7',
  'weight 80,one hundred kg 8 reps RPE 7','משקל 80,מאה ועשרים קילו 8 חזרות RPE 7',
  'one hundred and 20 kg 8 reps RPE 7','one hundred hundred kg 8 reps RPE 7',
  'מאה ומאתיים קילו 8 חזרות RPE 7','מאה ולא עשרים קילו 8 חזרות RPE 7',
  'one hundred kg for eight reps at target RPE 7','one hundred kg for eight reps at RPE 7 not 8',
  'one hundred kg for eight reps at RPE 7 and pain 3','for 100 kg 8 reps RPE 7',
  '100 kg at 8 reps for RPE 7','one hundred kilos per side for 8 reps at RPE 7',
  'one hundred kg for eight minutes at RPE 7','one hundred kg for eight reps at RPE 7 at',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
});

test('after a display unit change, only an explicit mass can resolve an in-progress report',()=>{
 for(const [bare,kg,lb] of [
  ['weight 125 reps 8 RIR 3.5','kg','lb'],
  ['משקל 125 חזרות 8 אר אי אר 3.5','קילו','פאונד'],
 ]){
  for(const displayUnit of ['kg','lb']){
   const settings={...opts,displayUnit,requireMassUnit:true};
   assert.deepEqual(parseSetDictation(bare,settings),{ok:false,reason:'massUnit'});
   for(const [label,weight] of [[kg,125],[lb,56.69904625]]){
    assert.deepEqual(parseSetDictation(bare.replace('125','125 '+label),settings),
     {ok:true,values:{weight,amount:8,actualRpe:6.5}});
   }
   assert.equal(parseSetDictation(bare,{...opts,displayUnit}).values.weight,displayUnit==='kg'?125:56.69904625);
  }
 }
});

test('spoken fractional loads keep individual digits and leading zeros before an explicit mass unit',()=>{
 for(const [phrase,weight] of [
  ['one hundred point five kg',100.5],['שלוש מאות נקודה חמש קילו',300.5],
  ['one hundred and twenty-five point two five kilos',125.25],
  ['מאה עשרים וחמש נקודה שתיים חמש קילו',125.25],
  ['eighty point zero five kg',80.05],['שמונים נקודה אפס חמש קילו',80.05],
  ['80 point one two five kg',80.125],['80 נקודה אחת שתיים חמש קילו',80.125],
  ['two hundred point 25 pounds',200.25*0.45359237],
  ['three hundred and five point 5 kg',305.5],
  ['one hundred point twenty five kg',100.25],
 ]){
  assert.deepEqual(parseSetDictation(phrase+' 8 reps RIR 2.5',{...opts,displayUnit:'lb',requireMassUnit:true}),
   {ok:true,values:{weight,amount:8,actualRpe:7.5}},phrase);
 }
});

test('fractional loads never join separate fields, corrections or an ambiguous decimal',()=>{
 for(const phrase of [
  '80 point two hundred kg','80 point hundred kg','שמונים נקודה שלוש מאות קילו',
  '80 point two חמש kg','80 נקודה שתיים five קילו','one hundred point מאה kg',
  'weight 80 point two five','one hundred point two, five kg','80 point two and five kg',
  'one hundred point two point five kg','80 point five and a half kg','80 point zero five kg and 70 kg',
  'weight 80,one hundred point five kg','80 point two five kg target','מאה נקודה שתיים לא חמש קילו',
  'שמונים נקודה שתיים, חמש קילו','80 point one two five six kg','80 point two five minutes',
 ])assert.equal(parseSetDictation(phrase+' 8 reps RPE 7',opts).ok,false,phrase);
});

test('Hebrew count and effort prefixes reach review with actual RPE or RIR',()=>{
 for(const text of [
  'עשיתי 80 קילו ל-8 חזרות ב-RPE 7.5',
  'עשיתי 80 קילו ל-8 חזרות ב-RPE של 7.5',
  '80 קילו לשמונה חזרות באר אי אר של שתיים וחצי',
  '80 ק״ג ל־8 חזרות ב־R.I.R. 2.5',
  '80 קילו ל8 חזרות בRPE 7 וחצי',
  'שמונים קילו לשמונה חזרות באר פי אי שבע וחצי',
  '80 קילו, לשמונה חזרות, באר אי אר שתיים וחצי',
  '80 קילו ל 8 חזרות ב RPE 7.5',
 ])assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:80,amount:8,actualRpe:7.5}},text);
});

test('English reports can name the actual effort with an article or of',()=>{
 for(const text of [
  'I did 80 kg for eight reps at an RPE of seven and a half',
  '80 kg, 8 reps, at an RIR of 2.5',
  '80 kg for 8 reps at RPE of 7.5',
  '80 kg 8 reps RIR of two and a half',
 ])assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:80,amount:8,actualRpe:7.5}},text);
});

test('connectors cannot hide negative values, targets, extra fields or ambiguous punctuation',()=>{
 for(const text of [
  '80 קילו -8 חזרות ב-RPE 7','80 קילו ל--8 חזרות ב-RPE 7','80 קילו ל-8 חזרות ב-RPE -7',
  '80 קילו ל-8 חזרות ביעד RPE 7','80 קילו ל-8 חזרות ב-RIR.5','80 קילו ל-8 חזרות ב-RPE 7 וכאב 3',
  'לשמונה חזרות 80 קילו ב-RPE 7','80 קילו ב-RPE 7 ל-8 חזרות','80 קילו ל-8 חזרות ב-RPE 7 ב-RPE 8',
  '80 kg for 8 reps at an RPE target of 7','80 kg for 8 reps at an RIR of ,5',
  '80 kg for 8 reps at an RIR of -2','80 kg at an RPE of 7 for 8 reps','80 kg 8 reps at an RPE of 7 not 8',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
});

test('repetitions before an explicit load and actual effort reach the same review in both languages',()=>{
 for(const text of [
  'עשיתי שמונה חזרות עם שמונים קילו ב-RPE 7.5',
  'עשיתי 8 חזרות ב-80 קילו ב-RIR של 2.5',
  '8 חזרות ב־80 ק״ג באר פי אי שבע וחצי',
  '8 חזרות ב-80ק״ג ב-RPE 7.5',
  '8 חזרות במשקל 80 קילו ב-RPE 7.5',
  '8 חזרות בשמונים קילו, ב־RPE 7,5',
  'I did 8 reps at 80 kg at RPE 7.5',
  'I did eight repetitions with eighty kilos at an RIR of two and a half',
  '8 reps, with 80 kg, RPE 7.5',
 ])assert.deepEqual(parseSetDictation(text,{...opts,displayUnit:'lb',requireMassUnit:true}),
  {ok:true,values:{weight:80,amount:8,actualRpe:7.5}},text);
 assert.deepEqual(parseSetDictation('8 חזרות במאה עשרים וחמש נקודה שתיים חמש קילו באר אי אר שלוש וחצי',opts),
  {ok:true,values:{weight:125.25,amount:8,actualRpe:6.5}});
 assert.deepEqual(parseSetDictation('8 reps with 100 lb per side at RPE 6',{...opts,perSide:true}),
  {ok:true,values:{weight:45.359237,amount:8,actualRpe:6}});
});

test('repetitions-first connectors cannot conceal an extra number, wrong unit, target or correction',()=>{
 for(const text of [
  '8 reps with 80 at RPE 7','8 reps with weight 80 at RPE 7','8 reps at -80 kg at RPE 7',
  '8 reps at 80 kg at target RPE 7','8 reps at 80 kg at RPE 7 not 8','8 reps with 80 kg per side at RIR 2',
  '8 reps with 80 kg at RPE 7 and pain 3','8 reps with 80 kg at 90 kg RPE 7','8 reps with ,5 kg at RPE 7',
  '8 reps at RPE 7 with 80 kg','8 minutes with 80 kg at RPE 7','8 reps with 80 kg at RPE 7 RIR 2',
  '8 חזרות ב--80 קילו ב-RPE 7','8 חזרות ב -80 קילו ב-RPE 7','8 חזרות ב-80 קילו ביעד RPE 7',
  '8 חזרות ב-80 קילו ב-RPE 7 ולא 8','8 חזרות ב-80 קילו ב-RPE -7','8 חזרות ב-80 קילו ב-90 קילו RPE 7',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
});

test('a separated decimal mark cannot turn half a reserve into five or inflate a load',()=>{
 for(const text of [
  '100 kg 8 reps . 5 RIR','100 קילו 8 חזרות . 5 אר אי אר',
  '100 kg 8 reps , 5 RIR','100 קילו 8 חזרות ، 5 אר אי אר',
  'I did . 75 kg 8 reps RPE 7','עשיתי , 75 קילו 8 חזרות RPE 7',
  '. 5 kg 8 reps RPE 7','100 kg . 5 reps RPE 7','100 kg 8 reps ,\u00a05 RPE',
 ])assert.deepEqual(parseSetDictation(text,opts),{ok:false,reason:'decimal'},text);
 for(const text of ['100 kg, 8 reps. 0.5 RIR','100 קילו, 8 חזרות, 0,5 אר אי אר','100 kg 8 reps .5 RIR']){
  assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:8,actualRpe:9.5}},text);
 }
 assert.equal(parseSetDictation('100 kg. 8 reps, 5 RIR',opts).values.actualRpe,5);
});

test('spoken reps in reserve stay separate from completed reps and drive the next load',()=>{
 const item={exerciseId:'bench',sets:2,reps:8,unit:'reps',weight:80,name:'Bench',notes:'',targetRpe:8,workoutSection:'main',results:Array.from({length:2},()=>({done:false,amount:8,weight:80,actualRpe:null,painDuring:null}))};
 for(const text of ['80 kg for 8 reps with three and a half reps in reserve','עשיתי 80 קילו ל־8 חזרות עם שלוש וחצי חזרות ברזרבה','8 reps with 80 kg, 3.5 repetitions in reserve','8 חזרות ב־80 קילו, 3,5 חזרות ברזרבה']){
  const report=parseSetDictation(text,opts);
  assert.deepEqual(report,{ok:true,values:{weight:80,amount:8,actualRpe:6.5}},text);
  const draft={...item.results[0],...report.values,targetRpe:8};
  assert.ok(previewNextSetLoad(item,0,{before:0,after:null},draft,0).weight>80);
 }
});

test('explicit reserve labels work with singular, zero and half a rep',()=>{
 for(const [phrase,rpe] of [['one rep in reserve',9],['1 חזרה ברזרבה',9],['zero reps in reserve',10],['אפס חזרות ברזרבה',10],['0.5 reps in reserve',9.5],['0,5 חזרות ברזרבה',9.5]]){
  assert.deepEqual(parseSetDictation('80 kg 8 reps, '+phrase,opts),{ok:true,values:{weight:80,amount:8,actualRpe:rpe}},phrase);
 }
});

test('reserve wording cannot supply the performed count, overwrite effort or conceal a correction',()=>{
 for(const text of [
  '80 kg 2 reps in reserve','80 קילו שתי חזרות ברזרבה','80 kg 2 reps in reserve RPE 8',
  '80 kg 8 reps with 2 reps','80 kg 8 reps with -2 reps in reserve','80 kg 8 reps with 10 reps in reserve',
  '80 kg 8 reps target 2 reps in reserve','80 kg 8 reps 2 reps in reserve RIR 2',
  '80 kg 8 reps . 5 reps in reserve','80 kg 8 reps with ,5 reps in reserve',
  '80 kg 8 reps 2 reps in reserve not 3','80 קילו 8 חזרות עם שתי חזרות ברזרבה ולא שלוש',
  '80 קילו 8 חזרות עם יעד שתי חזרות ברזרבה','80 kg 8 reps with RPE 8',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
 assert.equal(parseSetDictation('0 kg 30 seconds 2 reps in reserve',{...opts,unit:'seconds'}).ok,false);
});

test('a spoken half rep in reserve converts to actual RPE once and lowers the next load',()=>{
 const item={exerciseId:'bench',sets:2,reps:8,unit:'reps',weight:80,name:'Bench',notes:'',targetRpe:8,workoutSection:'main',results:Array.from({length:2},()=>({done:false,amount:8,weight:80,actualRpe:null,painDuring:null}))};
 for(const text of [
  '80 kg for 8 reps with half a rep in reserve','8 reps with 80 kg, half a repetition in reserve',
  '80 קילו ל־8 חזרות עם חצי חזרה ברזרבה','שמונה חזרות בשמונים קילו עם חצי חזרה ברזרבה',
  '80 kg 8 reps RIR half','80 קילו 8 חזרות אר אי אר חצי','80 kg 8 reps ½ RIR','80 קילו 8 חזרות ½ חזרה ברזרבה',
 ]){
  const report=parseSetDictation(text,opts);
  assert.deepEqual(report,{ok:true,values:{weight:80,amount:8,actualRpe:9.5}},text);
  const draft={...item.results[0],...report.values,targetRpe:8};
  const next=previewNextSetLoad(item,0,{before:0,after:null},draft,0);
  assert.ok(next.weight>0&&next.weight<80);
  assert.equal(item.targetRpe,8);
 }
});

test('compact half marks on mobile preserve the weight and actual effort',()=>{
 for(const text of ['80½ kg 8 reps RPE 7½','80½ קילו 8 חזרות אר פי אי 7½','80½ kg 8 reps with 2½ reps in reserve']){
  assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:80.5,amount:8,actualRpe:7.5}},text);
 }
});

test('a half cannot hide a conflicting field, target, negative sign or incomplete repetition',()=>{
 for(const text of [
  '80 kg half a rep in reserve','80 kg 8 reps half a rep','80 kg 8 reps with half a rep in reserve RPE 7',
  '80 kg 8 reps target half a rep in reserve','80 kg 8 reps RIR -½','80 kg 8 reps RIR -half',
  '80 kg 8 reps with 2 half a rep in reserve','80 קילו 8 חזרות עם חצי חזרה ברזרבה ולא אחת',
  '80½½ kg 8 reps RPE 7','80.5½ kg 8 reps RPE 7','80 kg 8½ reps RPE 8','80 kg 8 reps RPE 10½',
  '80 kg 8 reps RIR 2 ½','80 kg 8 reps RPE 7.5½','80 kg 8 reps RIR ½ RPE 9½',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
 assert.equal(parseSetDictation('0 kg 30 seconds with half a rep in reserve',{...opts,unit:'seconds'}).ok,false);
});

test('actual RPE may explicitly use a ten-point scale in speech or keyboard input',()=>{
 for(const text of [
  'I did 100 kilograms for 8 reps at an RPE of six and a half out of ten',
  '100 kg 8 reps R.P.E. 6.5 out of 10.',
  '8 reps with 100 kg at RPE 6½/10',
  'עשיתי מאה קילו לשמונה חזרות באר פי אי שש וחצי מתוך עשר',
  '100 קילו 8 חזרות ב-RPE של 6,5 מתוך 10',
  '100 קילו 8 חזרות RPE 6.5 / 10',
 ])assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:8,actualRpe:6.5}},text);
});

test('ten-point effort notation cannot absorb pain, targets, other scales or competing values',()=>{
 for(const text of [
  '100 kg 8 reps RIR 2/10','100 kg 8 reps 6 out of ten','100 kg 8 reps RPE 6/8',
  '100 kg 8 reps target RPE 6/10','100 kg 8 reps RPE 6/10 pain 3/10','100 kg 8 reps RPE 6/10 kg',
  '100 kg 8 reps RPE 6/10.5','100 kg 8 reps RPE 6/100','100 kg 8 reps RPE 6/10 RPE 8',
  '100 kg 8 reps RPE 6/10 and 7','100 kg 8 reps RPE 6.25/10','100 kg 8 reps RPE 0/10',
  '100 קילו 8 חזרות כאב שש מתוך עשר','100 קילו 8 חזרות יעד RPE 6 מתוך 10',
  '100 קילו 8 חזרות אר אי אר שתיים מתוך עשר','100 קילו 8 חזרות RPE שש מתוך עשר ולא שבע',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
});

test('single-set shorthand supports spoken multipliers and compact keyboard reports',()=>{
 for(const text of [
  '100kgx8 @ RPE 6.5','100 ק״ג × 8 @ RPE 6,5','100 KG X 8 reps @RPE6½',
  'I did one hundred kilos times eight reps at an RPE of six and a half out of ten',
  'עשיתי מאה קילו כפול שמונה חזרות באר פי אי שש וחצי מתוך עשר',
  'מאה קילו כפול שמונה ב־RPE שש וחצי','100 kg 8 reps @ RPE 6.5',
 ])assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:8,actualRpe:6.5}},text);
});

test('single-set shorthand keeps explicit units, decimal loads and reserves',()=>{
 assert.deepEqual(parseSetDictation('100lbs×8@RIR2',{...opts,requireMassUnit:true}),{ok:true,values:{weight:45.359237,amount:8,actualRpe:8}});
 assert.deepEqual(parseSetDictation('82,5 קילו כפול שש אר אי אר שתיים וחצי',{...opts,displayUnit:'lb'}),{ok:true,values:{weight:82.5,amount:6,actualRpe:7.5}});
});

test('single-set shorthand never infers multi-set plans, time, missing units or effort labels',()=>{
 for(const text of [
  '3x8 @ RPE 6','weight 100 x 8 RPE 6','8x100kg @ RPE 6','100kgx3x8 RPE 6',
  '100kgx8 @ 6','100kgx8 @ RPE 6/8','100kgx8 @ target RPE 6','100kgx8 pain 6 RPE 7',
  '100kgx8.5 RPE 6','100kgx-8 RPE 6','100kgx8 @ RIR 2 RPE 6','100kgx8 7 reps RPE 6',
  '100 קילו כפול שמונה סטים RPE 6','100 קילו כפול שמונה יעד RPE 6','100 קילו כפול שמונה כאב 6',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
 assert.equal(parseSetDictation('100kgx8 @ RPE 6',{...opts,unit:'seconds'}).ok,false);
});

test('single-set shorthand corrections recalculate the next suggestion and preserve a manual choice',()=>{
 const item={exerciseId:'bench',sets:2,reps:8,unit:'reps',weight:100,targetRpe:8,workoutSection:'main',results:Array.from({length:2},()=>({done:false,amount:8,weight:100,actualRpe:null,painDuring:null}))};
 const session={before:0,after:null};
 const manual={...item.results[1],targetRpe:8,weight:102,weightSource:'manual'};
 for(const [effort,expected] of [[6,105],[8,100]]){
  const report=parseSetDictation('100kgx8 @ RPE '+effort,opts);
  assert.equal(report.ok,true);
  const draft={...item.results[0],...report.values,targetRpe:8};
  assert.equal(previewNextSetLoad(item,0,session,draft,2.5).weight,expected);
  item.results[0]={...draft,done:true};
  assert.equal(automaticSetDraft(item,1,session,manual).weight,102);
  assert.equal(item.targetRpe,8);
 }
});

test('spoken effort on an explicit ten-point scale reaches review as actual RPE',()=>{
 for(const text of [
  'I did one hundred kilos for eight reps at an effort of six and a half out of ten',
  '100kg × 8 @ effort 6.5/10','8 reps with 100 kg, actual effort: 6½ out of 10',
  'עשיתי מאה קילו לשמונה חזרות במאמץ של שש וחצי מתוך עשר',
  '100 קילו 8 חזרות רמת מאמץ 6,5 מתוך 10','8 חזרות עם 100 קילו ומאמץ בפועל 6.5/10',
 ])assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:8,actualRpe:6.5}},text);
});

test('effort needs its own ten-point scale and cannot hide other ratings',()=>{
 for(const text of [
  '100 kg 8 reps effort 6','100 kg 8 reps effort 6/8','100 kg 8 reps effort 6/100',
  '100 kg 8 reps target effort 6/10','100 kg 8 reps pain 6/10','100 kg 8 reps effort 6/10 pain 2/10',
  '100 kg 8 reps RIR 2 effort 6/10','100 kg 8 reps effort 6/10 RPE 7','100 kg 8 reps effort 6.25/10',
  '100 קילו 8 חזרות מאמץ 6','100 קילו 8 חזרות יעד מאמץ 6 מתוך עשר',
  '100 קילו 8 חזרות כאב במאמץ 6 מתוך 10','100 קילו 8 חזרות מאמץ 6 מתוך 10 ולא 7',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
});

test('a comma that could group thousands must be clarified before reviewing a set',()=>{
 for(const [text,displayUnit] of [
  ['1,000lb × 8 @ RPE 6','kg'],['weight 1,250 pounds 8 reps RIR 2','kg'],
  ['משקל 1,000 קילו 8 חזרות אר פי אי 6','lb'],['8 חזרות ב-2,200 פאונד ב-RPE 6','kg'],
  ['load 1,250 8 reps RPE 6','lb'],
 ])assert.deepEqual(parseSetDictation(text,{...opts,displayUnit}),{ok:false,reason:'loadComma'},text);
 for(const [load,weight] of [['1000 lb',1000*0.45359237],['1.000 lb',0.45359237],['0,125 kg',0.125],['96,375 kg',96.375],['1,250 kg',1.25],['1,2500 lb',1.25*0.45359237]]){
  assert.deepEqual(parseSetDictation(load+',8 reps, RPE 6,5',opts),{ok:true,values:{weight,amount:8,actualRpe:6.5}},load);
 }
});

test('mobile spacing after an undotted effort label cannot turn a decimal into a whole rating',()=>{
 for(const text of [
  '100kgx8 @ RIR. 5','100 kg 8 reps R I R.\u00a05.',
  '100 קילו 8 חזרות ב־RIR. 5','100 kg 8 reps RPE. 5',
 ])assert.deepEqual(parseSetDictation(text,opts),{ok:false,reason:'decimal'},text);
 for(const [label,actualRpe] of [['RIR 5',5],['R.I.R. 5',5],['R.P.E. 7',7],['RIR. 0.5',9.5],['RIR .5',9.5],['RIR 0,5',9.5]]){
  assert.deepEqual(parseSetDictation('100 kg 8 reps '+label,opts),{ok:true,values:{weight:100,amount:8,actualRpe}},label);
 }
});

test('clarified half reserve restores the next load without overwriting a manual selection',()=>{
 const item={exerciseId:'bench',sets:2,reps:8,unit:'reps',weight:100,targetRpe:8,workoutSection:'main',results:Array.from({length:2},()=>({done:false,amount:8,weight:100,actualRpe:null,painDuring:null}))};
 const session={before:0,after:null};
 const report=parseSetDictation('100kgx8 @ RIR 0.5',opts);
 assert.equal(report.ok,true);
 const draft={...item.results[0],...report.values,targetRpe:8};
 assert.equal(previewNextSetLoad(item,0,session,draft,0).weight,96.25);
 item.results[0]={...draft,done:true};
 const manual={...item.results[1],targetRpe:8,weight:97,weightSource:'manual'};
 assert.equal(automaticSetDraft(item,1,session,manual).weight,97);
 assert.equal(item.targetRpe,8);
});

test('a half after an explicit mass unit belongs to the load in Hebrew and English',()=>{
 for(const [text,weight] of [
  ['עשיתי מאה קילו וחצי לשמונה חזרות באר פי אי שש',100.5],
  ['משקל 100 ק״ג וחצי, 8 חזרות, RIR 4',100.5],
  ['I did one hundred kilos and a half for eight reps at an RPE of six',100.5],
  ['8 reps with 100 pounds and a half at RIR 4',100.5*0.45359237],
  ['weight 100 kg and a half total, 8 reps, RPE 6',100.5],
 ]){
  assert.deepEqual(parseSetDictation(text,{...opts,requireMassUnit:true}),{ok:true,values:{weight,amount:8,actualRpe:6}},text);
 }
 assert.deepEqual(parseSetDictation('80 קילו וחצי לכל צד 8 חזרות RPE 6',opts),{ok:false,reason:'basis'});
});

test('a half after the unit cannot combine fractions or replace missing fields',()=>{
 for(const text of [
  '100.5 kg and a half 8 reps RPE 6','100½ kg and a half 8 reps RPE 6',
  'מאה וחצי קילו וחצי 8 חזרות RPE 6','100 קילו וחצי חזרה ברזרבה 8 חזרות RPE 6',
  '100 kg and a half rep in reserve 8 reps RPE 6','100 kg and a half 90 kg 8 reps RPE 6',
  'weight 100 and a half 8 reps RPE 6','1000 kg and a half 8 reps RPE 6',
  '100 kg and a half 8 reps target RPE 6','100 kg and a half 8 reps RPE 6 RIR 1',
 ])assert.equal(parseSetDictation(text,{...opts,requireMassUnit:true}).ok,false,text);
});

test('correcting a fractional set report updates the estimate but preserves the manual load',()=>{
 const item={exerciseId:'bench',sets:2,reps:8,unit:'reps',weight:100,targetRpe:8,results:Array.from({length:2},()=>({done:false,amount:8,weight:100,actualRpe:null}))};
 const session={before:0,after:null};
 const manual={...item.results[1],targetRpe:8,weight:97,weightSource:'manual'};
 for(const [effort,expected] of [[6,105],[9,100]]){
  const report=parseSetDictation('100 קילו וחצי 8 חזרות RPE '+effort,opts);
  assert.equal(report.ok,true);
  item.results[0]={...report.values,done:true};
  assert.equal(previewNextSetLoad(item,0,session,item.results[0],2.5).weight,expected);
  assert.deepEqual(automaticSetDraft(item,1,session,manual),manual);
  assert.equal(item.targetRpe,8);
 }
});

test('spoken singles distinguish one completed rep from one rep in reserve',()=>{
 for(const text of [
  'עשיתי מאה קילו לחזרה אחת עם חזרה אחת ברזרבה',
  '100 ק״ג ל־חזרה 1 עם חזרה אחת ברזרבה',
  'חזרה אחת במאה קילו עם חזרה אחת ברזרבה',
  '100 kg for a single rep with one rep left in reserve',
  'a single repetition with 100 kg, one rep in reserve',
  '100 kg for a single rep with a single rep in reserve',
 ])assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:1,actualRpe:9}},text);
});

test('one and a half in reserve is effort only, never a partial performed count',()=>{
 for(const text of [
  'מאה קילו לשמונה חזרות עם חזרה וחצי ברזרבה',
  '8 חזרות ב־100 קילו, חזרה אחת וחצי ברזרבה',
  '100 kg for 8 reps with one and a half reps left in reserve',
 ])assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:8,actualRpe:8.5}},text);
 for(const text of [
  '100 קילו לחזרה אחת וחצי RPE 8','100 קילו חזרה אחת ברזרבה RPE 9',
  '100 קילו 8 חזרות חזרה אחת ברזרבה RIR 1','100 קילו 8 חזרות יעד חזרה אחת ברזרבה',
  '100 קילו 8 חזרות חזרה אחת וחצי ברזרבה ולא שתיים','100 קילו 8 חזרות חזרה אחת',
  '100 kg for a single rep in reserve RPE 8','100 kg for a single rep and a half RPE 8','100 kg one rep left in reserve RPE 9',
  '100 kg for a single rep with one rep left','100 kg 8 reps with one rep left in reserve RPE 9',
  '100 kg for a single rep at target RPE 8','100 kg 8 reps with one rep left in reserve not two',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
});

test('correcting a single changes the next estimate without changing the target or manual load',()=>{
 const session={before:0,after:null};
 const item={exerciseId:'bench',sets:2,reps:1,unit:'reps',weight:100,targetRpe:8,results:Array.from({length:2},()=>({done:false,amount:1,weight:100,actualRpe:null}))};
 const manual={...item.results[1],targetRpe:8,weight:98.5,weightSource:'manual'};
 for(const [phrase,expected] of [['ארבע חזרות ברזרבה',105],['חזרה אחת ברזרבה',96.9697]]){
  const report=parseSetDictation('מאה קילו לחזרה אחת עם '+phrase,opts);
  assert.equal(report.ok,true);
  item.results[0]={done:true,...report.values};
  assert.equal(previewNextSetLoad(item,0,session,item.results[0],0).weight,expected);
  assert.equal(automaticSetDraft(item,1,session,{...item.results[1],targetRpe:8},true,0).weight,expected);
  assert.deepEqual(automaticSetDraft(item,1,session,manual,true,0),manual);
  assert.equal(item.targetRpe,8);
 }
});

test('split Hebrew and hyphenated English halves reach actual effort review',()=>{
 for(const text of [
  '100 קילו לשמונה חזרות באר פי אי שש ו־חצי',
  '100 קילו 8 חזרות מאמץ 6 ו-חצי מתוך עשר',
  '100 קילו 8 חזרות עם שלוש ו חצי חזרות ברזרבה',
  '100 kg for 8 reps at an RPE of six-and-a-half out of ten',
  '100 kg 8 reps with three-and-a-half reps in reserve',
  '100 kg 8 reps RIR 3 and one half',
  '100 kg 8 reps RPE six and half',
  '100kgx8 @RPE6-and-a-half',
 ])assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:8,actualRpe:6.5}},text);
 assert.equal(parseSetDictation('100 kg 8 reps and half a rep in reserve',opts).values.actualRpe,9.5);
});

test('half connectors on a spoken weight keep the complete load and unit',()=>{
 for(const [text,weight] of [
  ['מאה עשרים וחמש ו־חצי קילו שמונה חזרות RPE 6',125.5],
  ['one hundred and twenty-five-and-a-half kilos for eight reps at RPE 6',125.5],
  ['125 and one half pounds 8 reps RPE 6',125.5*0.45359237],
 ])assert.deepEqual(parseSetDictation(text,{...opts,requireMassUnit:true}),{ok:true,values:{weight,amount:8,actualRpe:6}},text);
});

test('half connectors cannot turn incomplete reps or competing ratings into a report',()=>{
 for(const text of [
  '100 kg eight-and-a-half reps RPE 6','100 קילו שמונה ו־חצי חזרות RPE 6',
  '100 kg 8 reps RPE 6.5 and half','100 קילו 8 חזרות RPE 6,5 ו חצי',
  '100 kg 8 reps target RPE six-and-a-half','100 קילו 8 חזרות יעד RPE שש ו־חצי',
  '100 kg 8 reps RPE six-and-a-half RIR 2','100 קילו 8 חזרות RPE שש ו חצי ולא שבע',
  '100 kg 8 reps RIR -3-and-a-half','100 kg 8 reps RPE 6-7 and half',
  '100 kg 8 reps RIR 2 and half a rep in reserve','100 kg 8 reps RIR. 5-and-a-half',
  '100 kg 8 reps RPE six-and-a-half and a half','100 kg 8 reps RIR one half',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
});

test('corrected half-step effort recalculates the preview while preserving the manual next set',()=>{
 const session={before:0,after:null};
 const item={exerciseId:'bench',sets:2,reps:8,unit:'reps',weight:100,targetRpe:8,results:Array.from({length:2},()=>({done:false,amount:8,weight:100,actualRpe:null}))};
 const manual={...item.results[1],targetRpe:8,weight:99.125,weightSource:'manual'};
 for(const [text,expected] of [['100 kg 8 reps RPE six-and-a-half',103.75],['100 קילו 8 חזרות RPE תשע ו־חצי',96.25]]){
  const report=parseSetDictation(text,opts);
  assert.equal(report.ok,true,text);
  item.results[0]={done:true,...report.values};
  assert.equal(previewNextSetLoad(item,0,session,item.results[0],0).weight,expected);
  assert.equal(automaticSetDraft(item,1,session,{...item.results[1],targetRpe:8},true,0).weight,expected);
  assert.deepEqual(automaticSetDraft(item,1,session,manual,true,0),manual);
  assert.equal(item.targetRpe,8);
 }
});

test('a bare singular minute followed by a count cannot turn a short hold into 30 minutes',()=>{
 for(const phrase of ['דקה 30','דקה שלושים','minute 30','minute thirty','min 30','דקה:30']){
  for(const unit of ['seconds','minutes'])assert.equal(parseSetDictation('0 kg '+phrase+' RPE 7',{...opts,unit}).ok,false,phrase);
 }
 for(const phrase of ['30 minutes','דקות 30','minutes: 30','30 דקות']){
  assert.equal(parseSetDictation('0 kg '+phrase+' RPE 7',{...opts,unit:'seconds'}).values.amount,1800,phrase);
 }
});

test('one timed set can use explicit minutes and seconds or spoken half minutes',()=>{
 for(const [phrase,amount] of [
  ['דקה וחצי',90],['דקה ו חצי',90],['דקה ו־חצי',90],['דקה אחת וחצי',90],['דקה ושלושים שניות',90],['דקה ו־30 שניות',90],
  ['a minute and a half',90],['one minute thirty seconds',90],['1 min 30 sec',90],
  ['half a minute',30],['חצי דקה',30],['שתי דקות וחצי',150],['two minutes and a half',150],
  ['2 דקות ו־15 שניות',135],['two minutes and fifteen seconds',135],['59 min 59 sec',3599]
 ]){
  const text='0 kg '+phrase+' RPE 7.5';
  assert.deepEqual(parseSetDictation(text,{...opts,unit:'seconds'}),{ok:true,values:{weight:0,amount,actualRpe:7.5}},text);
  for(const unit of ['minutes','reps'])assert.equal(parseSetDictation(text,{...opts,unit}).ok,false,text);
 }
 assert.deepEqual(parseSetDictation('עשיתי 12.5 קילו דקה וחצי במאמץ 7 מתוך 10',{...opts,unit:'seconds'}),
  {ok:true,values:{weight:12.5,amount:90,actualRpe:7}});
 assert.deepEqual(parseSetDictation('I did 12.5 kg for a minute and thirty seconds at RIR 2',{...opts,unit:'seconds'}),
  {ok:true,values:{weight:12.5,amount:90,actualRpe:8}});
});

test('spoken minute holds keep the complete load, duration and actual effort',()=>{
 for(const [text,amount] of [
  ['עשיתי 12.5 קילו לדקה ב-RPE 7',60],['12.5 קילו ודקה אחת RIR 3',60],
  ['12.5 קילו ל־חצי דקה RPE 7',30],['12.5 קילו לדקה וחצי במאמץ 7 מתוך 10',90],
  ['12.5 קילו לדקה ו-30 שניות RPE 7',90],['12.5 קילו ודקה וחמש שניות RPE 7',65],
  ['I did 12.5 kg for a minute at RPE 7',60],['12 kg and a half for a minute at RIR 3',60],
  ['12 קילו וחצי לדקה ב־RPE 7',60],
 ]){
  const values={weight:12.5,amount,actualRpe:7};
  assert.deepEqual(parseSetDictation(text,{...opts,unit:'seconds'}),{ok:true,values},text);
  const minutes=parseSetDictation(text,{...opts,unit:'minutes'});
  if(amount===60)assert.deepEqual(minutes,{ok:true,values:{...values,amount:1}},text);
  else assert.equal(minutes.ok,false,text);
  assert.equal(parseSetDictation(text,opts).ok,false,text);
 }
});

test('a half between a mass and a time unit cannot silently change both fields',()=>{
 for(const text of [
  '0 קילו וחצי דקה ו-30 שניות RPE 7','0 קילו וחצי דקה אחת RPE 7',
  '0 kg and a half minute 1 RPE 7','0 kg and a half a minute and 30 seconds RPE 7',
  '0 kg and a half min 1 RPE 7','0 קילו וחצי שנייה אחת RPE 7',
  '0 קילו לדקה 30 RPE 7','0 קילו לדקה 7 RPE','0 kg for a minute 7 RPE',
  '0 קילו לדקה וחצי ועוד 30 שניות RPE 7','0 קילו לדקה יעד RPE 7',
  '0 kg for a minute and 60 seconds RPE 7','0 kg for a minute RPE 7 and pain 3',
 ])for(const unit of ['seconds','minutes'])assert.equal(parseSetDictation(text,{...opts,unit}).ok,false,text);
});

test('time phrases cannot swallow extra reports, corrections, fractions or invalid seconds',()=>{
 const seconds={...opts,unit:'seconds'};
 for(const phrase of ['1 minute 60 seconds','1 minute 99 seconds','60 minutes 1 second','1 minute 30.5 seconds',
  '1.5 minutes 30 seconds','1.5 minutes and a half','דקה וחצי וחצי','1 minute -30 seconds','1 minute ,5 seconds',
  '1 minute 30','1 minute 30 reps','1 minute 30 seconds 10 seconds','דקה וחצי 8 חזרות','1 minute or 30 seconds',
  'דקה וחצי כאב 3','1 minute 30 seconds target','1 minute 30 seconds RIR 2','half a minute 90 kg']){
  assert.equal(parseSetDictation('0 kg '+phrase+' RPE 7',seconds).ok,false,phrase);
 }
});

test('Hebrew conjunctions keep a singular reserve separate from completed reps',()=>{
 for(const [phrase,actualRpe] of [
  ['וחזרה אחת ברזרבה',9],['ו־חזרה 1 ברזרבה',9],['ו חזרה אחת ברזרבה',9],
  ['וחצי חזרה ברזרבה',9.5],['ו-חצי חזרה ברזרבה',9.5],['ו חצי חזרה ברזרבה',9.5],
  ['וחזרה וחצי ברזרבה',8.5],['וחזרה ו חצי ברזרבה',8.5],['וחזרה אחת וחצי ברזרבה',8.5],['ו־חזרה אחת ו־חצי ברזרבה',8.5],
 ]){
  const text='עשיתי מאה קילו לשמונה חזרות '+phrase;
  assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:8,actualRpe}},text);
 }
});

test('joined reserves need completed reps and cannot hide another rating, load or correction',()=>{
 for(const text of [
  '100 קילו וחזרה אחת ברזרבה','100 קילו וחצי חזרה ברזרבה','100 קילו 8 חזרות וחצי',
  '100 קילו 8 חזרות וחזרה וחצי','100 קילו 8 חזרות וחצי חזרה ברזרבה RPE 9',
  '100 קילו 8 חזרות וחזרה אחת ברזרבה ולא שתיים','100 קילו 8 חזרות וחזרה אחת ברזרבה 90 קילו',
  '100 קילו 8 חזרות וחזרה אחת ברזרבה וחצי חזרה ברזרבה','100 קילו 8 חזרות יעד וחזרה אחת ברזרבה',
  '8 חזרות ב־100 קילו וחצי חזרה ברזרבה',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
 assert.equal(parseSetDictation('0 קילו 30 שניות וחזרה אחת ברזרבה',{...opts,unit:'seconds'}).ok,false);
});

test('correcting a joined Hebrew reserve updates only the automatic next weight',()=>{
 const session={before:0,after:null};
 const item={exerciseId:'bench',sets:2,reps:8,unit:'reps',weight:100,targetRpe:8,results:Array.from({length:2},()=>({done:false,amount:8,weight:100,actualRpe:null}))};
 const manual={...item.results[1],weightSource:'manual',weight:97.125,targetRpe:8};
 let next={...item.results[1],targetRpe:8};
 for(const [phrase,expected] of [['ושתי חזרות',100],['וחזרה אחת',97.5],['וחצי חזרה',96.25],['וחזרה וחצי',98.75]]){
  const report=parseSetDictation('100 קילו 8 חזרות '+phrase+' ברזרבה',opts);
  assert.equal(report.ok,true,phrase);
  item.results[0]={done:true,...report.values};
  assert.equal(previewNextSetLoad(item,0,session,item.results[0],0).weight,expected);
  next=automaticSetDraft(item,1,session,next,true,0);
  assert.equal(next.weight,expected);
  assert.deepEqual(automaticSetDraft(item,1,session,manual,true,0),manual);
  assert.equal(item.targetRpe,8);
 }
});

test('a first-person reserve report keeps completed reps and actual effort separate',()=>{
 for(const [text,actualRpe] of [
  ['עשיתי מאה קילו לשמונה חזרות ונשארו לי שתי חזרות ברזרבה',8],
  ['8 חזרות ב־100 קילו, נשארה לי חזרה ברזרבה',9],
  ['100 קילו 8 חזרות ו־נשארה לי חזרה וחצי ברזרבה',8.5],
  ['100 קילו 8 חזרות ו נשארה לי חצי חזרה ברזרבה',9.5],
  ['I did 100 kg for eight reps and I had two reps in reserve',8],
  ['8 reps with 100 kg, I had a rep left in reserve',9],
  ['100 kg 8 reps, and I had one and a half repetitions in reserve',8.5],
  ['100 kg 8 reps. I had half a rep in reserve',9.5],
 ])assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:8,actualRpe}},text);
});

test('first-person wording requires an explicit reserve after a full set and no competing fields',()=>{
 for(const text of [
  '100 kg I had two reps in reserve','100 קילו נשארה לי חזרה ברזרבה',
  '100 kg 8 reps I had two reps left','100 קילו 8 חזרות נשארו לי שתי חזרות',
  '100 kg 8 reps I had RPE 7','100 קילו 8 חזרות נשארו לי RIR 2',
  '100 kg 8 reps I had a rep in reserve RPE 9','100 קילו 8 חזרות נשארה לי חזרה ברזרבה ולא שתיים',
  '100 kg 8 reps I had a target of two reps in reserve','100 קילו 8 חזרות נשארו לי יעד שתי חזרות ברזרבה',
  '100 kg 8 reps I had -2 reps in reserve','100 kg 8 reps I had . 5 reps in reserve',
  '100 kg 8 reps I had two reps in reserve 110 kg','100 קילו 8 חזרות נשארה לי חזרה ברזרבה כאב 3',
  '8 חזרות ב־100 קילו וחצי חזרה ברזרבה','8 reps with 100 kg and a half rep in reserve',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
});

test('correcting a first-person reserve changes the suggestion without replacing the manual choice',()=>{
 const session={before:0,after:null};
 const item={exerciseId:'bench',sets:2,reps:8,unit:'reps',weight:100,targetRpe:8,results:Array.from({length:2},()=>({done:false,amount:8,weight:100,actualRpe:null}))};
 const manual={...item.results[1],weightSource:'manual',weight:97.125,targetRpe:8};
 let next={...item.results[1],targetRpe:8};
 for(const [text,expected] of [['100 קילו 8 חזרות ונשארו לי ארבע חזרות ברזרבה',105],['100 kg 8 reps and I had a rep in reserve',97.5]]){
  const report=parseSetDictation(text,opts);
  assert.equal(report.ok,true,text);
  item.results[0]={done:true,...report.values};
  next=automaticSetDraft(item,1,session,next,true,0);
  assert.equal(next.weight,expected);
  assert.deepEqual(automaticSetDraft(item,1,session,manual,true,0),manual);
  assert.equal(item.targetRpe,8);
 }
});

test('a personal effort rating on a ten-point scale matches a labelled RPE report',()=>{
 const expected=parseSetDictation('100 kg 8 reps RPE 6.5',opts);
 assert.equal(expected.ok,true);
 for(const text of [
  'I did 100 kg for 8 reps and my effort was six and a half out of ten',
  '8 reps with 100 kg, my actual effort was 6.5/10',
  'עשיתי מאה קילו לשמונה חזרות והמאמץ שלי היה שש וחצי מתוך עשר',
  '8 חזרות עם 100 קילו, רמת המאמץ שלי הייתה 6,5 מתוך 10',
  '100 קילו 8 חזרות ורמת המאמץ בפועל היתה 6½/10',
  '100 קילו 8 חזרות וה־RPE שלי היה שש וחצי',
 ])assert.deepEqual(parseSetDictation(text,opts),expected,text);
});

test('a personal effort rating needs a final scale and cannot hide another score',()=>{
 for(const [first,last] of [
  ['100 kg 8 reps my effort was six','out of ten'],
  ['100 קילו 8 חזרות המאמץ שלי היה שש','מתוך עשר'],
 ]){
  const seen=new Set(),chunk=(transcript,isFinal)=>({0:{transcript},isFinal});
  const initial=readRecognitionEvent({resultIndex:0,results:[chunk(first,true),chunk(last,false)]},seen);
  assert.equal(parseSetDictation(initial.finalText,opts).ok,false);
  const final=readRecognitionEvent({resultIndex:1,results:[chunk(first,true),chunk(last,true)]},seen);
  const text=joinDictation(initial.finalText,final.finalText,' ');
  assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:8,actualRpe:6}});
 }
 for(const text of [
  '100 kg 8 reps my effort was 6/8','100 kg 8 reps my target effort was 8/10',
  '100 kg 8 reps my effort was 6/10 and pain 3','100 kg 8 reps my effort was 6/10 RIR 2',
  '100 קילו 8 חזרות רמת המאמץ שלי הייתה שש','100 קילו 8 חזרות והמאמץ שלי היה 6 מתוך 8',
  '100 קילו 8 חזרות יעד 8 והמאמץ שלי היה 6 מתוך 10','100 קילו 8 חזרות והכאב שלי היה 6 מתוך 10',
  '100 קילו 8 חזרות וה־RIR שלי היה 2 מתוך 10','100 קילו 8 חזרות והמאמץ שלי היה 6/10 ולא 7',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
});

test('a spoken actual-effort statement keeps the load, count and rating together',()=>{
 for(const [text,actualRpe] of [
  ['עשיתי מאה קילו לשמונה חזרות, יצא לי RPE שש',6],
  ['100 קילו 8 חזרות, ה־RPE שלי היה שש וחצי',6.5],
  ['עשיתי מאה קילו לשמונה חזרות ויצא לי אר פי אי של שש וחצי',6.5],
  ['100 קילו 8 חזרות, יצא לי RPE של 6 מתוך 10',6],
  ['100 קילו 8 חזרות ו־יצא לי RIR של אחת וחצי',8.5],
  ['100 קילו 8 חזרות ויצא לי RPE 7',7],
  ['I did 100 kg for 8 reps and I got an RPE of seven and a half',7.5],
  ['8 reps with 100 kg. I got RIR 2',8],
  ['100 קילו 8 חזרות אר פי אי בפועל היה שבע',7],
  ['100 קילו 8 חזרות RPE יצא לי 7.5',7.5],
  ['100 kg 8 reps, my actual RPE was eight out of ten',8],
  ['8 reps with 100 kg. My RIR was one and a half',8.5],
  ['100 kg 8 reps RPE was 9',9],
  ['I did 100 kg for 8 reps, my RPE is six',6],
  ['100kg×8, my actual RPE is seven and a half',7.5],
  ['8 reps with 100 kg. My RIR is one and a half',8.5],
  ['100 kg 8 reps my effort is 6 out of ten',6],
  ['100 קילו 8 חזרות, ה־RPE שלי שש',6],
  ['מאה קילו כפול שמונה וה-RPE שלי הוא שש וחצי',6.5],
  ['8 חזרות עם 100 קילו, ה-RIR שלי הוא אחד',9],
  ['100 קילו 8 חזרות רמת המאמץ שלי היא שש מתוך עשר',6],
 ])assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:8,actualRpe}},text);
});

test('spoken actual-effort statements cannot absorb goals, pain, extra values or unlabelled scores',()=>{
 for(const text of [
  '100 קילו 8 חזרות ויצא לי כאב של 3','100 קילו 8 חזרות ויצא לי יעד RPE של 8',
  '100 קילו 8 חזרות ויצא לי RPE של 6 או 7','100 קילו 8 חזרות ויצא לי RIR של 2 מתוך 10',
  '100 kg 8 reps my target RPE is 8','100 kg 8 reps my effort is 6',
  '100 kg 8 reps my RIR is 2/10','100 kg 8 reps my RPE is six and pain is 2',
  '100 kg 8 reps my RPE is 6, actual RPE 7','100 kg 8 reps my RPE is 7 and',
  '100 קילו 8 חזרות יעד ה-RPE שלי הוא 8','100 קילו 8 חזרות המאמץ שלי שש',
  '100 קילו 8 חזרות ה-RIR שלי 2 מתוך 10','100 קילו 8 חזרות ה-RPE שלי 6 וכאב 2',
  '100 קילו 8 חזרות ה-RPE שלי 6 או 7','100 קילו 8 חזרות הכאב שלי הוא 6',
  '100 kg 8 reps I got an RPE of 6 RIR 2','100 kg 8 reps I got a target RPE of 6',
  '100 kg 8 reps I got an RPE of 6 and pain 3','100 kg 8 reps I got 6',
  '100 kg 8 reps I got an RIR of . 5','100 קילו 8 חזרות ויצא לי 6',
  '100 kg 8 reps my target RPE was 8','100 קילו 8 חזרות יעד RPE היה 8',
  '100 קילו 8 חזרות יצא לי 6','100 kg 8 reps my pain was 6',
  '100 kg 8 reps my RIR was 2/10','100 kg 8 reps my RPE was 7 not 8',
  '100 קילו 8 חזרות ה-RPE שלי היה 8 וכאב 2','100 kg 8 reps my RPE was 7 RIR 2',
  '100 kg 8 reps my RPE was 7/8','100 קילו 8 חזרות RPE היה 6 7',
  '100 kg 8 reps my RPE was -6','100 kg 8 reps my RIR was . 5',
  '100 קילו 8 חזרות יצא לי RPE 6 יעד 8','100 kg my RPE was 7',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
});

test('correcting spoken actual RPE leaves the target and manual next weight intact',()=>{
 const session={before:0,after:null};
 const item={exerciseId:'bench',unit:'reps',targetRpe:8,results:Array.from({length:2},()=>({done:false,amount:8,weight:100,actualRpe:null}))};
 const manual={...item.results[1],targetRpe:8,weightSource:'manual',weight:101.25};
 let next={...item.results[1],targetRpe:8};
 for(const [text,expected] of [['100 קילו 8 חזרות יצא לי RPE 6',105],['100 kg 8 reps my RPE was nine',97.5],
  ['100 קילו 8 חזרות ויצא לי RPE של 6',105],['100 kg 8 reps and I got an RIR of one',97.5],
  ['100 קילו 8 חזרות המאמץ שלי היה 6 מתוך 10',105],['100 kg 8 reps my effort was 9/10',97.5],
  ['100 קילו 8 חזרות ה-RPE שלי 6',105],['100 kg 8 reps my RPE is 9',97.5],
  ['100 קילו 8 חזרות ורמת המאמץ שלי הייתה שמונה מתוך עשר',100]]){
  const report=parseSetDictation(text,opts);
  assert.equal(report.ok,true,text);
  item.results[0]={done:true,...report.values};
  next=automaticSetDraft(item,1,session,next,true,0);
  assert.equal(next.weight,expected);
  assert.deepEqual(automaticSetDraft(item,1,session,manual,true,0),manual);
  assert.equal(item.targetRpe,8);
 }
});

test('first-person reserves can refer back to the completed repetitions',()=>{
 for(const [text,actualRpe] of [
  ['עשיתי מאה קילו לשמונה חזרות ונשארו לי עוד שתי חזרות ברזרבה',8],
  ['8 חזרות ב־100 קילו, נשארה לי עוד חזרה ברזרבה',9],
  ['100 קילו 8 חזרות נשארו לי שתיים ברזרבה',8],
  ['100 קילו 8 חזרות נשארו לי עוד שתיים וחצי ברזרבה',7.5],
  ['100 קילו 8 חזרות נשארה לי עוד חצי ברזרבה',9.5],
  ['100 קילו 8 חזרות נשארו לי 0 ברזרבה',10],
  ['I did 100 kg for eight reps and I had two more reps in reserve',8],
  ['8 reps with 100 kg, I had one more rep left in reserve',9],
  ['100 kg 8 reps. I had two in reserve',8],
  ['100 kg 8 reps. I had two more in reserve',8],
  ['100 kg 8 reps. I had half in reserve',9.5],
  ['100 kg 8 reps I had two and a half left in reserve',7.5],
  ['100 kg 8 reps I had 0 in reserve',10],
 ])assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:8,actualRpe}},text);
});

test('only final speech chunks complete a first-person reserve after a pause',()=>{
 for(const [first,interim,final] of [
  ['100 קילו 8 חזרות ונשארו לי עוד','שלוש ברזרבה','שתיים ברזרבה'],
  ['100 kg 8 reps and I had','three more in reserve','two more in reserve'],
 ]){
  const seen=new Set(),chunk=(transcript,isFinal)=>({0:{transcript},isFinal});
  const initial=readRecognitionEvent({resultIndex:0,results:[chunk(first,true),chunk(interim,false)]},seen);
  assert.equal(parseSetDictation(initial.finalText,opts).ok,false);
  const last=readRecognitionEvent({resultIndex:0,results:[chunk(first,true),chunk(final,true)]},seen);
  const text=joinDictation(initial.finalText,last.finalText,' ');
  assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:8,actualRpe:8}});
 }
});

test('short reserves need a first-person report and cannot hide goals, pain or a second count',()=>{
 for(const text of [
  '100 kg 8 reps 2 in reserve','100 קילו 8 חזרות 2 ברזרבה',
  '100 kg 8 reps I had half','100 קילו 8 חזרות נשארה לי עוד חצי',
  '100 kg 8 reps I had two more in reserve and pain 3','100 קילו 8 חזרות נשארה לי עוד חצי ברזרבה RPE 7',
  '100 kg I had two in reserve','100 קילו נשארו לי עוד שתי חזרות ברזרבה',
  '100 kg 8 reps I had two more reps','100 קילו 8 חזרות נשארו לי עוד שתי חזרות',
  '100 kg 8 reps I had two more reps left','100 קילו 8 חזרות נשארו לי עוד שתיים',
  '100 kg 8 reps I had 2 more reps in reserve RPE 6','100 קילו 8 חזרות נשארו לי עוד 2 ברזרבה כאב 3',
  '100 kg 8 reps I had a target of 2 in reserve','100 קילו 8 חזרות נשארו לי עוד יעד 2 ברזרבה',
  '100 kg 8 reps I had . 5 left in reserve','100 קילו 8 חזרות נשארו לי עוד -2 ברזרבה',
  '100 kg 8 reps I had 2 in reserve not 3','100 קילו 8 חזרות נשארו לי 2 ברזרבה ולא 3',
  '100 kg 8 reps I had 2 in reserve 110 kg','100 קילו 8 חזרות נשארו לי עוד 2 חזרות ברזרבה 9 חזרות',
  '100 kg 8 reps I had 10 in reserve','100 קילו 8 חזרות נשארו לי 2.2 ברזרבה',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
 assert.equal(parseSetDictation('0 kg 30 seconds I had two in reserve',{...opts,unit:'seconds'}).ok,false);
});

test('correcting a short reserve updates only the automatic weight',()=>{
 const session={before:0,after:null};
 const item={exerciseId:'bench',unit:'reps',targetRpe:8,results:Array.from({length:2},()=>({done:false,amount:8,weight:100,actualRpe:null}))};
 const manual={...item.results[1],targetRpe:8,weightSource:'manual',weight:101.125};
 let next={...item.results[1],targetRpe:8};
 for(const [text,expected] of [['100 קילו 8 חזרות ונשארו לי עוד ארבע ברזרבה',105],
    ['100 kg 8 reps and I had one more rep in reserve',97.5],['100 kg 8 reps I had two in reserve',100],
    ['100 קילו כפול שמונה יצא לי RPE שש',105],['100kgx8, I had one in reserve',97.5]]){
  const report=parseSetDictation(text,opts);
  assert.equal(report.ok,true,text);
  item.results[0]={done:true,...report.values};
  next=automaticSetDraft(item,1,session,next,true,0);
  assert.equal(next.weight,expected);
  assert.deepEqual(automaticSetDraft(item,1,session,manual,true,0),manual);
  assert.equal(item.targetRpe,8);
 }
});

test('spoken set products keep a personal rating or reserve after the completed count',()=>{
 for(const [text,actualRpe] of [
  ['עשיתי מאה קילו כפול שמונה יצא לי RPE שש',6],
  ['100 קילו כפול שמונה חזרות, וה־RPE שלי היה שש וחצי',6.5],
  ['100 קילו כפול שמונה ונשארו לי שתי חזרות ברזרבה',8],
  ['100kg×8, my actual RPE was six',6],
  ['100 kilos times eight reps and I got an RPE of seven and a half',7.5],
  ['100 kg × 8 reps, I had two reps in reserve',8],
  ['100kgx8. I had half in reserve',9.5],
 ])assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:8,actualRpe}},text);
});

test('spoken set products reject competing or incomplete personal reports',()=>{
 for(const text of [
  '3x8, my RPE was six','100kgx3x8, my RPE was six','100kgx8.5, my RPE was six',
  '100kgx8, my target RPE was six','100kgx8, I had two','100kgx8, I had two in reserve RPE 6',
  '100 קילו כפול שמונה יצא לי שש','100 קילו כפול שמונה יצא לי כאב שש',
  '100 קילו כפול שמונה נשארו לי שתי חזרות ברזרבה ועוד שלוש',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
 assert.equal(parseSetDictation('100kgx8, my RPE was six',{...opts,unit:'seconds'}).ok,false);
});

test('a trailing correction or unfinished connector cannot finalize the earlier effort',()=>{
 for(const phrase of [
  '100 kg 8 reps RPE 8, actual:', '100 kg 8 reps RIR 2. I did',
  '100 kg 8 reps RPE 7 and.', '100 kg 8 reps RPE 7 and I completed',
  '100 קילו 8 חזרות RPE 8, בפועל:', '100 קילו 8 חזרות RIR 2. עשיתי',
  '100 קילו 8 חזרות RPE 7 עם', '100 קילו 8 חזרות RPE 7 של',
  'RPE 8, 8 reps with 100 kg and', 'RPE 8, 100 קילו 8 חזרות, ביצעתי',
 ])assert.deepEqual(parseSetDictation(phrase,opts),{ok:false,reason:'unfinished'},phrase);
});

test('a paused half step waits for final speech and accepts a keyboard correction',()=>{
 const seen=new Set(),chunk=(transcript,isFinal)=>({0:{transcript},isFinal});
 const first=chunk('I did 100 kg for 8 reps at RPE seven and',true);
 const initial=readRecognitionEvent({resultIndex:0,results:[first,chunk('eight',false)]},seen);
 assert.equal(parseSetDictation(initial.finalText,opts).ok,false);
 const last=readRecognitionEvent({resultIndex:1,results:[first,chunk('a half',true)]},seen);
 for(const text of [joinDictation(initial.finalText,last.finalText,' '),'100 קילו 8 חזרות RPE בפועל 7.5!','100 kg 8 reps, actual RPE 7.5.']){
  assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:8,actualRpe:7.5}},text);
 }
});

test('correcting an unfinished actual rating updates the estimate without replacing a manual weight',()=>{
 const item={exerciseId:'bench',unit:'reps',targetRpe:8,results:Array.from({length:2},()=>({done:false,amount:8,weight:100,actualRpe:null}))};
 const session={before:0,after:null};
 const manual={...item.results[1],targetRpe:8,weightSource:'manual',weight:101.25};
 for(const text of ['100 kg 8 reps RPE 8, actual','100 קילו 8 חזרות RPE 8, בפועל']){
  assert.equal(parseSetDictation(text,opts).ok,false);
  assert.equal(parseSetDictation(text+' 6',opts).ok,false);
 }
 for(const text of ['100 kg 8 reps actual RPE 6','100 קילו 8 חזרות RPE בפועל 6']){
  const report=parseSetDictation(text,opts);
  assert.equal(report.ok,true);
  const draft={...item.results[0],...report.values,targetRpe:8};
  assert.equal(previewNextSetLoad(item,0,session,draft,0).weight,105);
  const edited={...item,results:[{...draft,done:true},manual]};
  assert.equal(automaticSetDraft(edited,1,session,manual,true,0).weight,101.25);
  assert.equal(edited.targetRpe,8);
 }
});

for(const [language,first,corrected,reserve] of [
 ['HE','הרמתי מאה קילו לשמונה חזרות ב־RPE שש','הרמתי 100 קילו 8 חזרות וה־RPE שלי היה תשע','הרמתי 100 קילו ל-8 חזרות ונשארו לי שתי חזרות ברזרבה'],
 ['EN','I lifted one hundred kilos for eight reps at RPE six','I lifted 100 kg for 8 reps and my RPE was nine','I lifted 100 kg for 8 reps and I had two in reserve']
]){
 test(language+' first-person lift report updates the estimate while preserving target and manual load',()=>{
  const item={exerciseId:'bench',unit:'reps',targetRpe:8,results:Array.from({length:2},()=>({done:false,amount:8,weight:100,actualRpe:null}))};
  const session={before:0,after:null};
  const manual={...item.results[1],targetRpe:8,weightSource:'manual',weight:101.25};
  for(const [text,actualRpe,next] of [[first,6,105],[corrected,9,97.5],[reserve,8,100]]){
   const report=parseSetDictation(text,opts);
   assert.deepEqual(report,{ok:true,values:{weight:100,amount:8,actualRpe}},text);
   const draft={...item.results[0],...report.values,targetRpe:8};
   assert.equal(previewNextSetLoad(item,0,session,draft,0).weight,next);
   const edited={...item,results:[{...draft,done:true},manual]};
   assert.equal(automaticSetDraft(edited,1,session,manual,true,0).weight,101.25);
   assert.equal(edited.targetRpe,8);
  }
 });
}
test('first-person lift wording needs a single explicit load and a complete set',()=>{
 for(const text of [
  'I lifted weight 100 8 reps RPE 6','הרמתי משקל 100 8 חזרות RPE 6',
  'I lifted 100 kg 8 reps target RPE 8 actual RPE 6','הרמתי 100 קילו 8 חזרות יעד 8 RPE 6',
  'I lifted 100 kg 8 reps RPE 6 pain 2','הרמתי 100 קילו 8 חזרות RPE 6 כאב 2',
  'I lifted 100 kg 8 reps RPE 6 and I lifted','הרמתי 100 קילו 8 חזרות RPE 6 הרמתי',
  '100 kg I lifted 8 reps RPE 6','100 קילו הרמתי 8 חזרות RPE 6',
  'I lifted 100 kg 8 reps','הרמתי 100 קילו 8 חזרות'
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
});

for(const [language,easy,hard] of [
 ['HE','הרמתי מאה קילו לשמונה באר פי אי שש','100 ק״ג ל-8 ב־RPE 9'],
 ['EN','I lifted one hundred kilos for eight at an RPE of six','100 kg for 8 @ RIR 1'],
]){
 test(language+' short set report with an explicit load and rating recalculates only the automatic weight',()=>{
  const item={exerciseId:'bench',unit:'reps',targetRpe:8,results:Array.from({length:2},()=>({done:false,amount:8,weight:100,actualRpe:null}))};
  const session={before:0,after:null};
  const manual={...item.results[1],targetRpe:8,weightSource:'manual',weight:96.375};
  for(const [text,actualRpe,next] of [[easy,6,105],[hard,9,97.5]]){
   const report=parseSetDictation(text,{...opts,requireMassUnit:true});
   assert.deepEqual(report,{ok:true,values:{weight:100,amount:8,actualRpe}},text);
   const draft={...item.results[0],...report.values,targetRpe:8};
   assert.equal(previewNextSetLoad(item,0,session,draft,0).weight,next);
   const edited={...item,results:[{...draft,done:true},manual]};
   assert.equal(automaticSetDraft(edited,1,session,manual,true,0).weight,96.375);
   assert.equal(edited.targetRpe,8);
  }
 });
}
test('short set reports preserve load units and half steps',()=>{
 for(const text of ['100 lbs for 8 at RIR 2.5','100 פאונד ל־8 ב-RIR 2,5']){
  assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:45.359237,amount:8,actualRpe:7.5}},text);
 }
});
test('short set reports cannot infer time, sets, unlabeled effort, a goal or another measurement',()=>{
 for(const text of [
  '100 kg for 8 at RPE 6','100 קילו לשמונה ב-RPE 6',
 ])for(const unit of ['seconds','minutes'])assert.equal(parseSetDictation(text,{...opts,unit}).ok,false,text);
 for(const text of [
  'weight 100 for 8 at RPE 6','100 kg for 8 at 6','100 kg for 8 RPE 6','100 kg for 8 at target RPE 6',
  '100 kg for 8 sets at RPE 6','100 kg for 8.5 at RPE 6','100 kg for -8 at RPE 6',
  '100 kg for 8 at RPE 6 pain 2','100 kg for 8 at RPE 6 RPE 8','100 kg for 8 at RPE',
  '100 קילו ל-8 ביעד RPE 8','100 קילו ל-8 ב-RPE 6 כאב 3','100 קילו ל-8 ב-RPE 6 ולא 9',
  '100 קילו ל -8 ב-RPE 6','100 קילו ל--8 ב-RPE 6','100 קילו ל-8 סטים ב-RPE 6',
  '100 קילו ל-8 ב-RPE 6 וחצי חזרה','100 קילו ל-8 ב-RPE 6 ב-RIR 3',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
});

for(const [lang,performed,correction,reserve] of [
 ['HE actual','מאה קילו לשמונה, בפועל אר פי אי','100 קילו כפול 8, בפועל RPE 9','100 קילו ל-8, בפועל RIR 2'],
 ['EN actual','one hundred kilos for eight, actual RPE','100 kg × 8, actual RPE 9','100 kg for 8, actual RIR 2'],
 ['HE felt like','עשיתי 100 קילו 8 חזרות וזה הרגיש כמו RPE','100 קילו כפול 8 והרגיש כמו RPE של 9','8 חזרות עם 100 קילו, זה הרגיש כמו RIR 2'],
 ['EN felt like','100 kg for eight reps, felt like an RPE of','100 kg × 8 and it felt like an RPE of 9','8 reps with 100 kg, that felt like RIR 2'],
 ['HE short count','מאה קילו לשמונה, יצא לי אר פי אי','100 קילו ל-8, הייתי ב־RPE 9','100 קילו ל־8, זה היה RIR 2'],
 ['EN short count','one hundred kilos for eight, my RPE was','100 kg for 8. I was at RPE 9','100 kg for 8, it was an RIR of 2'],
 ['HE first person','עשיתי מאה קילו לשמונה חזרות, הייתי באר פי אי','100 קילו כפול 8 והייתי ב־RPE של 9','8 חזרות עם 100 קילו, הייתי על RIR 2'],
 ['EN first person','I did one hundred kilos for eight reps, I was at RPE','100 kg × 8 and I was at an RPE of 9','8 reps with 100 kg. I was at an RIR of 2'],
 ['HE','עשיתי מאה קילו לשמונה חזרות, זה היה אר פי אי','100 קילו כפול 8 וזה יצא RPE של 9','8 חזרות עם 100 קילו, זה היה RIR 2'],
 ['EN','I did one hundred kilos for eight reps, it was RPE','100 kg × 8 and that was an RPE of 9','8 reps with 100 kg. It was an RIR of 2']
]){
 test(lang+' past-tense rating after a set updates the next suggestion and keeps a manual choice',()=>{
  const item={exerciseId:'bench',unit:'reps',targetRpe:8,results:Array.from({length:2},()=>({done:false,amount:8,weight:100,actualRpe:null}))};
  const session={before:0,after:null};
  assert.equal(parseSetDictation(performed,opts).ok,false);
  const first=joinDictation(performed,lang.startsWith('HE')?'שש':'six',' ');
  for(const [text,actualRpe,next] of [[first,6,105],[correction,9,97.5],[reserve,8,100]]){
   const report=parseSetDictation(text,opts);
   assert.deepEqual(report,{ok:true,values:{weight:100,amount:8,actualRpe}},text);
   const draft={...item.results[0],...report.values,targetRpe:8};
   assert.equal(previewNextSetLoad(item,0,session,draft,0).weight,next);
   const manual={...item.results[1],weightSource:'manual',weight:101.25};
   const saved={...item,results:[{...draft,done:true},manual]};
   assert.equal(automaticSetDraft(saved,1,session,manual,true,0).weight,101.25);
   assert.equal(saved.targetRpe,8);
  }
 });
}
test('explicit actual ratings retain half steps across mobile punctuation and Hebrew prefixes',()=>{
 for(const text of [
  '100 קילו ל-8 ובפועל ה-RPE היה 6.5','100 קילו ל־8 בפועל RPE של 6.5',
  '100 kg × 8. Actual RPE 6½','100kgx8,actual RPE 6,5',
 ])assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:8,actualRpe:6.5}},text);
});
test('short actual ratings require a full set and a single explicit score',()=>{
 for(const text of [
  '100 kg for 8, actual 6','100 קילו ל-8, בפועל 6',
  '100 kg for 8, actual RPE','100 קילו ל-8, בפועל RIR',
  '100 kg × 8, actual target RPE 6','100 קילו כפול 8, בפועל יעד RPE 6',
  '100 kg for 8, actual RPE 6 target RPE 8','100 קילו ל-8, בפועל RPE 6 כאב 3',
  '100 kg for 8, actual RPE 6 RIR 2','100 קילו ל-8, בפועל RPE 6 לא 9',
  '100 kg for 8, actual 2 in reserve','100 קילו ל-8 בפועל שתי חזרות ברזרבה',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
 for(const unit of ['seconds','minutes']){
  for(const text of ['100 kg for 8, actual RPE 6','100 קילו כפול 8, בפועל RPE 6',
   '100 kg × 8, actual RIR 2','100 קילו ל-8, בפועל RIR 2']){
   assert.equal(parseSetDictation(text,{...opts,unit}).ok,false,text);
  }
 }
});
test('a personal report after a short count still requires rep mode and one unambiguous result',()=>{
 for(const text of ['100 kg for 8, I had two in reserve','100 קילו לשמונה, נשארו לי שתי חזרות ברזרבה']){
  assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:8,actualRpe:8}},text);
 }
 for(const text of ['100 kg for 8, my RPE was 6','100 קילו ל-8, יצא לי RPE 6',
  '100 kg for eight, felt like RPE 6','מאה קילו לשמונה, זה הרגיש כמו אר פי אי שש']){
  for(const unit of ['seconds','minutes'])assert.equal(parseSetDictation(text,{...opts,unit}).ok,false,text);
  assert.deepEqual(parseSetDictation(text,{...opts,requireMassUnit:true}),{ok:true,values:{weight:100,amount:8,actualRpe:6}},text);
 }
 for(const text of [
  '100 kg for 8, my target RPE was 8','100 קילו ל-8, יצא לי יעד RPE 8',
  '100 kg for 8, I had 2 reps left','100 kg for 8, my effort was 6',
  '100 kg for 8, my RPE was 6 pain 2','100 קילו ל-8, יצא לי RPE 6 RIR 2',
  'weight 100 for 8, my RPE was 6','100 קילו ל -8, יצא לי RPE 6',
  '100 kg for 8, it was 6','100 קילו ל-8, יצא לי 6',
  '100 kg for 8.5, my RPE was 6','100 קילו ל-8 סטים, יצא לי RPE 6'
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
});
test('past-tense rating requires a completed load and count, one explicit label and no conflicting details',()=>{
 for(const text of [
  'I was at RPE 6 100 kg 8 reps','100 קילו הייתי ב-RPE 6 8 חזרות',
  '100 kg × 8 I was at 6','100 קילו 8 חזרות הייתי על 6',
  '100 kg 8 reps I was not at RPE 6','100 קילו 8 חזרות לא הייתי ב-RPE 6',
  '100 kg 8 reps I was at target RPE 8','100 קילו 8 חזרות הייתי על יעד RPE 8',
  '100 kg 8 reps I was at RPE 6 pain 2','100 קילו כפול 8 והייתי ב-RPE 6 כאב 2',
  '100 kg 8 reps I was at RPE 6 RPE 9','100 קילו 8 חזרות הייתי על RIR 2 בעצם 1',
  'weight 100 8 reps I was at RPE 6','משקל 100 8 חזרות הייתי ב-RPE 6',
  '100 kg for 8, felt like 6','100 קילו 8 חזרות זה הרגיש כמו 6',
  '100 kg × 8 felt like target RPE 6','100 קילו 8 חזרות לא הרגיש כמו RPE 6',
  '100 kg 8 reps felt like RPE 6 RPE 9','100 קילו ל-8, זה הרגיש כמו RPE 6 כאב 2',
  'weight 100 8 reps felt like RPE 6','100 קילו זה הרגיש כמו RPE 6 8 חזרות',
  'it was RPE 6 100 kg 8 reps','100 קילו זה היה RPE 6 8 חזרות',
  'weight 100 8 reps it was RPE 6','משקל 100 8 חזרות זה היה RPE 6',
  '100 kg × 8 it was 6','100 קילו 8 חזרות זה היה 6 RPE',
  '100 kg 8 reps it was RPE target RPE 6','100 קילו 8 חזרות זה היה RPE יעד RPE 6',
  '100 kg 8 reps it was not RPE 6','100 קילו 8 חזרות זה לא היה RPE 6',
  '100 kg 8 reps I had a target RPE 8','100 קילו 8 חזרות היה לי יעד RPE 8',
  '100 kg 8 reps that was an RPE of 6 pain 2','100 קילו 8 חזרות וזה יצא RPE 6 כאב 2',
  '100 kg 8 reps it was RPE 6 RIR 2','100 קילו 8 חזרות זה היה RPE 6 בעצם 9',
  '100 kg 8 reps it was an RIR of . 5','100 קילו 8 חזרות זה יצא RPE 6 ו'
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
});

for(const [name,count,effort] of [
 ['HE possessive','100 קילו 8 חזרות,','ה-RPE שלי: 6'],
 ['EN possessive','100 kg 8 reps,','my RPE: 6'],
 ['EN possessive short','one hundred kilos for eight,','and my RPE six'],
 ['EN possessive reserve','100 kg × 8.','My RIR 4'],
 ['HE actual','100 קילו 8 חזרות,','ה-RPE בפועל: 6'],
 ['EN actual','100 kg 8 reps,','my actual RPE: 6'],
 ['HE actual short','מאה קילו לשמונה,','וה־RPE שלי בפועל שש'],
 ['EN actual short','one hundred kilos for eight,','and my actual RPE six'],
 ['HE short','מאה קילו לשמונה,','באר פי אי שש'],
 ['EN short','one hundred kilos for eight,','at an RPE of six'],
 ['HE product','100 קילו כפול 8,','ב־RPE 6'],
 ['EN product','100 kg × 8,','@ RPE 6'],
 ['HE product sentence','מאה קילו כפול שמונה.','אר פי אי שש'],
 ['EN product sentence','one hundred kilos times eight reps.','RPE six'],
 ['HE explicit','100 קילו ל-8 חזרות.','ב-RPE 6'],
 ['EN explicit','100 kg for 8 reps.','At RPE 6']
]){
 test(name+' accepts a pause before labelled actual effort and respects a manual weight after correction',()=>{
  const parse=text=>parseSetDictation(text,{...opts,requireMassUnit:true});
  assert.equal(parse(count).ok,false);
  const first=joinDictation(count,effort,' ');
  const correction=joinDictation(count,name.startsWith('HE')?'ב-RIR 1':'at RIR 1',' ');
  const manual={done:false,amount:8,weight:96.375,weightSource:'manual',targetRpe:8};
  const item={exerciseId:'bench',unit:'reps',targetRpe:8,results:[{done:false,amount:8,weight:100},manual]};
  for(const [text,actualRpe,next] of [[first,6,105],[correction,9,97.5]]){
   const report=parse(text);
   assert.deepEqual(report,{ok:true,values:{weight:100,amount:8,actualRpe}},text);
   const logged={...item,results:[{...report.values,done:true},manual]};
   const session={before:0,after:null};
   assert.equal(automaticSetDraft(logged,1,session,{...manual,weightSource:'automatic'},true,0).weight,next);
   assert.equal(automaticSetDraft(logged,1,session,manual,true,0).weight,96.375);
   assert.equal(logged.targetRpe,8);
  }
 });
}
test('a second sentence after a set product needs a complete rating from final speech',()=>{
 for(const [count,label] of [['100kgx8.','R.I.R. 0.5'],['100 ק״ג × 8.','אר אי אר חצי']]){
  const seen=new Set(),first={isFinal:true,0:{transcript:count}},last={isFinal:false,0:{transcript:label}};
  const start=readRecognitionEvent({resultIndex:0,results:[first,last]},seen);
  assert.equal(parseSetDictation(start.finalText,opts).ok,false);
  const end=readRecognitionEvent({resultIndex:1,results:[first,{...last,isFinal:true}]},seen);
  const text=joinDictation(start.finalText,end.finalText,' ');
  assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:8,actualRpe:9.5}},text);
  for(const unit of ['seconds','minutes'])assert.equal(parseSetDictation(text,{...opts,unit}).ok,false,text);
 }
});

test('a pause before effort cannot disguise competing values or turn a duration into reps',()=>{
 for(const text of [
  '100kgx8. 5 RPE','100kgx8. RPE','100kgx8. RIR. 5','100kgx8. RPE 6 RIR 2',
  '100 קילו כפול שמונה. יעד RPE 6','100 קילו כפול 8. RPE 6 כאב 3','100 קילו כפול 8. מאמץ 6',
  '100 kg for 8, at 6','100 kg for 8, RPE 6','100 קילו ל-8, ביעד RPE 6',
  '100 kg × 8, at target RPE 6','100 kg for 8. At RPE 6 RPE 9','100 קילו כפול 8, ב-RPE 6 כאב 3',
  '100 kg for 8.5, at RPE 6','100 קילו ל-8,5 ב-RPE 6','100 kg for 8, 5 at RPE 6',
  '100 kg for 8, at RIR. 5','100 kg x 8, at RPE','100 קילו ל -8, ב-RPE 6'
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
 for(const unit of ['seconds','minutes'])for(const text of ['100 kg for 8, at RPE 6','100 קילו כפול 8, ב-RPE 6'])
  assert.equal(parseSetDictation(text,{...opts,unit}).ok,false,text);
});
test('punctuation before a rating preserves decimal reserves and pound conversion',()=>{
 for(const text of ['100 lb for 8. At RIR 0.5','100 פאונד כפול 8, ב־RIR 0,5'])
  assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:45.359237,amount:8,actualRpe:9.5}},text);
});

test('unlabelled seconds after whole minutes cannot become effort when a transcript stops at RPE or RIR',()=>{
 for(const text of [
  '0 kg 1 minute:05 RPE','0 kg 1 min 05 R.I.R.','0 kg two minutes and five RPE',
  '0 kg for a minute, 5 RIR','0 קילו שתי דקות 5 אר פי אי','0 קילו דקה אחת 5 RIR','0 קילו דקה, 5 RPE',
 ])for(const unit of ['seconds','minutes'])assert.equal(parseSetDictation(text,{...opts,unit}).ok,false,text);
});

test('a pause between explicit minutes and seconds keeps the entire hold and the final rating',()=>{
 for(const [first,last] of [
  ['0 kg for a minute,','five seconds at RPE 7'],['0 kg 1 min,','05 sec RIR 3'],
  ['0 kg one minute,','and five seconds RPE 7'],['0 קילו דקה,','חמש שניות אר פי אי שבע'],
  ['0 קילו דקה אחת,','ו־5 שניות ב־RIR 3'],
 ]){
  const seen=new Set(),a={isFinal:true,0:{transcript:first}},b={isFinal:false,0:{transcript:last}};
  const initial=readRecognitionEvent({resultIndex:0,results:[a,b]},seen);
  assert.equal(parseSetDictation(initial.finalText,{...opts,unit:'seconds'}).ok,false);
  const end=readRecognitionEvent({resultIndex:1,results:[a,{...b,isFinal:true}]},seen);
  const text=joinDictation(initial.finalText,end.finalText,' ');
  assert.deepEqual(parseSetDictation(text,{...opts,unit:'seconds'}),{ok:true,values:{weight:0,amount:65,actualRpe:7}},text);
  for(const unit of ['minutes','reps'])assert.equal(parseSetDictation(text,{...opts,unit}).ok,false,text);
 }
});

test('timed effort keeps explicit ratings and rejects detached decimals and competing durations',()=>{
 assert.deepEqual(parseSetDictation('0 kg 8 reps 7 RPE',opts),{ok:true,values:{weight:0,amount:8,actualRpe:7}});
 for(const [phrase,amount] of [
  ['1 minute RPE 7',60],['דקה אחת אר אי אר 3',60],['1 minute at 7 RPE',60],
  ['1 minute,at 7 RPE',60],['2 דקות ב 3 RIR',120],['1 minute @ 7 RPE',60],
  ['1 minute 5 seconds 7 RPE',65],['1.5 minutes 7 RPE',90],['2 minutes, 5 seconds at RIR 3',125],
 ])assert.deepEqual(parseSetDictation('0 kg '+phrase,{...opts,unit:'seconds'}),{ok:true,values:{weight:0,amount,actualRpe:7}},phrase);
 for(const phrase of [
  '1 minute ,5 seconds','1 minute, 60 seconds','1 minute, 5.5 seconds','1.5 minutes, 5 seconds',
  '1 minute, 5 seconds, 6 seconds','1 minute, 5 reps','דקה, 5 שניות כאב 3','1 minute, 5 seconds RIR 2',
 ])assert.equal(parseSetDictation('0 kg '+phrase+' RPE 7',{...opts,unit:'seconds'}).ok,false,phrase);
});

for(const [lang,prefix,suffix,personal] of [
 ['HE','מאה קילו כפול שמונה. אר אי אר נקודה','חמש','100 קילו 8 חזרות ה-RIR שלי היה נקודה 5'],
 ['EN','100kgx8. RIR point','five','100 kg 8 reps my RIR was point 5'],
]){
 test(lang+' spoken decimal reserve waits for the final half and preserves a manual choice',()=>{
  const seen=new Set(),first={isFinal:true,0:{transcript:prefix}},last={isFinal:false,0:{transcript:suffix}};
  const start=readRecognitionEvent({resultIndex:0,results:[first,last]},seen);
  assert.equal(parseSetDictation(start.finalText,opts).ok,false);
  const end=readRecognitionEvent({resultIndex:1,results:[first,{...last,isFinal:true}]},seen);
  const spoken=joinDictation(start.finalText,end.finalText,' ');
  const manual={done:false,amount:8,weight:96.375,weightSource:'manual',targetRpe:8};
  const item={exerciseId:'bench',unit:'reps',targetRpe:8,results:[{done:false,amount:8,weight:100},manual]};
  const session={before:0,after:null};
  const firstReport=parseSetDictation('100 kg 8 reps RPE 6',opts);
  assert.ok(firstReport.ok);
  const automatic={...manual,weight:previewNextSetLoad(item,0,session,firstReport.values,0).weight,weightSource:'automatic'};
  assert.equal(automatic.weight,105);
  for(const text of [spoken,personal,'100 kg 8 reps RIR 0.5']){
   const report=parseSetDictation(text,opts);
   assert.deepEqual(report,{ok:true,values:{weight:100,amount:8,actualRpe:9.5}},text);
   const logged={...item,results:[{...report.values,done:true},manual]};
   assert.equal(automaticSetDraft(logged,1,session,automatic,true,0).weight,96.25);
   assert.equal(automaticSetDraft(logged,1,session,manual,true,0).weight,96.375);
   assert.equal(logged.targetRpe,8);
  }
 });
}
test('spoken decimal reserve requires one explicit RIR and a complete half',()=>{
 for(const text of [
  '100 kg 8 reps RPE point five','100 קילו 8 חזרות נקודה חמש','100 kg 8 reps RIR point',
  '100kgx8 RIRpoint five','100 קילו 8 חזרות אר אי ארנקודה חמש',
  '100 kg 8 reps RIR point five zero','100kgx8 RIR point 5.5','100kgx8 RIR point 5/10',
  '100 kg 8 reps target RIR point five','100 kg 8 reps RIR point five RPE 6',
  '100 קילו 8 חזרות RIR נקודה 5 כאב 2','100 קילו 8 חזרות אר אי אר נקודה חמש ולא אחת',
  '100 קילו 8 חזרות יעד RIR נקודה חמש','100 kg 8 reps RIR. 5'
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
});

for(const language of ['he-IL','en-US']){
 test(language+' blocked speech properties leave keyboard reports available',async()=>{
  const denied=()=>{throw new DOMException('Speech unavailable','SecurityError');};
  const host={get SpeechRecognition(){return denied();},get webkitSpeechRecognition(){return denied();}};
  assert.deepEqual(recognitionConstructors(host),[]);
  assert.equal((await inspectLocalRecognition(host,language)).recognition,null);
  assert.equal(prepareWorkoutBrowserRecognition(host,language,true),null);
  const text=language==='he-IL'?'100 קילו 8 חזרות RPE 6':'100 kg 8 reps RPE 6';
  assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:100,amount:8,actualRpe:6}});
 });
 for(const blocked of ['SpeechRecognition','webkitSpeechRecognition','available']){
  test(language+' local speech is independent of blocked '+blocked,async()=>{
   let starts=0,checks=0;
   class Local{
    processLocally=false;
    static async available(options){checks++;assert.deepEqual(options,{langs:[language],processLocally:true});return 'available';}
    start(){starts++;}
    stop(){}
    abort(){}
   }
   const denied=()=>{throw new DOMException('Speech unavailable','SecurityError');};
   const host={SpeechRecognition:Local,webkitSpeechRecognition:Local};
   if(blocked==='available')host.SpeechRecognition=class {static get available(){return denied();}};
   else Object.defineProperty(host,blocked,{get:denied});
   assert.equal(prepareWorkoutBrowserRecognition(host,language,false),null);
   const {recognition}=await inspectLocalRecognition(host,language);
   assert.ok(recognition instanceof Local);
   assert.deepEqual([recognition.lang,recognition.processLocally,checks,starts],[language,true,1,0]);
  });
 }
}

test('personal actual scores without a verb still require one complete, unambiguous performance',()=>{
 for(const [set,label] of [['100 קילו 8 חזרות','ה-RPE בפועל'],['100 kg 8 reps','my actual RPE'],['100 kg 8 reps','my RPE']]){
  assert.deepEqual(parseSetDictation(set+', '+label+' 6.5/10',opts),{ok:true,values:{weight:100,amount:8,actualRpe:6.5}});
  assert.equal(parseSetDictation(set+', '+label.replace('RPE','RIR')+' 0.5',opts).values?.actualRpe,9.5);
  for(const suffix of ['',':',' 6 RPE 9',' 6/8',' 6 pain 2',' 6 כאב 3',' 6 target RPE 8',' 6 יעד 8',' 6.25',' -6']){
   const text=set+', '+label+suffix;
   assert.equal(parseSetDictation(text,opts).ok,false,text);
  }
 }
 for(const text of ['100 קילו 8 חזרות ה-RPE המתוכנן 6','100 kg 8 reps my target RPE 6',
  '100 kg 8 reps my actual 6','100 קילו 8 חזרות ה-RPE 6']){
  assert.equal(parseSetDictation(text,opts).ok,false,text);
 }
 for(const unit of ['seconds','minutes'])for(const text of ['100 kg for 8 my actual RPE 6','100 kg for 8 my RPE 6','100 קילו ל-8 ה-RPE בפועל 6']){
  assert.equal(parseSetDictation(text,{...opts,unit}).ok,false,text);
 }
});

for(const [locale,stem,half,variants] of [
 ['he','100 קילו לשמונה, ה־RIR שלי היה','חצי',['מאה קילו כפול שמונה יצא לי אר אי אר של חצי','100 קילו 8 חזרות ה-RIR שלי: חצי']],
 ['en','100kgx8 my RIR was','half',['100 kg for 8, I got an RIR of half','100 kg 8 reps, my RIR: half']],
]){
 test(locale+' spoken half reserve after a personal label corrects only the automatic suggestion',()=>{
  assert.equal(parseSetDictation(stem,opts).ok,false);
  const automatic={done:false,amount:8,weight:105,weightSource:'automatic',targetRpe:8};
  const manual={...automatic,weight:96.375,weightSource:'manual'};
  for(const text of [joinDictation(stem,half,' '),...variants]){
   const report=parseSetDictation(text,opts);
   assert.deepEqual(report,{ok:true,values:{weight:100,amount:8,actualRpe:9.5}},text);
   const item={exerciseId:'bench',unit:'reps',targetRpe:8,results:[{...report.values,done:true},automatic]};
   const session={before:0,after:null};
   assert.equal(automaticSetDraft(item,1,session,automatic,true,0).weight,96.25);
   assert.equal(automaticSetDraft(item,1,session,manual,true,0).weight,96.375);
   assert.equal(item.targetRpe,8);
  }
 });
}
test('spoken half needs one explicit reserve rating for a repetition set',()=>{
 for(const text of [
  '100kgx8 my RIR was half / 10','100 kg 8 reps my RIR was half a rep',
  '100 kg 8 reps my RIR washalf','100 kg 8 reps my RPE was half',
  '100 kg 8 reps my RIR was half RPE 6','100 kg 8 reps target RIR of half',
  '100 קילו 8 חזרות ה-RIR שלי היה חצי כאב 2','100 קילו 8 חזרות יצא לי RIR של חצי ולא שתיים',
  '100 קילו 8 חזרות ה-RIR שלי היה חצי מתוך 10','100 קילו 8 חזרות יעד RIR של חצי',
 ])assert.equal(parseSetDictation(text,opts).ok,false,text);
 for(const unit of ['seconds','minutes']){
  assert.equal(parseSetDictation('0 kg 60 seconds my RIR was half',{...opts,unit}).ok,false);
  assert.equal(parseSetDictation('0 קילו דקה ה-RIR שלי חצי',{...opts,unit}).ok,false);
 }
});

for(const [lang,prefix,suffix,effort] of [
 ['HE','100 קילו 8 חזרות RPE 6',' וחצי',6.5],
 ['EN','100 kg 8 reps RPE 6',' and a half',6.5],
 ['HE','100 קילו 8 חזרות RIR 1',',5',8.5],
 ['EN','100 kg 8 reps RIR 1','.5',8.5]
]){
 const full=prefix+suffix;
 const result=(transcript,isFinal)=>({0:{transcript},isFinal});
 for(const mode of ['direct','revised interim','sentence end']){
  test(lang+' '+effort+' warns when a single recognition result loses its ending '+mode,()=>{
   const read=createSetRecognitionReader();
   assert.equal(read({resultIndex:0,results:[result(full,false)]}).finalText,'');
   if(mode==='revised interim')read({resultIndex:0,results:[result(prefix,false)]});
   const final=prefix+(mode==='sentence end'?'.':'');
   const received=read({resultIndex:0,results:[result(final,true)]});
   assert.equal(received.finalText,final);
   assert.equal(received.incomplete,true);
   assert.equal(parseSetDictation(final,opts).values.actualRpe,effort===6.5?6:9);
  });
 }
 test(lang+' '+effort+' keyboard correction changes the suggestion and keeps a manual choice',()=>{
  const corrected=parseSetDictation(full,opts);
  assert.equal(corrected.values.actualRpe,effort);
  const item={exerciseId:'bench',unit:'reps',targetRpe:8,results:Array.from({length:2},()=>({done:false,amount:8,weight:100,actualRpe:null}))};
  const session={before:0,after:null};
  assert.equal(previewNextSetLoad(item,0,session,parseSetDictation(prefix,opts).values,0).weight,effort===6.5?105:97.5);
  assert.equal(previewNextSetLoad(item,0,session,corrected.values,0).weight,effort===6.5?103.75:98.75);
  const manual={...item.results[1],weight:96.375,weightSource:'manual',targetRpe:8};
  item.results[0]={...corrected.values,done:true};
  assert.equal(automaticSetDraft(item,1,session,manual,true,0).weight,96.375);
  assert.equal(item.targetRpe,8);
 });
 test(lang+' '+effort+' complete finals and punctuation changes do not leave a missing speech warning',()=>{
  for(const [initial,final] of [[full,full],[prefix+'.',prefix],[full,prefix.slice(0,-1)+'7']]){
   const read=createSetRecognitionReader();
   read({resultIndex:0,results:[result(initial,false)]});
   const received=read({resultIndex:0,results:[result(final,true)]});
   assert.equal(received.finalText,final);
   assert.equal(received.incomplete,false);
  }
 });
}

for(const [prefix,suffix] of [['100 קילו 8 חזרות RPE 6','וחצי'],['100 kg 8 reps RPE 6','and a half']]){
 test('a later final can resolve a shortened result without repeating the prefix '+suffix,()=>{
  const read=createSetRecognitionReader(),first={isFinal:true,0:{transcript:prefix}};
  read({resultIndex:0,results:[{isFinal:false,0:{transcript:prefix+' '+suffix}}]});
  const start=read({resultIndex:0,results:[first]});
  assert.equal(start.incomplete,true);
  const end=read({resultIndex:1,results:[first,{isFinal:true,0:{transcript:suffix}}]});
  assert.equal(end.incomplete,false);
  assert.equal(end.finalText,suffix);
  assert.equal(parseSetDictation(joinDictation(start.finalText,end.finalText,' '),opts).values.actualRpe,6.5);
 });
}

for(const [lang,initial,final,weight,actualRpe] of [
 ['HE','12,5 קילו 8 חזרות RPE 6','125 קילו, 8 חזרות, RPE 6.',125,6],
 ['EN','12.5 kg 8 reps RPE 6','125 kg, 8 reps, RPE 6.',125,6],
 ['HE','8 חזרות עם 12.5 קילו RPE 6','8 חזרות עם 12 קילו RPE 6',12,6],
 ['EN','8 reps with 12.5 kg RPE 6','8 reps with 12 kg RPE 6',12,6],
 ['HE','100 קילו 8 חזרות RIR 1,5','100 קילו, 8 חזרות, RIR 1',100,9],
 ['EN','100 kg 8 reps RPE 6.5','100 kg, 8 reps, RPE 6.',100,6]
]){
 for(const revised of [false,true])test(lang+' decimal change in speech '+final+' revised='+revised,()=>{
  const read=createSetRecognitionReader();
  const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
  assert.equal(send(initial,false).finalText,'');
  if(revised)send(final,false);
  const received=send(final,true);
  assert.equal(received.finalText,final);
  assert.deepEqual(parseSetDictation(received.finalText,opts).values,{weight,amount:8,actualRpe});
  assert.notDeepEqual(parseSetDictation(initial,opts).values,{weight,amount:8,actualRpe});
  assert.equal(received.decimalRisk,true);
 });
}
test('decimal change in speech can resolve before finalization or span two results',()=>{
 const chunk=(transcript,isFinal)=>({0:{transcript},isFinal});
 for(const [initial,interim,final,risk] of [
  ['12.5 kg','125 kg','12,5 kg',false],
  ['12.5 kg','12.5 kg','15 kg',false],
  ['12.0 kg','12.0 kg','12 kg',false],
  ['12.5 kg','125 kg','125 kg',true]
 ]){
  const read=createSetRecognitionReader();
  const prefix=chunk('8 reps at',true);
  read({resultIndex:0,results:[prefix,chunk(initial,false)]});
  read({resultIndex:1,results:[prefix,chunk(interim,false)]});
  const result=read({resultIndex:1,results:[prefix,chunk(final+' RPE 6',true)]});
  assert.equal(result.finalText,final+' RPE 6');
  assert.equal(result.decimalRisk,risk,final);
 }
});

for(const [initial,final,expected] of [
 ['I lifted twelve point five kilos eight reps RPE six','125 kg, 8 reps, RPE 6.',125],
 ['הרמתי שתיים עשרה נקודה חמש קילו שמונה חזרות RPE שש','125 קילו, 8 חזרות, RPE 6.',125],
 ['8 חזרות ב-12,5 קילו RPE 6','125 קילו 8 חזרות RPE 6',125],
 ['I did 12 and a half pounds 8 reps RPE 6','125 lb 8 reps RPE 6',56.69904625],
 ['12½ kg 8 reps RPE 6','125 kg 8 reps RPE 6',125],
 ['.5 kg 8 reps RPE 6','5 kg 8 reps RPE 6',5],
 ['0.5 קילו 8 חזרות RPE 6','5 קילו 8 חזרות RPE 6',5],
 ['I did 12.5 kg 8 reps RPE 6','12 kg 8 reps RPE 6',12]
]){
 test('spoken load loses a fraction after rewording · '+initial,()=>{
  const read=createSetRecognitionReader();
  const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
  assert.equal(send(initial,false).finalText,'');
  send(final,false);
  const result=send(final,true);
  assert.equal(result.finalText,final);
  const parsed=parseSetDictation(result.finalText,opts);
  assert.deepEqual(parsed.values,{weight:expected,amount:8,actualRpe:6});
  assert.notEqual(parseSetDictation(initial,opts).values.weight,expected);
  assert.equal(result.decimalRisk,true);
 });
}

test('spoken load survives a missing unit in an intermediate revision',()=>{
 const read=createSetRecognitionReader();
 const chunk=(transcript,isFinal)=>({0:{transcript},isFinal});
 read({resultIndex:0,results:[chunk('twelve point five kilos',false)]});
 read({resultIndex:0,results:[chunk('125',false)]});
 const load=chunk('125 kg',true);
 read({resultIndex:0,results:[load,chunk('8 reps',false)]});
 const end=read({resultIndex:1,results:[load,chunk('8 reps RPE 6',true)]});
 assert.equal(end.finalText,'8 reps RPE 6');
 assert.equal(end.decimalRisk,true);
});

test('spoken load check ignores unrelated numbers and clears on a corrected final',()=>{
 for(const [initial,final] of [
  ['twelve point five kilos','12.5 kg 8 reps RPE 6'],
  ['שתיים עשרה וחצי קילו','12,5 קילו 8 חזרות RPE 6'],
  ['twelve point five kilos','15 kg 8 reps RPE 6'],
  ['twelve point five kilos','125 lb 8 reps RPE 6'],
  ['12.5 kg or 80 kg','I did 125 kg 8 reps RPE 6'],
  ['I did 12.5 kg','8 kg 12 reps RPE 6'],
  ['1.5 minutes','I did 15 kg 8 reps RPE 6']
 ]){
  const read=createSetRecognitionReader();
  const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
  send(initial,false);
  if(final.startsWith('12.5'))send('125 kg',false);
  assert.equal(send(final,true).decimalRisk,false,initial+' -> '+final);
 }
});

for(const [initial,final,from,to] of [
 ['100 kg 8 reps RIR 0.5','100 kg 8 reps RIR 5',9.5,5],
 ['100 קילו 8 חזרות RIR 0,5','100 קילו 8 חזרות RIR 5',9.5,5],
 ['100 kg 8 reps RIR .5','100 kg 8 reps RIR 5',9.5,5],
 ['100 kg 8 reps RIR point five','100 kg 8 reps RIR 5',9.5,5],
 ['מאה קילו שמונה חזרות אר אי אר חצי','100 קילו 8 חזרות RIR 5',9.5,5],
 ['100 kg 8 reps RIR half','100 kg 8 reps RIR 0',9.5,10],
 ['מאה קילו שמונה חזרות אר אי אר אחת וחצי','100 קילו 8 חזרות RIR 1',8.5,9],
 ['one hundred kilos eight reps RPE six and a half','100 kg 8 reps RPE 6',6.5,6],
 ['מאה קילו שמונה חזרות אר פי אי תשע וחצי','100 קילו 8 חזרות RPE 9',9.5,9],
 ['100 kg 8 reps my actual RPE was eight and a half','100 kg 8 reps RPE 8',8.5,8],
 ['100 קילו 8 חזרות ה-RPE שלי בפועל היה שמונה וחצי','100 קילו 8 חזרות RPE 8',8.5,8],
 ['100 kg 8 reps RPE 8.5','100 kg 8 reps my RPE was 8',8.5,8],
 ['100 קילו 8 חזרות RPE 8.5','100 קילו 8 חזרות ה-RPE שלי היה 8',8.5,8],
 ['100 kg 8 reps my effort was eight and a half out of ten','100 kg 8 reps effort 8/10',8.5,8],
 ['100 kg 8 reps my RIR was point five','100 kg 8 reps RIR 5',9.5,5],
 ['100 קילו 8 חזרות ה-RIR שלי היה חצי','100 קילו 8 חזרות RIR 5',9.5,5],
 ['100 kg 8 reps 0.5 RIR','100 kg 8 reps 5 RIR',9.5,5],
 ['100 kg 8 reps I had half a rep in reserve','100 kg 8 reps I had five reps in reserve',9.5,5],
 ['100 קילו 8 חזרות נשארה לי חצי חזרה ברזרבה','100 קילו 8 חזרות נשארו לי חמש חזרות ברזרבה',9.5,5]
]){
 test('revised effort loses a half step · '+initial,()=>{
  const read=createSetRecognitionReader();
  const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
  assert.equal(parseSetDictation(initial,opts).values.actualRpe,from);
  assert.equal(send(initial,false).finalText,'');
  send(final,false);
  const received=send(final,true);
  assert.equal(received.finalText,final);
  assert.equal(parseSetDictation(received.finalText,opts).values.actualRpe,to);
  assert.equal(received.decimalRisk,true);
 });
}

test('effort comparison respects the scale, ignores unrelated values and clears on correction',()=>{
 for(const [initial,final] of [
  ['RIR half','RPE 5'],['RPE six and a half','RIR 6'],['RIR half','RIR 3'],
  ['RIR half or RIR 2','RIR 5'],['0.5 kg','RIR 5'],['RIR half','5 kg'],
  ['RIR half','RIR 0,5'],['RPE six and a half','RPE 6.5']
 ]){
  const read=createSetRecognitionReader();
  const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
  send(initial,false);
  if(final==='RIR 0,5')send('RIR 5',false);
  assert.equal(send(final,true).decimalRisk,false,initial+' -> '+final);
 }
});

test('half reserve survives a split result and keyboard correction respects target and manual load',()=>{
 const read=createSetRecognitionReader(),chunk=(transcript,isFinal)=>({isFinal,0:{transcript}});
 const prefix=chunk('100 kg 8 reps',true);
 read({resultIndex:0,results:[prefix,chunk('RIR half',false)]});
 read({resultIndex:1,results:[prefix,chunk('RIR',false)]});
 const last=read({resultIndex:1,results:[prefix,chunk('RIR 5',true)]});
 assert.equal(last.finalText,'RIR 5');
 assert.equal(last.decimalRisk,true);
 const item={exerciseId:'bench',unit:'reps',targetRpe:8,results:Array.from({length:2},()=>({done:false,amount:8,weight:100,actualRpe:null}))};
 const session={before:0,after:null};
 const corrected=parseSetDictation('100 kg 8 reps RIR 0.5',opts).values;
 assert.equal(previewNextSetLoad(item,0,session,corrected,0).weight,96.25);
 item.results[0]={...corrected,done:true};
 const manual={...item.results[1],weight:96.375,weightSource:'manual',targetRpe:8};
 assert.equal(automaticSetDraft(item,1,session,manual,true,0).weight,96.375);
 assert.equal(item.targetRpe,8);
});

test('personal effort comparison requires a single matching scale and accepts a restored fraction',()=>{
 const initial='100 kg 8 reps I had half a rep in reserve';
 for(const [start,end] of [
  [initial,'100 kg 8 reps my RPE was 5'],
  [initial,'100 kg 8 reps I had three reps in reserve'],
  [initial,'100 kg 8 reps RIR 0.5'],
  [initial+' or two in reserve','100 kg 8 reps RIR 5'],
  ['100 kg 8 reps target RPE was eight and a half','100 kg 8 reps RPE 8'],
  ['100 kg 8 reps my RPE was eight and a half','100 kg 8 reps RIR 8']
 ]){
  const read=createSetRecognitionReader();
  const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
  send(start,false);
  if(end.endsWith('0.5'))send('100 kg 8 reps RIR 5',false);
  assert.equal(send(end,true).decimalRisk,false,start+' -> '+end);
 }
});

for(const [prefix,options] of [
 ['20 lb per side 8 reps',{...opts,displayUnit:'lb',perSide:true}],
 ['10 kg 30 seconds',{...opts,unit:'seconds'}]
]){
 test('personal effort comparison uses workout units · '+prefix,()=>{
  const read=createSetRecognitionReader(options);
  const send=(suffix,isFinal)=>read({resultIndex:0,results:[{0:{transcript:prefix+suffix},isFinal}]});
  send(' my RPE was eight and a half',false);
  assert.equal(send(' RPE 8',true).decimalRisk,true);
 });
}

test('personal RPE correction changes the suggestion but preserves a manual next load',()=>{
 const session={before:0,after:null};
 const item={exerciseId:'bench',unit:'reps',targetRpe:8,results:Array.from({length:2},()=>({done:false,amount:8,weight:100,actualRpe:null}))};
 const rounded=parseSetDictation('100 kg 8 reps RPE 8',opts).values;
 const corrected=parseSetDictation('100 kg 8 reps my actual RPE was eight and a half',opts).values;
 assert.equal(previewNextSetLoad(item,0,session,rounded,0).weight,100);
 assert.equal(previewNextSetLoad(item,0,session,corrected,0).weight,98.75);
 item.results[0]={...corrected,done:true};
 const manual={...item.results[1],weight:96.375,weightSource:'manual',targetRpe:8};
 assert.equal(automaticSetDraft(item,1,session,manual,true,0).weight,96.375);
 assert.equal(item.targetRpe,8);
});

for(const [initial,final,options=opts] of [
 ['weight twelve point five 8 reps RPE 6','125 kg 8 reps RPE 6'],
 ['משקל 12 וחצי 8 חזרות RPE 6','125 קילו 8 חזרות RPE 6'],
 ['I did 12.5 kg 8 reps RPE 6','weight 125 reps 8 RPE 6'],
 ['12,5 קילו 8 חזרות RPE 6','משקל 125 חזרות 8 RPE 6'],
 ['weight 12.5 reps 8 RPE 6','8 reps weight 125 RPE 6'],
 ['load twelve and a half per side 8 reps RPE 6','125 lb per side 8 reps RPE 6',{...opts,displayUnit:'lb',perSide:true}],
 ['משקל 12.5 30 שניות RPE 6','12 קילו 30 שניות RPE 6',{...opts,unit:'seconds'}],
 ['WEIGHT TWELVE POINT FIVE 8 REPS RPE 6','125 kg 8 reps RPE 6']
]){
 test('reworded load with a display unit requires decimal review · '+initial,()=>{
  const read=createSetRecognitionReader(options);
  const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
  const first=parseSetDictation(initial,options),last=parseSetDictation(final,options);
  assert.ok(first.ok&&last.ok);
  assert.notEqual(first.values.weight,last.values.weight);
  assert.equal(send(initial,false).finalText,'');
  send(final,false);
  const result=send(final,true);
  assert.equal(result.finalText,final);
  assert.equal(result.decimalRisk,true);
 });
}

for(const label of ['weight twelve point five','משקל 12 וחצי']){
 test('isolated labelled load survives a split final · '+label,()=>{
  const read=createSetRecognitionReader(opts);
  const chunk=(transcript,isFinal)=>({0:{transcript},isFinal});
  read({resultIndex:0,results:[chunk(label,false)]});
  const prefix=chunk('125',true);
  read({resultIndex:0,results:[prefix]});
  const result=read({resultIndex:1,results:[prefix,chunk('kg 8 reps RPE 6',true)]});
  assert.equal(result.finalText,'kg 8 reps RPE 6');
  assert.equal(result.decimalRisk,true);
 });
}

test('implicit load comparison needs one matching display unit and no competing values',()=>{
 for(const [initial,final,options=opts] of [
  ['weight twelve point five 8 reps RPE 6','125 lb 8 reps RPE 6'],
  ['משקל 12 וחצי 8 חזרות RPE 6','125 קילו 8 חזרות RPE 6',{...opts,displayUnit:'lb'}],
  ['weight twelve point five','125 kg 8 reps RPE 6',{...opts,requireMassUnit:true}],
  ['weight twelve point five or weight 80','125 kg 8 reps RPE 6'],
  ['target weight twelve point five 8 reps RPE 6','125 kg 8 reps RPE 6'],
  ['twelve point five','125 kg 8 reps RPE 6'],
  ['weight twelve point five 8 reps RPE 6','15 kg 8 reps RPE 6'],
  ['weight twelve point five 8 reps RPE 6','12.5 kg 8 reps RPE 6']
 ]){
  const read=createSetRecognitionReader(options);
  const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
  send(initial,false);
  if(final.startsWith('12.5'))send('125 kg',false);
  assert.equal(send(final,true).decimalRisk,false,initial+' -> '+final);
 }
});

for(const [initial,final,options=opts] of [
 ['1.25 kg 8 reps RPE 6','12.5 kg 8 reps RPE 6'],
 ['משקל 1,25 חזרות 8 RPE 6','12,5 קילו 8 חזרות RPE 6'],
 ['102.5 kg 8 reps RPE 6','8 reps weight 10.25 RPE 6'],
 ['8 חזרות 82.5 קילו RPE 6','8.25 קילו 8 חזרות RPE 6'],
 ['one point two five kilos 8 reps RPE 6','12.5 kg 8 reps RPE 6'],
 ['0.875 kg 30 seconds RPE 6','87.5 kg 30 seconds RPE 6',{...opts,unit:'seconds'}],
 ['1.25 lb per side 8 reps RPE 6','12.5 lb per side 8 reps RPE 6',{...opts,displayUnit:'lb',perSide:true}],
 ['0.29 kg 8 reps RPE 6','2.9 kg 8 reps RPE 6']
]){
 test('shifted decimal requires review · '+initial,()=>{
  const first=parseSetDictation(initial,options),last=parseSetDictation(final,options);
  assert.ok(first.ok&&last.ok);
  assert.notEqual(first.values.weight,last.values.weight);
  for(const revised of [false,true]){
   const read=createSetRecognitionReader(options);
   const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
   send(initial,false);
   if(revised)send(final,false);
   const result=send(final,true);
   assert.equal(result.finalText,final);
   assert.equal(result.decimalRisk,true);
  }
 });
}

test('shifted decimal compares the same unit across segments and clears after correction',()=>{
 const chunk=(transcript,isFinal)=>({0:{transcript},isFinal});
 for(const [final,risk] of [['12.5 kg',true],['1,25 kg',false],['12.5 lb',false],['12.75 kg',false]]){
  const read=createSetRecognitionReader(opts);
  const prefix=chunk('8 reps',true);
  read({resultIndex:0,results:[prefix,chunk('1.25 kg',false)]});
  read({resultIndex:1,results:[prefix,chunk('12.5 kg',false)]});
  const result=read({resultIndex:1,results:[prefix,chunk(final+' RPE 6',true)]});
  assert.equal(result.decimalRisk,risk,final);
 }
});

for(const [initial,final,actual,options=opts] of [
 ['100 kg 8 reps RIR 2','100 kg 8 reps RPE 2',2],
 ['100 קילו 8 חזרות אר פי אי שמונה','100 קילו 8 חזרות אר אי אר שמונה',2],
 ['100 kg 8 reps with two reps in reserve','100 kg 8 reps RPE 2',2],
 ['100 קילו 8 חזרות עם שתי חזרות ברזרבה','100 קילו 8 חזרות RPE 2',2],
 ['100 kg 8 reps RPE 8.5','8 reps 100 kg RIR 1',9],
 ['0 kg 30 seconds RIR 2','0 kg 30 seconds RPE 2',2,{...opts,unit:'seconds'}]
]){
 test('changed speech scale requires review without substituting effort · '+initial,()=>{
  const first=parseSetDictation(initial,options),last=parseSetDictation(final,options);
  assert.ok(first.ok&&last.ok);
  assert.notEqual(first.values.actualRpe,last.values.actualRpe);
  for(const repeated of [false,true]){
   const read=createSetRecognitionReader(options);
   const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
   send(initial,false);
   if(repeated)send(final,false);
   const result=send(final,true);
   assert.equal(result.finalText,final);
   assert.equal(parseSetDictation(result.finalText,options).values.actualRpe,actual);
   assert.equal(result.scaleRisk,true);
  }
 });
}
test('effort scale comparison across segments allows equivalent conversions and a restored scale',()=>{
 const chunk=(transcript,isFinal)=>({0:{transcript},isFinal});
 for(const [final,risk] of [['RPE 2',true],['RPE 8',false],['RIR 2',false],['RIR 3',false]]){
  const read=createSetRecognitionReader(opts),prefix=chunk('100 kg 8 reps',true);
  read({resultIndex:0,results:[prefix,chunk('RIR 2',false)]});
  read({resultIndex:1,results:[prefix,chunk('RPE 2',false)]});
  const result=read({resultIndex:1,results:[prefix,chunk(final,true)]});
  assert.equal(result.scaleRisk,risk,final);
  assert.equal(result.finalText,final);
 }
});
test('a single score, same scale and ambiguous hypotheses do not trigger a scale alert',()=>{
 for(const initial of ['', 'RIR 2 or RIR 3', '100 kg 8 reps', 'RPE 8','RIR 5']){
  const read=createSetRecognitionReader(opts);
  const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
  if(initial)send(initial,false);
  assert.equal(send('100 kg 8 reps RPE 5',true).scaleRisk,false,initial);
 }
});

test('a scale revision can coincide with a dropped load decimal',()=>{
 const read=createSetRecognitionReader(opts);
 const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
 send('12.5 kg 8 reps RIR 2',false);
 const result=send('125 kg 8 reps RPE 2',true);
 assert.equal(result.decimalRisk,true);
 assert.equal(result.scaleRisk,true);
 assert.equal(result.finalText,'125 kg 8 reps RPE 2');
});

for(const [initial,final,options=opts] of [
 ['100 pounds 8 reps RPE 6','100 kg 8 reps RPE 6'],
 ['100 קילו 8 חזרות RPE 6','100 פאונד 8 חזרות RPE 6'],
 ['100 lb 8 reps RPE 6','weight 100 reps 8 RPE 6'],
 ['100 קילו 8 חזרות RPE 6','משקל 100 חזרות 8 RPE 6',{...opts,displayUnit:'lb'}],
 ['12.5 lb per side 8 reps RPE 6','12.5 kg per side 8 reps RPE 6',{...opts,perSide:true}],
 ['0.5 kg 30 seconds RPE 6','30 seconds 1 lb RPE 6',{...opts,unit:'seconds'}]
]){
 test('changed dictation load unit requires review · '+initial+' → '+final,()=>{
  const first=parseSetDictation(initial,options),last=parseSetDictation(final,options);
  assert.ok(first.ok&&last.ok);
  assert.notEqual(first.values.weight,last.values.weight);
  for(const repeat of [false,true]){
   const read=createSetRecognitionReader(options);
   const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
   send(initial,false);
   if(repeat)send(final,false);
   const result=send(final,true);
   assert.equal(result.finalText,final);
   assert.equal(result.unitRisk,true);
   assert.equal(result.scaleRisk,false);
  }
 });
}
test('load unit comparison survives split results and clears on a restored unit',()=>{
 const chunk=(transcript,isFinal)=>({0:{transcript},isFinal});
 for(const [unit,risk] of [['kg',true],['lbs',false]]){
  const read=createSetRecognitionReader(opts),prefix=chunk('8 reps',true);
  read({resultIndex:0,results:[prefix,chunk('100 pounds',false)]});
  read({resultIndex:1,results:[prefix,chunk('100',false)]});
  read({resultIndex:1,results:[prefix,chunk('100 kg',false)]});
  const result=read({resultIndex:1,results:[prefix,chunk('100 '+unit+' RPE 6',true)]});
  assert.equal(result.unitRisk,risk);
 }
});
test('a load unit must have been spoken before it can change the interpreted mass',()=>{
 for(const [initial,final] of [
  ['','100 pounds'],['weight 100','weight 100 lb'],['100 kg','100 kilos'],
  ['100 lb or 100 kg','100 kg'],['0 kg','0 lb'],['100 lb','45.359237 kg']
 ]){
  const read=createSetRecognitionReader(opts);
  const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
  if(initial)send(initial,false);
  assert.equal(send(final+' 8 reps RPE 6',true).unitRisk,false,initial+' → '+final);
 }
});
test('unit and scale changes are independent and only the final words reach the editor',()=>{
 const read=createSetRecognitionReader(opts);
 const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
 send('100 lb 8 reps RIR 2',false);
 const result=send('100 kg 8 reps RPE 2',true);
 assert.equal(result.unitRisk,true);
 assert.equal(result.scaleRisk,true);
 assert.equal(result.finalText,'100 kg 8 reps RPE 2');
});

test('keyboard unit correction restores the next load preview and leaves a manual next set alone',()=>{
 const parsed=text=>parseSetDictation(text+' 8 reps RPE 6',opts).values;
 const item={exerciseId:'bench',unit:'reps',targetRpe:8,results:Array.from({length:2},()=>({done:false,amount:8,weight:100,actualRpe:null}))};
 const session={before:0,after:null};
 const corrected=parsed('100 lb');
 assert.equal(previewNextSetLoad(item,0,session,parsed('100 kg'),0).weight,105);
 assert.ok(Math.abs(previewNextSetLoad(item,0,session,corrected,0).weight-47.62719885)<1e-6);
 item.results[0]={...corrected,done:true};
 const manual={...item.results[1],weight:46.375,weightSource:'manual',targetRpe:8};
 assert.equal(automaticSetDraft(item,1,session,manual,true,0).weight,46.375);
 assert.equal(item.targetRpe,8);
});

for(const [initial,final,perSide] of [
 ['20 kg per side 8 reps RPE 6','20 kg 8 reps RPE 6',false],
 ['20 קילו לכל צד 8 חזרות RPE 6','20 קילו 8 חזרות RPE 6',false],
 ['weight 20 each side 8 reps RPE 6','weight 20 total 8 reps RPE 6',false],
 ['40 lb total 8 reps RPE 6','40 lb 8 reps RPE 6',true],
 ['משקל 40 כולל 8 חזרות RPE 6','משקל 40 חזרות 8 RPE 6',true],
 ['40 קילו כולל 8 חזרות RPE 6','40 קילו לכל צד 8 חזרות RPE 6',true]
]){
 test('dictation must review a lost or reversed load basis · '+initial,()=>{
  const options={...opts,perSide};
  assert.deepEqual(parseSetDictation(initial,options),{ok:false,reason:'basis'});
  assert.equal(parseSetDictation(final,options).ok,true);
  const read=createSetRecognitionReader(options);
  const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
  send(initial,false);
  send(final,false);
  const result=send(final,true);
  assert.equal(result.finalText,final);
  assert.equal(result.basisRisk,true);
  assert.equal(result.unitRisk,false);
 });
}
test('load basis review follows split speech and is independent of pounds and effort changes',()=>{
 const read=createSetRecognitionReader(opts);
 const chunk=(transcript,isFinal)=>({0:{transcript},isFinal});
 const prefix=chunk('8 reps',true);
 read({resultIndex:0,results:[prefix,chunk('20 lb per side',false)]});
 read({resultIndex:1,results:[prefix,chunk('20 lb RIR 2',false)]});
 const result=read({resultIndex:1,results:[prefix,chunk('20 kg RPE 2',true)]});
 assert.equal(result.finalText,'20 kg RPE 2');
 assert.equal(result.basisRisk,true);
 assert.equal(result.unitRisk,true);
 assert.equal(result.scaleRisk,true);
});
test('a matching or absent basis does not require an extra check on a new recording',()=>{
 for(const [initial,perSide] of [['20 kg total',false],['20 קילו לכל צד',true],['20 kg',true],['8 reps total',true],['',false]]){
  const read=createSetRecognitionReader({...opts,perSide});
  const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
  if(initial)send(initial,false);
  assert.equal(send('20 kg 8 reps RPE 6',true).basisRisk,false,initial);
 }
});

test('only the user correction supplies a new total for the next set preview',()=>{
 const parsed=text=>parseSetDictation(text+' 8 reps RPE 6',opts).values;
 const item={exerciseId:'bench',unit:'reps',targetRpe:8,results:Array.from({length:2},()=>({done:false,amount:8,weight:20,actualRpe:null}))};
 const session={before:0,after:null};
 const unqualified=parsed('20 kg'),corrected=parsed('40 kg total');
 assert.equal(unqualified.weight,20);
 assert.equal(previewNextSetLoad(item,0,session,unqualified,0).weight,21);
 assert.equal(previewNextSetLoad(item,0,session,corrected,0).weight,42);
 item.results[0]={...corrected,done:true};
 const manual={...item.results[1],weight:37.125,weightSource:'manual',targetRpe:8};
 assert.equal(automaticSetDraft(item,1,session,manual,true,0).weight,37.125);
 assert.equal(item.targetRpe,8);
});

for(const [initial,final,amount,unit='seconds'] of [
 ['0 kg 2 seconds RPE 6','0 kg 2 minutes RPE 6',120],
 ['0 קילו 2 דקות RPE 6','0 קילו 2 שניות RPE 6',2],
 ['0 kg two minutes','0 kg two seconds RPE 6',2],
 ['0 קילו ל־2 שניות','0 קילו ל־2 דקות RPE 6',120],
 ['60 sec','0 kg 60 min RPE 6',60,'minutes'],
 ['0 kg 2.05 minutes RPE 6','0 kg 2 seconds RPE 6',2],
 ['0 kg 20 seconds RIR 2','0 kg 20 minutes RPE 2',1200]
]){
 test('changed duration unit needs review · '+initial,()=>{
  const options={...opts,unit},read=createSetRecognitionReader(options);
  const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
  send(initial,false);
  send(final,false);
  const result=send(final,true);
  assert.equal(result.finalText,final);
  assert.equal(parseSetDictation(result.finalText,options).values.amount,amount);
  assert.equal(result.unitRisk,false);
  assert.equal(result.scaleRisk,initial.includes('RIR'));
  assert.equal(result.durationRisk,true);
 });
}

test('split timed report keeps duration evidence across an incomplete revision and clears on recovery',()=>{
 const read=createSetRecognitionReader({...opts,unit:'seconds'});
 const prefix={0:{transcript:'0 kg'},isFinal:true};
 const send=(transcript,isFinal=false)=>read({resultIndex:1,results:[prefix,{0:{transcript},isFinal}]});
 read({resultIndex:0,results:[prefix,{0:{transcript:'2 minutes'},isFinal:false}]});
 send('2');
 assert.equal(send('2 seconds RPE 7').durationRisk,true);
 assert.equal(send('120 seconds RPE 7',true).durationRisk,false);
});

test('equivalent times, ordinary extensions and unrelated counts do not add a duration check',()=>{
 for(const [initial,final,unit='seconds'] of [
  ['2 minutes','120 seconds'],['123 seconds','2.05 minutes'],['90 שניות','דקה וחצי'],
  ['1 minute','1 minute and 30 seconds'],['2 minutes','3 minutes'],
  ['2 seconds 4 minutes','2 minutes'],['','2 minutes'],['2 seconds','2 reps','reps']
 ]){
  const read=createSetRecognitionReader({...opts,unit});
  const send=(phrase,isFinal)=>read({resultIndex:0,results:[{0:{transcript:'0 kg '+phrase+' RPE 6'},isFinal}]});
  if(initial)send(initial,false);
  assert.equal(send(final,true).durationRisk,false,initial+' → '+final);
 }
});

for(const [initial,final] of [
 ['100 kg 8 reps target RPE 8','100 kg 8 reps RPE 8'],
 ['100 kg 8 reps target RPE8','100 kg 8 reps RPE8'],
 ['100 קילו 8 חזרות יעד RIR2','100 קילו 8 חזרות RIR2'],
 ['100 קילו 8 חזרות RPE יעד 8','100 קילו 8 חזרות RPE 8'],
 ['100 kg 8 reps R.I.R. target of two','100 kg 8 reps RIR 2'],
 ['100 קילו 8 חזרות יעד ה־RIR שלי 2','100 קילו 8 חזרות RIR 2'],
 ['planned R P E of eight','100 kg 8 reps RPE 8'],
 ['100 קילו 8 חזרות ביעד אר פי אי שמונה','100 קילו 8 חזרות RPE 8'],
 ['100 קילו 8 חזרות מאמץ מתוכנן 8 מתוך 10','100 קילו 8 חזרות מאמץ 8 מתוך 10'],
 ['100 kg 8 reps goal effort 8 out of 10','100 kg 8 reps effort 8 out of 10']
]){
 test('dropping an explicit effort target requires actual-effort review · '+initial,()=>{
  const read=createSetRecognitionReader(opts);
  const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
  assert.equal(parseSetDictation(initial,opts).ok,false);
  send(initial,false);
  send(final,false);
  const result=send(final,true);
  assert.equal(result.finalText,final);
  assert.equal(parseSetDictation(result.finalText,opts).values.actualRpe,8);
  assert.equal(result.targetRisk,true);
 });
}
test('a split target is remembered across revisions alongside a scale warning',()=>{
 const read=createSetRecognitionReader(opts);
 const prefix={0:{transcript:'100 kg 8 reps'},isFinal:true};
 const segment=transcript=>({0:{transcript},isFinal:false});
 read({resultIndex:0,results:[prefix,segment('target'),segment('RIR 2')]});
 const result=read({resultIndex:1,results:[prefix,{0:{transcript:'RPE 2'},isFinal:true}]});
 assert.equal(result.targetRisk,true);
 assert.equal(result.scaleRisk,true);
 assert.equal(result.finalText,'RPE 2');
});
test('a new recording, actual effort and unrelated goals need no target check',()=>{
 for(const initial of ['','100 kg 8 reps actual RPE 8','בפועל ה־RPE שלי 8','target weight 100 kg 8 reps RPE 8',
  'יעד 8 חזרות עם 100 קילו RPE 6','retarget RPE','100 kg 8 reps RPE 8','target reps 8']){
  const read=createSetRecognitionReader(opts);
  const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
  if(initial)send(initial,false);
  assert.equal(send('100 kg 8 reps RPE 8',true).targetRisk,false,initial);
 }
});
test('correcting dictated effort changes the preview without replacing the manual next weight',()=>{
 const item={exerciseId:'bench',unit:'reps',targetRpe:8,results:Array.from({length:2},()=>({done:false,amount:8,weight:100,actualRpe:null}))};
 const session={before:0,after:null};
 const uncorrected=parseSetDictation('100 kg 8 reps RPE 8',opts).values;
 const actual=parseSetDictation('100 kg 8 reps actual RPE 6',opts).values;
 assert.equal(previewNextSetLoad(item,0,session,uncorrected,0).weight,100);
 assert.equal(previewNextSetLoad(item,0,session,actual,0).weight,105);
 item.results[0]={...actual,done:true};
 const manual={...item.results[1],weight:103.125,weightSource:'manual',targetRpe:8};
 assert.equal(automaticSetDraft(item,1,session,manual,true,0).weight,103.125);
 assert.equal(item.targetRpe,8);
});

for(const [initial,final] of [
 ['100 kg 8 reps pain 6','100 kg 8 reps RPE 6'],
 ['100 קילו 8 חזרות כאב שש','100 קילו 8 חזרות RPE 6'],
 ['pain level: six out of ten 100 kg 8 reps RPE 8','100 kg 8 reps RPE 8'],
 ['100 קילו 8 חזרות וכאב 3 מתוך 10 RIR 2','100 קילו 8 חזרות RIR 2'],
 ['my pain was 6','100 kg 8 reps RPE 6'],
 ['הכאב שלי היה שש','100 קילו 8 חזרות RPE 6'],
 ['pain score of 0.5','100 kg 8 reps RPE 6'],
 ['כאב אפס ואז כאב 4','100 קילו 8 חזרות RPE 6'],
]){
 test('a revised pain report requires manual entry: '+initial,()=>{
  const read=createSetRecognitionReader(opts);
  const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
  assert.equal(parseSetDictation(initial,opts).ok,false);
  send(initial,false);
  send(final,false);
  const result=send(final,true);
  assert.equal(result.finalText,final);
  assert.equal(parseSetDictation(final,opts).ok,true);
  assert.equal(result.painRisk,true);
 });
}
test('a pain label and score can span results without becoming a set value',()=>{
 const read=createSetRecognitionReader(opts);
 const prefix={0:{transcript:'100 kg 8 reps'},isFinal:true};
 const segment=transcript=>({0:{transcript},isFinal:false});
 read({resultIndex:0,results:[prefix,segment('pain'),segment('six')]});
 const result=read({resultIndex:1,results:[prefix,{0:{transcript:'RPE 6'},isFinal:true}]});
 assert.equal(result.painRisk,true);
 assert.equal(result.finalText,'RPE 6');
 assert.deepEqual(parseSetDictation('100 kg 8 reps '+result.finalText,opts).values,{weight:100,amount:8,actualRpe:6});
});
test('a clean recording, zero pain, negation and unrelated words do not block a set',()=>{
 for(const initial of ['','100 kg 8 reps RPE 6','pain 0/10','כאב אפס','no pain 8 reps','ללא כאב 8 חזרות','אין כאב שש חזרות','Spain 6','כאב ראש','painter 6']){
  const read=createSetRecognitionReader(opts);
  const send=(transcript,isFinal)=>read({resultIndex:0,results:[{0:{transcript},isFinal}]});
  if(initial)send(initial,false);
  assert.equal(send('100 kg 8 reps RPE 6',true).painRisk,false,initial);
 }
});
