import type { WordCount } from '../viewer/wordStats';
import type { StruggleWord } from '../viewer/struggleWords';
import { computeChartLayout, tickToY } from './chart';

const MARGIN_LEFT = 70;
const MARGIN_TOP = 20;
const MARGIN_RIGHT = 30;
const X_LABELS_HEIGHT = 90;
const MARGIN_BOTTOM = 10;
const CHART_WIDTH = 1000;
const CHART_HEIGHT = 460;

const SVG_WIDTH = MARGIN_LEFT + CHART_WIDTH + MARGIN_RIGHT;
const SVG_HEIGHT = MARGIN_TOP + CHART_HEIGHT + X_LABELS_HEIGHT + MARGIN_BOTTOM;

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

const WHEEL_TABS = ['Insights', 'Struggle', 'Sessions', 'Pace'];
const SPOKE_RADIUS = 210;

function renderSpokes(): string {
  const step = 360 / WHEEL_TABS.length;
  return WHEEL_TABS.map((tab, index) => {
    const angle = index * step;
    return `
      <div class="spoke" style="transform: rotate(${angle}deg) translate(0, -${SPOKE_RADIUS}px)">
        <div class="spoke-label" data-angle="${angle}">${escapeXml(tab)}</div>
      </div>`;
  }).join('');
}

function renderBars(layout: ReturnType<typeof computeChartLayout>, showLabels: boolean): string {
  return layout.bars
    .map((bar) => {
      const x = MARGIN_LEFT + bar.x;
      const y = MARGIN_TOP + bar.y;
      const labelX = x + bar.width / 2;
      const labelY = MARGIN_TOP + CHART_HEIGHT + 15;
      if (showLabels) {
        return `
        <rect class="bar" x="${x}" y="${y}" width="${bar.width}" height="${bar.height}" rx="3" />
        <text class="word-label" x="${labelX}" y="${labelY}" text-anchor="end"
              transform="rotate(-45 ${labelX} ${labelY})">${escapeXml(bar.word)}</text>`;
      }
      const tooltip = escapeXml(`${bar.word}: ${bar.count}`);
      return `
        <rect class="bar" x="${x}" y="${y}" width="${bar.width}" height="${bar.height}" rx="3">
          <title>${tooltip}</title>
        </rect>`;
    })
    .join('');
}

const TOP_N_OPTIONS = [10, 25, 50] as const;
const LABELED_TOP_N = 10;

function renderChartScene(sceneId: string, entries: WordCount[], visibleByDefault: boolean): string {
  const layout = computeChartLayout(entries, { chartWidth: CHART_WIDTH, chartHeight: CHART_HEIGHT });
  const topTick = layout.yAxisTicks[layout.yAxisTicks.length - 1];
  const showLabels = sceneId.endsWith(`-${LABELED_TOP_N}`);
  return `
      <g class="chart-scene" data-scene="${sceneId}" style="display: ${visibleByDefault ? 'block' : 'none'}">
        ${renderGridlines(layout.yAxisTicks, topTick)}
        ${renderBars(layout, showLabels)}
      </g>`;
}

function renderChartScenesForDataset(datasetId: string, entries: WordCount[], visibleByDefault: boolean): string {
  return TOP_N_OPTIONS.map((n) =>
    renderChartScene(`${datasetId}-${n}`, entries.slice(0, n), visibleByDefault && n === LABELED_TOP_N),
  ).join('');
}

function renderStruggleBars(layout: ReturnType<typeof computeChartLayout>, words: StruggleWord[]): string {
  return layout.bars
    .map((bar, index) => {
      const source = words[index];
      const x = MARGIN_LEFT + bar.x;
      const y = MARGIN_TOP + bar.y;
      const labelX = x + bar.width / 2;
      const labelY = MARGIN_TOP + CHART_HEIGHT + 15;
      const tooltip = escapeXml(
        `${source.word}: ${Math.round(source.medianDeltaMs)}ms median gap between letters, ` +
          `${source.avgBackspaces.toFixed(1)} backspaces per attempt`,
      );
      return `
        <rect class="bar-struggle" x="${x}" y="${y}" width="${bar.width}" height="${bar.height}" rx="3">
          <title>${tooltip}</title>
        </rect>
        <text class="word-label" x="${labelX}" y="${labelY}" text-anchor="end"
              transform="rotate(-45 ${labelX} ${labelY})">${escapeXml(bar.word)}</text>`;
    })
    .join('');
}

function renderStruggleScene(words: StruggleWord[]): string {
  const entries = words.map((w) => ({ word: w.word, count: w.score }));
  const layout = computeChartLayout(entries, { chartWidth: CHART_WIDTH, chartHeight: CHART_HEIGHT });
  const topTick = layout.yAxisTicks[layout.yAxisTicks.length - 1];
  return `
      <g class="chart-scene" data-scene="struggle">
        ${renderGridlines(layout.yAxisTicks, topTick)}
        ${renderStruggleBars(layout, words)}
      </g>`;
}

export interface DashboardData {
  topWords: WordCount[];
  topWordsNoStopWords: WordCount[];
  topCharacters: WordCount[];
  topCharactersNoSpace: WordCount[];
  struggleWords: StruggleWord[];
}

export function renderDashboardPage(data: DashboardData): string {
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
    background: linear-gradient(180deg, #0b1130 0%, #17224a 100%);
    font-family: 'Segoe UI', Tahoma, sans-serif;
    color: #b9c9ea;
    overflow-x: hidden;
  }
  .header-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    padding: 28px 36px 0;
  }
  .title {
    font-size: 28px;
    font-weight: 600;
    color: #a9c6f5;
    text-shadow: 0 0 12px rgba(140, 180, 255, 0.8);
  }
  .tab-panel {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 100%;
    box-sizing: border-box;
    padding: 10px 20px 220px;
  }
  .panel-caption {
    margin: 0 0 8px;
    color: #7f93c2;
    font-size: 12px;
    letter-spacing: 0.5px;
  }
  .coming-soon {
    color: #6f82ac;
    font-size: 15px;
  }
  svg {
    width: min(1150px, 92vw);
    height: auto;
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
  .bar-struggle {
    fill: url(#struggleBarGradient);
  }
  .icon-row {
    display: flex;
    gap: 10px;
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
  .wheel {
    position: fixed;
    bottom: -340px;
    left: 50%;
    width: 520px;
    height: 520px;
    border-radius: 50%;
    border: 2px solid rgba(160, 190, 255, 0.4);
    box-shadow: 0 -16px 60px rgba(120, 160, 255, 0.4);
    background: radial-gradient(circle at 50% 32%, rgba(50, 75, 150, 0.35), transparent 70%);
    cursor: pointer;
    transform: translateX(-50%) rotate(var(--wheel-rotation, 0deg));
  }
  .wheel:hover {
    border-color: rgba(190, 215, 255, 0.65);
    box-shadow: 0 -16px 65px rgba(140, 180, 255, 0.55);
  }
  .wheel:focus-visible {
    outline: 2px solid #a9c6f5;
    outline-offset: 4px;
  }
  .spoke {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 0;
    height: 0;
  }
  .spoke-label {
    position: absolute;
    transform: translate(-50%, -50%);
    font-size: 16px;
    font-weight: 600;
    letter-spacing: 2px;
    text-transform: uppercase;
    color: #dbe6ff;
    text-shadow: 0 0 10px rgba(180, 205, 255, 0.9);
    white-space: nowrap;
  }
  @media (prefers-reduced-motion: no-preference) {
    .wheel {
      transition: transform 700ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .spoke-label {
      transition: opacity 700ms ease;
    }
  }
  .wheel-star {
    position: fixed;
    bottom: 8px;
    left: 50%;
    transform: translateX(-50%);
    font-size: 26px;
    color: #dbe6ff;
    text-shadow: 0 0 10px rgba(180, 205, 255, 0.9);
  }
  .chart-controls {
    position: fixed;
    right: 36px;
    bottom: 36px;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 10px;
  }
  .segmented {
    display: flex;
    gap: 2px;
    padding: 4px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.06);
  }
  .segment {
    border: none;
    background: transparent;
    color: #8ea1cc;
    font: inherit;
    font-size: 12px;
    padding: 7px 14px;
    border-radius: 999px;
    cursor: pointer;
  }
  .segment.active {
    background: rgba(159, 192, 255, 0.25);
    color: #dbe6ff;
  }
  .segment:focus-visible {
    outline: 2px solid #a9c6f5;
    outline-offset: 2px;
  }
  .hide-space-toggle {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 7px 14px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.06);
    color: #b9c9ea;
    font-size: 12px;
    cursor: pointer;
  }
  .chart-controls[data-mode='words'] .hide-space-toggle {
    display: none;
  }
  .chart-controls[data-mode='characters'] .hide-stopwords-toggle {
    display: none;
  }
</style>
</head>
<body>
  <div class="header-row">
    <div class="title">Keystroke</div>
    <div class="icon-row">
      <div class="icon-chip">&#128197; All time</div>
      <div class="icon-chip">&#128200;</div>
    </div>
  </div>
  <div class="tab-panel" data-tab="Insights">
    <svg width="${SVG_WIDTH}" height="${SVG_HEIGHT}" viewBox="0 0 ${SVG_WIDTH} ${SVG_HEIGHT}">
      <defs>
        <linearGradient id="barGradient" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#9fc0ff" />
          <stop offset="100%" stop-color="#4f74c7" />
        </linearGradient>
      </defs>
      ${renderChartScenesForDataset('words', data.topWords, true)}
      ${renderChartScenesForDataset('words-no-stopwords', data.topWordsNoStopWords, false)}
      ${renderChartScenesForDataset('characters', data.topCharacters, false)}
      ${renderChartScenesForDataset('characters-no-space', data.topCharactersNoSpace, false)}
    </svg>
    <div class="chart-controls" data-mode="words" data-topn="${LABELED_TOP_N}">
      <div class="segmented" role="group" aria-label="Chart data">
        <button type="button" class="segment active" data-mode-button="words">Words</button>
        <button type="button" class="segment" data-mode-button="characters">Characters</button>
      </div>
      <div class="segmented" role="group" aria-label="Top N">
        ${TOP_N_OPTIONS.map(
          (n) =>
            `<button type="button" class="segment${n === LABELED_TOP_N ? ' active' : ''}" data-topn-button="${n}">Top ${n}</button>`,
        ).join('')}
      </div>
      <label class="hide-space-toggle">
        <input type="checkbox" class="hide-space-checkbox" />
        Hide space
      </label>
      <label class="hide-stopwords-toggle">
        <input type="checkbox" class="hide-stopwords-checkbox" />
        Hide stop words
      </label>
    </div>
  </div>
  <div class="tab-panel" data-tab="Struggle" style="display: none">
    ${
      data.struggleWords.length > 0
        ? `<p class="panel-caption">Struggle score &mdash; timing + backspaces, 0&ndash;100. Hover a bar for the raw numbers.</p>
    <svg width="${SVG_WIDTH}" height="${SVG_HEIGHT}" viewBox="0 0 ${SVG_WIDTH} ${SVG_HEIGHT}">
      <defs>
        <linearGradient id="struggleBarGradient" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#9fc0ff" />
          <stop offset="100%" stop-color="#4f74c7" />
        </linearGradient>
      </defs>
      ${renderStruggleScene(data.struggleWords)}
    </svg>`
        : `<p class="coming-soon">Not enough repeated words yet &mdash; a word needs to be typed at least twice before it can be scored.</p>`
    }
  </div>
  <div class="tab-panel" data-tab="Sessions" style="display: none">
    <p class="coming-soon">Sessions view &mdash; coming soon.</p>
  </div>
  <div class="tab-panel" data-tab="Pace" style="display: none">
    <p class="coming-soon">Pace view &mdash; coming soon.</p>
  </div>
  <div class="wheel" role="button" tabindex="0" aria-label="Spin to switch dashboards">
    ${renderSpokes()}
  </div>
  <div class="wheel-star">&#10022;</div>
  <script>
    (function () {
      var TAB_NAMES = ${JSON.stringify(WHEEL_TABS)};
      var SLOT_COUNT = TAB_NAMES.length;
      var STEP = 360 / SLOT_COUNT;
      var wheel = document.querySelector('.wheel');
      var labels = Array.prototype.slice.call(document.querySelectorAll('.spoke-label'));
      var panels = Array.prototype.slice.call(document.querySelectorAll('.tab-panel'));
      var rotation = 0;
      var spinning = false;

      function normalize(deg) {
        var a = deg % 360;
        return a < 0 ? a + 360 : a;
      }

      function opacityForBaseAngle(baseAngle) {
        var effective = normalize(baseAngle + rotation);
        var delta = effective > 180 ? effective - 360 : effective;
        return Math.max(0, Math.cos((delta * Math.PI) / 180));
      }

      function updateOpacities() {
        labels.forEach(function (el) {
          var base = parseFloat(el.getAttribute('data-angle'));
          el.style.opacity = String(opacityForBaseAngle(base));
        });
      }

      function updatePanels() {
        var activeName = TAB_NAMES[normalize(-rotation) / STEP];
        panels.forEach(function (panel) {
          panel.style.display = panel.getAttribute('data-tab') === activeName ? 'flex' : 'none';
        });
      }

      function spin() {
        if (spinning) return;
        spinning = true;
        rotation += STEP;
        wheel.style.setProperty('--wheel-rotation', rotation + 'deg');
        updateOpacities();
        setTimeout(function () {
          updatePanels();
        }, 350);
        setTimeout(function () {
          spinning = false;
        }, 700);
      }

      updateOpacities();
      updatePanels();
      wheel.addEventListener('click', spin);
      wheel.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          spin();
        }
      });
    })();

    (function () {
      var controls = document.querySelector('.chart-controls');
      var modeButtons = Array.prototype.slice.call(document.querySelectorAll('[data-mode-button]'));
      var topNButtons = Array.prototype.slice.call(document.querySelectorAll('[data-topn-button]'));
      var hideSpaceCheckbox = document.querySelector('.hide-space-checkbox');
      var hideStopwordsCheckbox = document.querySelector('.hide-stopwords-checkbox');
      var datasets = ['words', 'words-no-stopwords', 'characters', 'characters-no-space'];
      var scenes = {};
      datasets.forEach(function (dataset) {
        ${JSON.stringify(TOP_N_OPTIONS)}.forEach(function (n) {
          var key = dataset + '-' + n;
          scenes[key] = document.querySelector('[data-scene="' + key + '"]');
        });
      });

      function activeDataset() {
        if (controls.getAttribute('data-mode') === 'words') {
          return hideStopwordsCheckbox.checked ? 'words-no-stopwords' : 'words';
        }
        return hideSpaceCheckbox.checked ? 'characters-no-space' : 'characters';
      }

      function activeSceneKey() {
        return activeDataset() + '-' + controls.getAttribute('data-topn');
      }

      function render() {
        var active = activeSceneKey();
        Object.keys(scenes).forEach(function (key) {
          scenes[key].style.display = key === active ? 'block' : 'none';
        });
      }

      modeButtons.forEach(function (button) {
        button.addEventListener('click', function () {
          controls.setAttribute('data-mode', button.getAttribute('data-mode-button'));
          modeButtons.forEach(function (b) {
            b.classList.toggle('active', b === button);
          });
          render();
        });
      });

      topNButtons.forEach(function (button) {
        button.addEventListener('click', function () {
          controls.setAttribute('data-topn', button.getAttribute('data-topn-button'));
          topNButtons.forEach(function (b) {
            b.classList.toggle('active', b === button);
          });
          render();
        });
      });

      hideSpaceCheckbox.addEventListener('change', render);
      hideStopwordsCheckbox.addEventListener('change', render);
    })();
  </script>
</body>
</html>`;
}
