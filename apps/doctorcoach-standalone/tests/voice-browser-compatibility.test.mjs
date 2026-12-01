import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectLocalRecognition,installLocalRecognition,prepareLocalRecognition} from '../lib/consultation-dictation.ts';
import {prepareWorkoutBrowserRecognition,recognitionFailure} from '../lib/training-voice-recognition.ts';
import {parseSetDictation} from '../lib/set-dictation.ts';
test('legacy WebKit API never implicitly starts in local-only mode; explicit workout opt-in uses one utterance',async()=>{
 let starts=0,created=0;
 class Webkit{constructor(){created++;}start(){starts++;}stop(){}abort(){}}
 const host={webkitSpeechRecognition:Webkit};
 assert.equal(await prepareLocalRecognition(host,'he-IL'),null);assert.equal(created,0);
 assert.equal(prepareWorkoutBrowserRecognition(host,'he-IL',false),null);assert.equal(created,0);
 const r=prepareWorkoutBrowserRecognition(host,'he-IL',true);assert.ok(r);assert.equal(r.lang,'he-IL');assert.equal(r.continuous,false);assert.equal(starts,0);r.start();assert.equal(starts,1);
});
test('local language pack offers explicit installation; no start or audio is used',async()=>{
 let installed=false,installs=0,starts=0;
 class Local{processLocally=false;static async available(o){assert.deepEqual(o,{langs:['he-IL'],processLocally:true});return installed?'available':'downloadable';}static async install(o){assert.deepEqual(o,{langs:['he-IL'],processLocally:true});installs++;installed=true;return true;}start(){starts++;}}
 const host={SpeechRecognition:Local};const a=await inspectLocalRecognition(host,'he-IL');assert.equal(a.status,'downloadable');assert.equal(a.recognition,null);assert.equal(installs,0);
 assert.equal(await installLocalRecognition(host,'he-IL'),true);assert.equal(installs,1);assert.equal(starts,0);assert.equal((await inspectLocalRecognition(host,'he-IL')).recognition.processLocally,true);
});
test('standard constructor failure can use prefixed local/explicit provider; no implicit network route',async()=>{
 class Broken{constructor(){throw Error('unsupported');}static async available(){return 'available';}}
 class Prefixed{processLocally=false;static async available(){return 'available';}start(){}stop(){}abort(){}}
 const host={SpeechRecognition:Broken,webkitSpeechRecognition:Prefixed};assert.equal((await prepareLocalRecognition(host,'en-US')).processLocally,true);assert.equal(prepareWorkoutBrowserRecognition(host,'en-US',true).processLocally,false);
});
test('common Safari Hebrew dictation output keeps explicit numeric values and rejected negatives',()=>{
 const opts={unit:'reps',displayUnit:'kg'};
 for(const s of ['עשיתי 80 קילו ו-8 חזרות ו-R.P.E. 7','עשיתי שמונים קילו ושמונה חזרות ואר פי איי שבע'])assert.deepEqual(parseSetDictation(s,opts),{ok:true,values:{weight:80,amount:8,actualRpe:7}});
 assert.equal(parseSetDictation('80 קילו 8 חזרות RPE -7',opts).ok,false);
 assert.match(recognitionFailure('not-allowed',true),/Safari/);assert.match(recognitionFailure('network',false),/דפדפן/);
});
