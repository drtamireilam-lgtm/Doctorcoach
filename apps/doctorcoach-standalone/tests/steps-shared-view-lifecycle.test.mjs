import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const dashboard=readFileSync(new URL('../components/activity-dashboard.tsx',import.meta.url),'utf8');
const weekly=readFileSync(new URL('../components/weekly-progress.tsx',import.meta.url),'utf8');

test('shared dashboard discards cached private data before revalidation or goal mutation, not on owner sync',()=>{
 const read=dashboard.slice(dashboard.indexOf('const reload=useCallback'),dashboard.indexOf('const synchronize=useCallback'));
 assert.match(read,/if\(clientId\)clearScope\(\);\s*try\{const next=await activityRequest\(undefined,clientId/);
 assert.match(read,/if\(clientId\)clearScope\(\);\s*try\{const next=await activityRequest\(\{\.\.\.body/);
 const own=dashboard.slice(dashboard.indexOf('const synchronize=useCallback'),dashboard.indexOf('const scope=feed?'));
 assert.doesNotMatch(own,/if\(clientId\)clearScope\(\)/);
});

test('shared view suspends on hidden and offline and rejects delayed replies',()=>{
 assert.match(dashboard,/const suspendSharedView=useCallback\(\(\)=>\{[\s\S]*?if\(!clientId\)return;[\s\S]*?abort\.current\?\.abort\(\);[\s\S]*?clearScope\(\)/);
 assert.match(dashboard,/if\(clientId&&\(document\.visibilityState!=='visible'\|\|navigator\.onLine===false\)\)\{suspendSharedView\(\);return false;\}/);
 // The shared view still retires exactly as before; the common lifecycle
 // handler now also retires an in-flight owner foreground native read.
 assert.match(dashboard,/const suspend=\(\)=>\{suspendSharedView\(\);foregroundOperation\.current\?\.fence\.suspend\(\);\}/);
 assert.match(dashboard,/if\(!visibleOnline\(\)\)\{suspend\(\);return;\}/);
 assert.match(dashboard,/document\.addEventListener\('visibilitychange',open\)/);
 assert.match(dashboard,/document\.removeEventListener\('visibilitychange',open\)/);
 assert.match(dashboard,/window\.addEventListener\('offline',suspend\)/);
 assert.match(dashboard,/window\.removeEventListener\('offline',suspend\)/);
 assert.match(dashboard,/Shared step access is not currently verified/);
 assert.match(dashboard,/display\(feed\?\.summary\.observedDays\?\?null\)/);
});

test('weekly shared activity and print are invalidated on hidden and offline, and remain paused until revalidation',()=>{
 assert.match(weekly,/const suspendSharedActivity=\(\)=>\{if\(!clientId\)return;setActivityPaused\(true\);setActivityEpoch\(e=>e\+1\);\}/);
 assert.match(weekly,/window\.addEventListener\('offline',suspendSharedActivity\)/);
 assert.match(weekly,/window\.removeEventListener\('offline',suspendSharedActivity\)/);
 assert.match(weekly,/setActivityPaused\(false\);reloadReport\(\)/);
 assert.match(weekly,/const reportReady=!activityPaused&&!!d/);
 assert.match(weekly,/const printReady=reportReady&&printableActivity!==null/);
});
