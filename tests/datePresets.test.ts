import { test } from 'node:test';
import assert from 'node:assert/strict';
import { presetRange } from '../web/datePresets';

const MARCH_2 = new Date(2026, 2, 2, 15, 30);

test('presetRange counts today as one of the days', () => {
  assert.deepEqual(presetRange('today', MARCH_2), { from: '2026-03-02', to: '2026-03-02' });
  assert.deepEqual(presetRange('7d', MARCH_2), { from: '2026-02-24', to: '2026-03-02' });
  assert.deepEqual(presetRange('30d', MARCH_2), { from: '2026-02-01', to: '2026-03-02' });
});

test('presetRange starts the month on its first day, and leaves all time open', () => {
  assert.deepEqual(presetRange('month', MARCH_2), { from: '2026-03-01', to: '2026-03-02' });
  assert.deepEqual(presetRange('all', MARCH_2), { from: '', to: '' });
});
