import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clampWindow, computeYAxisTicks, layoutBars, PLOT, tickToY, zoomWindow } from '../web/chart';

const BOTTOM = PLOT.top + PLOT.height;

test('computeYAxisTicks picks a nice round step and top tick above the max', () => {
  assert.deepEqual(computeYAxisTicks(780), [0, 200, 400, 600, 800]);
  assert.deepEqual(computeYAxisTicks(42), [0, 20, 40, 60]);
  assert.deepEqual(computeYAxisTicks(0), [0]);
});

test('computeYAxisTicks never repeats a label when counts are tiny', () => {
  assert.deepEqual(computeYAxisTicks(1), [0, 1]);
  assert.deepEqual(computeYAxisTicks(2), [0, 1, 2]);
});

test('tickToY runs from the bottom of the plot to its top', () => {
  assert.equal(tickToY(0, 800), BOTTOM);
  assert.equal(tickToY(800, 800), PLOT.top);
  assert.equal(tickToY(400, 800), PLOT.top + PLOT.height / 2);
  assert.equal(tickToY(5, 0), BOTTOM);
});

test('layoutBars spreads the bars over the plot and scales them to the top tick', () => {
  const { bars, ticks } = layoutBars([800, 400], { start: 0, count: 2 }, 700);
  assert.deepEqual(
    ticks.map((tick) => tick.value),
    [0, 200, 400, 600, 800],
  );
  // Rounded, because the widths are fractions of a slot.
  const rounded = bars.map((bar) => bar && { ...bar, x: Math.round(bar.x * 10) / 10, width: Math.round(bar.width) });
  assert.deepEqual(rounded, [
    { x: PLOT.left + 52.5, y: PLOT.top, width: 245, height: PLOT.height, isLabelled: true },
    { x: PLOT.left + 402.5, y: PLOT.top + PLOT.height / 2, width: 245, height: PLOT.height / 2, isLabelled: true },
  ]);
});

test('layoutBars draws nothing but a zero line without data', () => {
  assert.deepEqual(layoutBars([], { start: 0, count: 0 }, 700), { ticks: [{ value: 0, y: BOTTOM }], bars: [] });
});

test('layoutBars leaves out bars beyond the window and rescales to those inside', () => {
  const counts = [1000, 500, 40, 30, 20, 10];
  const { bars, ticks } = layoutBars(counts, { start: 3, count: 3 }, 600);
  assert.equal(bars[0], null);
  assert.equal(bars[1], null);
  // One bar past the edge is drawn, for a smooth pan, but not labelled.
  assert.equal(bars[2]?.isLabelled, false);
  assert.equal(bars[3]?.isLabelled, true);
  assert.equal(ticks.at(-1)?.value, 40);
});

test('layoutBars drops the labels once the bars are too narrow for them', () => {
  const counts = Array.from({ length: 30 }, () => 1);
  assert.ok(layoutBars(counts, { start: 0, count: 30 }, 1000).bars.every((bar) => bar?.isLabelled === false));
});

test('zoomWindow keeps the bar under the pointer in place', () => {
  const zoomed = zoomWindow({ start: 0, count: 50 }, 50, 0.5, 0.4);
  assert.deepEqual(zoomed, { start: 10, count: 25 });
  assert.equal(zoomed.start + 0.4 * zoomed.count, 0.4 * 50);
});

test('a window never leaves the data or shows fewer than three bars', () => {
  assert.deepEqual(clampWindow({ start: -5, count: 10 }, 50), { start: 0, count: 10 });
  assert.deepEqual(clampWindow({ start: 48, count: 10 }, 50), { start: 40, count: 10 });
  assert.deepEqual(clampWindow({ start: 0, count: 1 }, 50), { start: 0, count: 3 });
  assert.deepEqual(clampWindow({ start: 0, count: 9 }, 2), { start: 0, count: 2 });
});
