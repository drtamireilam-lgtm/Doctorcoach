import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const origin = 'https://doctorcoach.test';
const source = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');

function worker(fetchImpl = async () => new Response('online')) {
  const handlers = {};
  const stored = new Map();
  const deleted = [];
  const caches = {
    async open() { return { async put(key, value) { stored.set(key, value); }, async match(key) { return stored.get(key); } }; },
    async keys() { return ['unrelated-app', 'doctorcoach-static-v0', 'doctorcoach-static-v1', 'doctorcoach-static-v2', 'doctorcoach-static-v3']; },
    async delete(key) { deleted.push(key); return true; },
  };
  vm.runInNewContext(source, {
    self: { location: { origin }, clients: { async claim() {} }, async skipWaiting() {}, addEventListener(type, callback) { handlers[type] = callback; } },
    caches, fetch: fetchImpl, URL, Response, AbortSignal,
  });
  return { handlers, stored, deleted };
}
function request(app, path, { method = 'GET', mode = 'cors', headers = new Headers() } = {}) {
  let result;
  app.handlers.fetch({ request: { url: new URL(path, origin).href, method, mode, headers }, respondWith(value) { result = value; } });
  return result;
}

test('manifest has launch targets and PNG icons with real declared dimensions', async () => {
  const manifest = JSON.parse(await readFile(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/#launch');
  assert.equal(manifest.shortcuts[0].url, '/#plan');
  assert.equal(manifest.scope, '/');
  for (const icon of manifest.icons) {
    const bytes = await readFile(new URL('../public' + icon.src, import.meta.url));
    const [width, height] = icon.sizes.split('x').map(Number);
    assert.equal(bytes.readUInt32BE(16), width);
    assert.equal(bytes.readUInt32BE(20), height);
  }
});

test('service worker never intercepts APIs, auth, external requests or writes', () => {
  const app = worker();
  for (const path of ['/api/program', '/api/logs', '/signin-with-chatgpt', '/signout-with-chatgpt', '/callback', 'https://other.test/data']) {
    assert.equal(request(app, path, { mode: 'navigate' }), undefined, path);
  }
  assert.equal(request(app, '/api/logs', { method: 'POST' }), undefined);
  assert.equal(request(app, '/unknown-data.json'), undefined);
});

test('offline navigation returns a generic screen without caching the personal page', async () => {
  const app = worker(async () => { throw new Error('offline'); });
  app.stored.set('/offline.html', new Response('generic offline screen'));
  const result = await request(app, '/#plan', { mode: 'navigate' });
  assert.equal(await result.text(), 'generic offline screen');
  assert.deepEqual([...app.stored.keys()], ['/offline.html']);
});

test('online navigation always reaches the network and is not saved', async () => {
  let calls = 0;
  const app = worker(async () => { calls++; return new Response('private result'); });
  const result = await request(app, '/', { mode: 'navigate' });
  assert.equal(await result.text(), 'private result');
  assert.equal(calls, 1);
  assert.equal(app.stored.size, 0);
});

test('install skips redirects from the login gateway without blocking push activation', async () => {
  const app = worker(async () => ({ ok: true, redirected: true }));
  let result;
  app.handlers.install({ waitUntil(value) { result = value; } });
  await result;
  assert.equal(app.stored.size, 0);
});

test('one unavailable optional icon does not prevent service worker installation', async () => {
  const app = worker(async path => { if(path==='/icons/maskable-512.png') throw new Error('offline'); return new Response('asset'); });
  let result;app.handlers.install({waitUntil(value){result=value;}});
  await result;assert.equal(app.stored.has('/icons/maskable-512.png'),false);assert.ok(app.stored.has('/offline.html'));
});

test('activation only removes old DoctorCoach caches', async () => {
  const app = worker();
  let result;
  app.handlers.activate({ waitUntil(value) { result = value; } });
  await result;
  assert.deepEqual(app.deleted, ['doctorcoach-static-v0', 'doctorcoach-static-v1', 'doctorcoach-static-v2', 'doctorcoach-static-v3']);
});

test('public home WebP covers are cached only on demand without credentials',async()=>{
 const path='/doctorcoach-clear/training-cover.webp',requests=[];
 const app=worker(async(url,init)=>{requests.push({url,init});return new Response('fake public image',{headers:{'Content-Type':'image/webp','Cache-Control':'public'}});});
 assert.equal(app.stored.size,0);assert.equal(await (await request(app,path)).text(),'fake public image');
 assert.equal(requests.length,1);assert.equal(requests[0].init.credentials,'omit');assert.equal(requests[0].init.redirect,'error');
 assert.equal(app.stored.has(path),true);assert.equal(await (await request(app,path)).text(),'fake public image');assert.equal(requests.length,1);
 assert.equal(request(app,path+'?account=other'),undefined);assert.equal(request(app,path,{headers:new Headers({Range:'bytes=0-4'})}),undefined);
 assert.equal(request(app,'/doctorcoach-clear/private-photo.webp'),undefined);assert.equal(request(app,'/api/training/bootstrap'),undefined);
});
test('public artwork cache rejects HTML, partial and private responses',async()=>{
 for(const response of [
  new Response('login',{headers:{'Content-Type':'text/html'}}),
  new Response('private',{headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store'}}),
  new Response('partial',{status:206,headers:{'Content-Type':'image/webp'}})
 ]){const app=worker(async()=>response);await request(app,'/doctorcoach-clear/training-cover.webp');assert.equal(app.stored.size,0);}
});
