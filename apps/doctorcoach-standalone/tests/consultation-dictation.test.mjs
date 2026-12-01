import test from 'node:test';
import assert from 'node:assert/strict';
import {splitDictation,proposedDictation,mergeDictation,dictationFits,prepareLocalRecognition,readRecognitionEvent} from '../lib/consultation-dictation.ts';
import {emptyConsultation} from '../lib/consultation-summary.ts';

test('Hebrew explicit section markers and negations are preserved',()=>{
 const {sections,unassigned}=splitDictation('הערה ראשונית. סעיף סיבת הפנייה כאב בכתף ימין. סעיף ממצאים ללא חום, ללא חסר נוירולוגי. סעיף המלצות ביקורת. סעיף מגבלות אימון ללא הרמת משקל. סעיף בדיקות ספירת דם.');
 assert.equal(unassigned,'הערה ראשונית.');assert.equal(sections.reason,'כאב בכתף ימין.');assert.equal(sections.findings,'ללא חום, ללא חסר נוירולוגי.');assert.equal(sections.recommendations,'ביקורת.');assert.equal(sections.trainingLimitations,'ללא הרמת משקל.');assert.equal(sections.tests,'ספירת דם.');
});
test('English headings, repeated sections and punctuation',()=>{
 const {sections,unassigned}=splitDictation('Reason: pain. Findings: no fever.\nRecommendations: review. Section findings BP 120/80.\nTests: CBC.');
 assert.equal(unassigned,'');assert.deepEqual(sections,{reason:'pain.',findings:'no fever.\nBP 120/80.',recommendations:'review.',trainingLimitations:'',tests:'CBC.'});
});
test('Free speech stays unassigned; no clinical inference or dates',()=>{
 const text='No fever. Patient reports tests were normal. Review in one month.';
 const p=proposedDictation('full',text);assert.equal(p.unassigned,text);assert.ok(Object.values(p.sections).every(v=>!v));
 const per=proposedDictation('findings',text);assert.equal(per.sections.findings,text);assert.equal(per.unassigned,'');
});
test('Append preserves existing data, date and other fields; over-limit blocks',()=>{
 const old={...emptyConsultation(),reason:'Existing reason',followupDate:'2026-12-15',findings:'a'.repeat(4000)};
 const p=proposedDictation('reason','New reason');assert.equal(mergeDictation(old,p.sections).reason,'Existing reason\nNew reason');assert.equal(mergeDictation(old,p.sections).followupDate,'2026-12-15');assert.equal(old.reason,'Existing reason');assert.equal(dictationFits(old,p.sections),true);
 assert.equal(dictationFits(old,proposedDictation('findings','b').sections),false);
});
test('Fail closed: no constructor without explicit local availability, property and successful opt-in',async()=>{
 let started=0,checked=0,created=0;
 class Legacy{constructor(){created++;} start(){started++;}}
 assert.equal(await prepareLocalRecognition({webkitSpeechRecognition:Legacy},'he-IL'),null);assert.equal(created,0);
 class CloudOnly extends Legacy{ static async available(){checked++;return 'available';}}
 assert.equal(await prepareLocalRecognition({SpeechRecognition:CloudOnly},'he-IL'),null);assert.equal(checked,0);
 class NotInstalled extends Legacy{processLocally=false;static async available(opts){assert.deepEqual(opts,{langs:['he-IL'],processLocally:true});return 'downloadable';}}
 assert.equal(await prepareLocalRecognition({SpeechRecognition:NotInstalled},'he-IL'),null);
 class Rejects extends NotInstalled{static async available(){throw Error('denied');}}
 assert.equal(await prepareLocalRecognition({SpeechRecognition:Rejects},'en-US'),null);
 class ReadOnly extends Legacy{get processLocally(){return false;} static async available(){return 'available';}}
 assert.equal(await prepareLocalRecognition({SpeechRecognition:ReadOnly},'en-US'),null);assert.equal(started,0);
});
test('Local recognition requires exact requested language and configures before start',async()=>{
 class Local{processLocally=false;static async available(opts){assert.deepEqual(opts,{langs:['en-US'],processLocally:true});return 'available';} start(){assert.equal(this.processLocally,true);}}
 const r=await prepareLocalRecognition({SpeechRecognition:Local},'en-US');assert.ok(r);assert.equal(r.lang,'en-US');assert.equal(r.continuous,true);assert.equal(r.interimResults,true);r.start();
});
test('Final chunks are deduplicated; interim text never becomes final',()=>{
 const seen=new Set(),r=(transcript,isFinal)=>({isFinal,0:{transcript}});
 assert.deepEqual(readRecognitionEvent({resultIndex:0,results:[r('No fever.',true),r('temp',false)]},seen),{finalText:'No fever.',partialText:'temp'});
 assert.deepEqual(readRecognitionEvent({resultIndex:0,results:[r('No fever.',true),r('BP 120/80.',true)]},seen),{finalText:'BP 120/80.',partialText:''});
 assert.deepEqual(readRecognitionEvent({resultIndex:1,results:[r('No fever.',true),r('BP 120/80.',true)]},seen),{finalText:'',partialText:''});
});
