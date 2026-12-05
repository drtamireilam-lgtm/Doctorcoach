import test from 'node:test';
import assert from 'node:assert/strict';
import {isDisconnectedRead} from '../standalone/scripts/fixtures/pilot-browser-transport.mjs';
test('WebKit transport only classifies a confirmed client-cancelled read as harmless',()=>{
 const error=Object.assign(new Error('aborted'),{code:'ECONNRESET'});
 assert.equal(isDisconnectedRead({method:'GET',phase:'request',aborted:true,destroyed:true,error}),true);
 assert.equal(isDisconnectedRead({method:'HEAD',phase:'reply',aborted:false,destroyed:true,error}),true);
 for(const change of [{method:'POST'},{method:'PATCH'},{phase:'worker'},{aborted:false,destroyed:false},{error:new Error('unrelated server error')}])
  assert.equal(isDisconnectedRead({method:'GET',phase:'request',aborted:true,destroyed:true,error,...change}),false);
});
