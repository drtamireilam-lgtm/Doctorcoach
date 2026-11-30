import test from 'node:test';
import assert from 'node:assert/strict';
import {resetAppearance,colorsFor,themeTokens,contrast,appearanceWithMode} from '../lib/advanced-theme.ts';
test('DoctorCoach Clear default uses neutral surfaces, readable blue controls and a paired dark mode',()=>{
 const colors=colorsFor(resetAppearance),tokens=themeTokens(resetAppearance);
 assert.equal(colors.background,'#f4f5f7');
 assert.equal(colors.accent,'#1764c0');
 assert.equal(colors.button,'#1764c0');
 assert.ok(contrast(tokens['--dc-button-text'],colors.button)>=4.5);
 const dark=appearanceWithMode(resetAppearance,'dark');
 assert.equal(colorsFor(dark).background,'#101217');
 assert.ok(contrast(themeTokens(dark)['--dc-button-text'],colorsFor(dark).button)>=4.5);
 assert.deepEqual(appearanceWithMode(dark,'light'),resetAppearance);
});
