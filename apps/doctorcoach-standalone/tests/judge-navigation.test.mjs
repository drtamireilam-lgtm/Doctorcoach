import test from 'node:test';
import assert from 'node:assert/strict';
import {judgeLaunchHref} from '../lib/judge-navigation.ts';
test('the Judge shortcut opens the real LAB static application with the selected language',()=>{
 assert.equal(judgeLaunchHref('he'),'/lab-motion/index.html?lang=he');
 assert.equal(judgeLaunchHref('en'),'/lab-motion/index.html?lang=en');
});
