import type { WordCount } from '../viewer/wordStats';

// The client-side chart zoom (web/pageScript.ts's chartZoomScript) restates
// computeYAxisTicks and the bar-geometry math below in plain JS, so it can
// recompute layout in-browser as the zoomed rank window changes without a
// round trip to the server. The *numbers* are no longer duplicated — page.ts
// passes them in via ChartGeometry — but this math still has a twin there, so
// keep the two in sync if it changes.

export interface BarGeometry {
  word: string;
  count: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ChartLayout {
  bars: BarGeometry[];
  yAxisTicks: number[];
  chartWidth: number;
  chartHeight: number;
}

export interface ChartOptions {
  chartWidth?: number;
  chartHeight?: number;
  barGapRatio?: number;
  desiredTickCount?: number;
}

const DEFAULT_CHART_WIDTH = 700;
const DEFAULT_CHART_HEIGHT = 300;
export const DEFAULT_BAR_GAP_RATIO = 0.3;
export const DEFAULT_TICK_COUNT = 4;

export function computeYAxisTicks(maxCount: number, desiredTickCount = DEFAULT_TICK_COUNT): number[] {
  if (maxCount <= 0) {
    return [0];
  }
  const roughStep = maxCount / desiredTickCount;
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const normalized = roughStep / magnitude;
  let niceNormalized: number;
  if (normalized <= 1) {
    niceNormalized = 1;
  } else if (normalized <= 2) {
    niceNormalized = 2;
  } else if (normalized <= 5) {
    niceNormalized = 5;
  } else {
    niceNormalized = 10;
  }
  const step = niceNormalized * magnitude;
  const topTick = Math.ceil(maxCount / step) * step;

  const ticks: number[] = [];
  for (let tick = 0; tick <= topTick; tick += step) {
    ticks.push(Math.round(tick));
  }
  return ticks;
}

export function tickToY(tick: number, topTick: number, chartHeight: number): number {
  if (topTick <= 0) {
    return chartHeight;
  }
  return chartHeight * (1 - tick / topTick);
}

export function computeChartLayout(topWords: WordCount[], options: ChartOptions = {}): ChartLayout {
  const chartWidth = options.chartWidth ?? DEFAULT_CHART_WIDTH;
  const chartHeight = options.chartHeight ?? DEFAULT_CHART_HEIGHT;
  const barGapRatio = options.barGapRatio ?? DEFAULT_BAR_GAP_RATIO;
  const desiredTickCount = options.desiredTickCount ?? DEFAULT_TICK_COUNT;

  const maxCount = topWords.reduce((max, entry) => Math.max(max, entry.count), 0);
  const yAxisTicks = computeYAxisTicks(maxCount, desiredTickCount);
  const topTick = yAxisTicks[yAxisTicks.length - 1];

  const slotWidth = topWords.length > 0 ? chartWidth / topWords.length : chartWidth;
  const barWidth = slotWidth * (1 - barGapRatio);

  const bars: BarGeometry[] = topWords.map((entry, index) => {
    const height = chartHeight - tickToY(entry.count, topTick, chartHeight);
    return {
      word: entry.word,
      count: entry.count,
      x: Math.round((index * slotWidth + (slotWidth - barWidth) / 2) * 1e10) / 1e10,
      y: Math.round((chartHeight - height) * 1e10) / 1e10,
      width: Math.round(barWidth * 1e10) / 1e10,
      height: Math.round(height * 1e10) / 1e10,
    };
  });

  return { bars, yAxisTicks, chartWidth, chartHeight };
}
