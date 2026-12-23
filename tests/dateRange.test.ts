import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALL_TIME, formatLocalDay, isAllTime, isInRange, parseDateRange } from '../viewer/dateRange';

test('parseDateRange with no params is All time (both bounds open)', () => {
  const range = parseDateRange(new URLSearchParams());
  assert.deepEqual(range, ALL_TIME);
  assert.equal(isAllTime(range), true);
});

test('parseDateRange maps from to local start-of-day and to to local end-of-day', () => {
  const range = parseDateRange(new URLSearchParams('from=2026-08-30&to=2026-08-30'));
  assert.equal(range.fromMs, new Date(2026, 7, 30, 0, 0, 0, 0).getTime());
  assert.equal(range.toMs, new Date(2026, 7, 30, 23, 59, 59, 999).getTime());
});

test('parseDateRange ends a day at midnight even when daylight saving makes it 23 or 25 hours', () => {
  const originalTz = process.env.TZ;
  process.env.TZ = 'Australia/Sydney';
  try {
    // Clocks go back on 5 April 2026 and forward on 4 October 2026.
    for (const [day, hours] of [
      ['2026-04-05', 25],
      ['2026-10-04', 23],
    ] as const) {
      const { fromMs, toMs } = parseDateRange(new URLSearchParams(`from=${day}&to=${day}`));
      assert.equal((toMs! + 1 - fromMs!) / 3_600_000, hours);
    }
  } finally {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  }
});

test('parseDateRange leaves a bound open when its param is missing', () => {
  const onlyFrom = parseDateRange(new URLSearchParams('from=2026-08-30'));
  assert.equal(onlyFrom.fromMs, new Date(2026, 7, 30, 0, 0, 0, 0).getTime());
  assert.equal(onlyFrom.toMs, null);

  const onlyTo = parseDateRange(new URLSearchParams('to=2026-08-30'));
  assert.equal(onlyTo.fromMs, null);
  assert.equal(onlyTo.toMs, new Date(2026, 7, 30, 23, 59, 59, 999).getTime());
});

test('parseDateRange rejects garbage and out-of-calendar dates, leaving the bound open', () => {
  const cases = ['not-a-date', '2026-13-01', '2026-02-30', '2026-8-30', '', '2026-08-30T00:00:00'];
  for (const bad of cases) {
    const range = parseDateRange(new URLSearchParams(`from=${bad}`));
    assert.equal(range.fromMs, null, `expected "${bad}" to be rejected`);
  }
});

test('parseDateRange keeps an inverted range as given rather than swapping it', () => {
  const range = parseDateRange(new URLSearchParams('from=2026-09-01&to=2026-08-01'));
  assert.ok(range.fromMs !== null && range.toMs !== null);
  assert.ok(range.fromMs! > range.toMs!);
});

test('isInRange is inclusive of both the start and end of day', () => {
  const range = parseDateRange(new URLSearchParams('from=2026-08-30&to=2026-08-30'));
  assert.equal(isInRange(new Date(2026, 7, 30, 0, 0, 0, 0).getTime(), range), true);
  assert.equal(isInRange(new Date(2026, 7, 30, 23, 59, 59, 999).getTime(), range), true);
  assert.equal(isInRange(new Date(2026, 7, 29, 23, 59, 59, 999).getTime(), range), false);
  assert.equal(isInRange(new Date(2026, 7, 31, 0, 0, 0, 0).getTime(), range), false);
});

test('isInRange treats an open bound as unbounded on that side', () => {
  const onlyFrom = parseDateRange(new URLSearchParams('from=2026-08-30'));
  assert.equal(isInRange(new Date(2100, 0, 1).getTime(), onlyFrom), true);
  assert.equal(isInRange(new Date(2000, 0, 1).getTime(), onlyFrom), false);
});

test('isInRange is true for everything under All time', () => {
  assert.equal(isInRange(0, ALL_TIME), true);
  assert.equal(isInRange(Date.now(), ALL_TIME), true);
});

test('formatLocalDay is the inverse of the from bound parseDateRange produces', () => {
  const range = parseDateRange(new URLSearchParams('from=2026-08-30'));
  assert.equal(formatLocalDay(range.fromMs!), '2026-08-30');
});

test('formatLocalDay pads single-digit months and days', () => {
  assert.equal(formatLocalDay(new Date(2026, 0, 5, 0, 0, 0, 0).getTime()), '2026-01-05');
});
