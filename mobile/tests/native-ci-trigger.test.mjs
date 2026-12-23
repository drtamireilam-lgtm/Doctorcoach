import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(new URL('../../.github/workflows/native-steps-build.yml', import.meta.url), 'utf8');

test('native gate runs once for a PR update and can still be manually dispatched', () => {
  const triggers = workflow.match(/^on:\n([\s\S]*?)^permissions:/m)?.[1];
  assert.ok(triggers, 'expected workflow event section');
  assert.match(triggers, /^  pull_request:/m);
  assert.match(triggers, /^  workflow_dispatch:/m);
  assert.doesNotMatch(triggers, /^  push:/m, 'duplicate push and PR native builds compete for runners');
  for (const path of [
    'mobile/**',
    'apps/doctorcoach-standalone/lib/activity.ts',
    'apps/doctorcoach-standalone/components/activity-dashboard.tsx',
    'apps/doctorcoach-standalone/standalone/crypto.ts',
    'apps/doctorcoach-standalone/standalone/steps-*.ts',
    '.github/workflows/native-steps-build.yml',
  ]) assert.ok(triggers.includes(`'${path}'`), `native gate must cover ${path}`);
});
