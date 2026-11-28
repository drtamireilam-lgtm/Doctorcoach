import test from 'node:test';
import assert from 'node:assert/strict';
import {AnatomyRendererUnavailableError,anatomyLoadFailure,anatomyLoadFailureMessage} from '../lib/anatomy-load-status.ts';

test('renderer failures distinguish WebGL from asset failures and preserve bilingual learning fallback',()=>{
  assert.equal(anatomyLoadFailure(new AnatomyRendererUnavailableError(new Error('renderer init'))),'renderer');
  assert.equal(anatomyLoadFailure(new Error('Model checksum mismatch')),'model');
  assert.equal(anatomyLoadFailure(null),'model');
  for(const language of ['he','en']){
    assert.match(anatomyLoadFailureMessage('renderer',language),/WebGL 2/);
    assert.doesNotMatch(anatomyLoadFailureMessage('model',language),/WebGL/);
  }
});
