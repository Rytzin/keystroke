import { CHART_HEIGHT, DEFAULT_PLOT_WIDTH, PLOT } from './chart';
import { escapeXml } from './html';

// The server sends a chart's bars as data and the browser places them (see
// client/barChart.ts), because where they go depends on the window.

export interface Bar {
  word: string;
  count: number;
  // Extra data-* attributes for the readout, by name.
  details?: Record<string, string | number>;
}

export interface ChartScene {
  id: string;
  bars: Bar[];
  attributes?: Record<string, string | number>;
}

function dataAttributes(values: Record<string, string | number>): string {
  return Object.entries(values)
    .map(([name, value]) => ` data-${name}="${escapeXml(String(value))}"`)
    .join('');
}

export function renderChartScenes(scenes: ChartScene[], barClass: string, clipId: string): string {
  return scenes
    .map(({ id, bars, attributes = {} }, index) => {
      // A bar near the tail can be less than a pixel tall, so what reacts to
      // the pointer is a transparent rectangle as tall as the plot.
      const groups = bars.map(
        ({ word, count, details = {} }, rank) => `
        <g class="bar-group"${dataAttributes({ word, count, rank: rank + 1, ...details })}><rect class="${barClass}" rx="3" /><rect class="bar-hit" y="${PLOT.top}" height="${PLOT.height}" /></g>`,
      );
      const labels = bars.map(({ word }) => `<text class="word-label" text-anchor="end">${escapeXml(word)}</text>`);
      return `
      <g class="chart-scene"${dataAttributes({ scene: id, ...attributes })} style="display: ${index === 0 ? 'block' : 'none'}">
        <g class="gridlines"></g>
        <g class="bars" clip-path="url(#${clipId})">${groups.join('')}</g>
        <g class="labels">${labels.join('')}</g>
      </g>`;
    })
    .join('');
}

export interface ReadoutCell {
  field: string;
  label: string;
}

function renderReadout(kind: string, cells: ReadoutCell[]): string {
  const markup = cells.map(
    ({ field, label }) => `
      <div class="readout-cell">
        <span class="readout-label" data-readout-label="${field}">${label}</span>
        <span class="readout-value" data-readout-field="${field}">&mdash;</span>
      </div>`,
  );
  return `<div class="bar-readout" data-readout="${kind}" role="status">${markup.join('')}
    </div>`;
}

export function renderBarChart(kind: string, scenes: string, clipId: string, cells: ReadoutCell[]): string {
  const width = PLOT.left + DEFAULT_PLOT_WIDTH + PLOT.right;
  return `<svg class="chart-svg" tabindex="0" width="${width}" height="${CHART_HEIGHT}" viewBox="0 0 ${width} ${CHART_HEIGHT}">
      <defs><clipPath id="${clipId}"><rect x="${PLOT.left}" y="${PLOT.top}" width="${DEFAULT_PLOT_WIDTH}" height="${PLOT.height}" /></clipPath></defs>
      <g class="chart-scenes">${scenes}</g>
    </svg>
    ${renderReadout(kind, cells)}
    <div class="zoom-status"></div>`;
}
