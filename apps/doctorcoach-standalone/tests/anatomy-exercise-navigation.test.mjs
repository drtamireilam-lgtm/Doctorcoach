import test from 'node:test';import assert from 'node:assert/strict';
import {exerciseReturnPath,readExerciseSelection} from '../lib/anatomy-exercise-navigation.ts';
import {authHref} from '../lib/auth-language.ts';
test('exercise deep links only open an existing library entry',()=>{
 const ids=new Set(['shoulder-press']);
 assert.equal(readExerciseSelection('#library?exercise=shoulder-press',ids),'shoulder-press');
 assert.equal(readExerciseSelection('#learn?exercise=shoulder-press',ids),null);
 assert.equal(readExerciseSelection('#library?exercise=unknown',ids),null);
});

for(const lang of ['he','en'])test('sign-in preserves the public library exercise and language '+lang,()=>{
 const catalog=[{id:'wall-slide'}];
 const path=exerciseReturnPath('library','wall-slide',catalog);
 const href=authHref('/signin-with-chatgpt?return_to='+encodeURIComponent(path),lang);
 const target=new URL(href,'https://app.local').searchParams.get('return_to');
 assert.equal(target,'/?lang='+lang+'#library?exercise=wall-slide');
 assert.equal(readExerciseSelection(new URL(target,'https://app.local').hash,new Set(['wall-slide'])),'wall-slide');
});
test('sign-in carries no custom exercise or unrelated selection into the return URL',()=>{
 const catalog=[{id:'wall-slide'}];
 assert.equal(exerciseReturnPath('library','private-id',catalog),'/#library');
 assert.equal(exerciseReturnPath('library',null,catalog),'/#library');
 assert.equal(exerciseReturnPath('injuries','wall-slide',catalog),'/#injuries');
});
