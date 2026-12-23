// Bar chart geometry, in SVG units. Pure, and shared by the server (which needs
// the drawing's size) and the browser (which lays out the bars, since only it
// knows the window's shape and what the user has zoomed to).

export const PLOT = { left: 70, top: 20, right: 30, height: 460 } as const;
const X_LABELS_HEIGHT = 100;
export const CHART_HEIGHT = PLOT.top + PLOT.height + X_LABELS_HEIGHT;
export const DEFAULT_PLOT_WIDTH = 1000;
export const LABEL_Y = PLOT.top + PLOT.height + 15;

const BAR_GAP_RATIO = 0.3;
const DESIRED_TICK_COUNT = 4;
// Narrower than this, neighbouring labels would overlap.
const MIN_LABELLED_SLOT_WIDTH = 46;
const MIN_VISIBLE_BARS = 3;

export function computeYAxisTicks(maxCount: number): number[] {
  if (maxCount <= 0) {
    return [0];
  }
  const roughStep = maxCount / DESIRED_TICK_COUNT;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const niceStep = [1, 2, 5, 10].find((nice) => roughStep / magnitude <= nice) ?? 10;
  // Counts are whole numbers, so a step below 1 would repeat the same labels.
  const step = Math.max(1, niceStep * magnitude);
  const stepCount = Math.ceil(maxCount / step);
  return Array.from({ length: stepCount + 1 }, (_, i) => Math.round(i * step));
}

export function tickToY(tick: number, topTick: number): number {
  const fraction = topTick > 0 ? tick / topTick : 0;
  return PLOT.top + PLOT.height * (1 - fraction);
}

// The stretch of bars on screen, in bars. `start` is fractional mid-drag.
export interface BarWindow {
  start: number;
  count: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function clampWindow({ start, count }: BarWindow, total: number): BarWindow {
  const clampedCount = clamp(count, Math.min(MIN_VISIBLE_BARS, total), total);
  return { start: clamp(start, 0, total - clampedCount), count: clampedCount };
}

// `anchor` is the point that stays put, from 0 at the left edge to 1 at the right.
export function zoomWindow(win: BarWindow, total: number, factor: number, anchor: number): BarWindow {
  const { count } = clampWindow({ start: 0, count: Math.round(win.count * factor) }, total);
  return clampWindow({ start: win.start + anchor * (win.count - count), count }, total);
}

export interface BarBox {
  x: number;
  y: number;
  width: number;
  height: number;
  // False for a bar whose middle has been panned past the edge.
  isLabelled: boolean;
}

export interface WindowLayout {
  ticks: Array<{ value: number; y: number }>;
  // One per count, null for a bar outside the window.
  bars: Array<BarBox | null>;
}

export function layoutBars(counts: readonly number[], win: BarWindow, plotWidth: number): WindowLayout {
  // One extra on each side, so a bar sliding in or out is cut by the plot's
  // edge instead of popping.
  const isDrawn = (index: number) => index >= win.start - 1 && index < win.start + win.count + 1;
  const maxCount = counts.reduce((max, count, index) => (isDrawn(index) ? Math.max(max, count) : max), 0);
  const ticks = computeYAxisTicks(maxCount);
  const topTick = ticks[ticks.length - 1] ?? 0;
  const slotWidth = win.count > 0 ? plotWidth / win.count : plotWidth;
  const width = slotWidth * (1 - BAR_GAP_RATIO);

  return {
    ticks: ticks.map((value) => ({ value, y: tickToY(value, topTick) })),
    bars: counts.map((count, index) => {
      if (!isDrawn(index)) {
        return null;
      }
      const y = tickToY(count, topTick);
      return {
        x: PLOT.left + (index - win.start) * slotWidth + (slotWidth - width) / 2,
        y,
        width,
        height: PLOT.top + PLOT.height - y,
        isLabelled:
          slotWidth >= MIN_LABELLED_SLOT_WIDTH && index >= win.start && index < win.start + win.count,
      };
    }),
  };
}
