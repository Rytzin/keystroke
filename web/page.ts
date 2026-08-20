import type { WordCount } from '../viewer/wordStats';
import { computeChartLayout, tickToY } from './chart';

const MARGIN_LEFT = 60;
const MARGIN_TOP = 20;
const MARGIN_RIGHT = 20;
const X_LABELS_HEIGHT = 80;
const CAPTION_HEIGHT = 30;
const MARGIN_BOTTOM = 10;
const CHART_WIDTH = 650;
const CHART_HEIGHT = 260;

const SVG_WIDTH = MARGIN_LEFT + CHART_WIDTH + MARGIN_RIGHT;
const SVG_HEIGHT = MARGIN_TOP + CHART_HEIGHT + X_LABELS_HEIGHT + CAPTION_HEIGHT + MARGIN_BOTTOM;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderGridlines(yAxisTicks: number[], topTick: number): string {
  return yAxisTicks
    .map((tick) => {
      const y = MARGIN_TOP + tickToY(tick, topTick, CHART_HEIGHT);
      return `
        <line class="gridline" x1="${MARGIN_LEFT}" y1="${y}" x2="${MARGIN_LEFT + CHART_WIDTH}" y2="${y}" />
        <text class="axis-label" x="${MARGIN_LEFT - 10}" y="${y + 4}" text-anchor="end">${tick}</text>`;
    })
    .join('');
}

function renderBars(layout: ReturnType<typeof computeChartLayout>): string {
  return layout.bars
    .map((bar) => {
      const x = MARGIN_LEFT + bar.x;
      const y = MARGIN_TOP + bar.y;
      const labelX = x + bar.width / 2;
      const labelY = MARGIN_TOP + CHART_HEIGHT + 15;
      return `
        <rect class="bar" x="${x}" y="${y}" width="${bar.width}" height="${bar.height}" rx="3" />
        <text class="word-label" x="${labelX}" y="${labelY}" text-anchor="end"
              transform="rotate(-45 ${labelX} ${labelY})">${escapeXml(bar.word)}</text>`;
    })
    .join('');
}

export function renderDashboardPage(topWords: WordCount[]): string {
  const layout = computeChartLayout(topWords, { chartWidth: CHART_WIDTH, chartHeight: CHART_HEIGHT });
  const topTick = layout.yAxisTicks[layout.yAxisTicks.length - 1];
  const captionY = MARGIN_TOP + CHART_HEIGHT + X_LABELS_HEIGHT + 20;
  const captionX = MARGIN_LEFT + CHART_WIDTH / 2;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Keystroke Dashboard</title>
<style>
  :root {
    color-scheme: dark;
  }
  body {
    margin: 0;
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    align-items: center;
    background: linear-gradient(180deg, #0b1130 0%, #17224a 100%);
    font-family: 'Segoe UI', Tahoma, sans-serif;
    color: #b9c9ea;
    overflow-x: hidden;
  }
  .title {
    align-self: flex-start;
    margin: 28px 0 0 36px;
    font-size: 28px;
    font-weight: 600;
    color: #a9c6f5;
    text-shadow: 0 0 12px rgba(140, 180, 255, 0.8);
  }
  svg {
    margin-top: 20px;
    max-width: 90vw;
  }
  .gridline {
    stroke: rgba(255, 255, 255, 0.12);
    stroke-width: 1;
  }
  .axis-label {
    fill: #7f93c2;
    font-size: 11px;
  }
  .word-label {
    fill: #b9c9ea;
    font-size: 12px;
  }
  .bar {
    fill: url(#barGradient);
  }
  .caption {
    fill: #d7e2f7;
    font-size: 15px;
    font-weight: 600;
    letter-spacing: 1px;
    text-anchor: middle;
  }
  .icon-row {
    align-self: flex-start;
    display: flex;
    gap: 10px;
    margin: 0 0 40px 36px;
  }
  .icon-chip {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 14px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.06);
    color: #b9c9ea;
    font-size: 12px;
  }
  .glow-arc {
    width: 260px;
    height: 130px;
    margin-top: -20px;
    border-top-left-radius: 260px;
    border-top-right-radius: 260px;
    border-top: 2px solid rgba(160, 190, 255, 0.35);
    box-shadow: 0 -12px 40px rgba(120, 160, 255, 0.35);
  }
  .glow-star {
    margin-top: -8px;
    font-size: 20px;
    color: #dbe6ff;
    text-shadow: 0 0 10px rgba(180, 205, 255, 0.9);
  }
</style>
</head>
<body>
  <div class="title">Keystroke</div>
  <svg width="${SVG_WIDTH}" height="${SVG_HEIGHT}" viewBox="0 0 ${SVG_WIDTH} ${SVG_HEIGHT}">
    <defs>
      <linearGradient id="barGradient" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#9fc0ff" />
        <stop offset="100%" stop-color="#4f74c7" />
      </linearGradient>
    </defs>
    ${renderGridlines(layout.yAxisTicks, topTick)}
    ${renderBars(layout)}
    <text class="caption" x="${captionX}" y="${captionY}">Words</text>
  </svg>
  <div class="icon-row">
    <div class="icon-chip">&#128197; All time</div>
    <div class="icon-chip">&#128200;</div>
  </div>
  <div class="glow-arc"></div>
  <div class="glow-star">&#10022;</div>
</body>
</html>`;
}
