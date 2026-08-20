import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeYAxisTicks, computeChartLayout, tickToY } from '../web/chart';

test('computeYAxisTicks picks a nice round step and top tick above the max', () => {
  assert.deepEqual(computeYAxisTicks(780), [0, 200, 400, 600, 800]);
  assert.deepEqual(computeYAxisTicks(42), [0, 20, 40, 60]);
  assert.deepEqual(computeYAxisTicks(0), [0]);
});

test('tickToY maps a tick value to a plot-space y coordinate (0 at bottom)', () => {
  assert.equal(tickToY(0, 800, 300), 300);
  assert.equal(tickToY(800, 800, 300), 0);
  assert.equal(tickToY(400, 800, 300), 150);
  assert.equal(tickToY(5, 0, 300), 300);
});

test('computeChartLayout produces bar geometry and axis ticks for real word-count data', () => {
  const layout = computeChartLayout(
    [
      { word: 'the', count: 800 },
      { word: 'or', count: 400 },
    ],
    { chartWidth: 700, chartHeight: 300, barGapRatio: 0.3, desiredTickCount: 4 },
  );

  assert.deepEqual(layout.yAxisTicks, [0, 200, 400, 600, 800]);
  assert.equal(layout.chartWidth, 700);
  assert.equal(layout.chartHeight, 300);
  assert.equal(layout.bars.length, 2);

  assert.deepEqual(layout.bars[0], { word: 'the', count: 800, x: 52.5, y: 0, width: 245, height: 300 });
  assert.deepEqual(layout.bars[1], { word: 'or', count: 400, x: 402.5, y: 150, width: 245, height: 150 });
});

test('computeChartLayout returns no bars and a single zero tick for empty data', () => {
  const layout = computeChartLayout([], { chartWidth: 700, chartHeight: 300 });
  assert.deepEqual(layout.bars, []);
  assert.deepEqual(layout.yAxisTicks, [0]);
});
