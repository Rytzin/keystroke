import type { WordCount } from '../viewer/wordStats';
import type { StruggleWord } from '../viewer/struggleWords';
import type { WordGraph } from '../viewer/wordGraph';
import { computeChartLayout, tickToY } from './chart';
import { computeGraphLayout } from './graphLayout';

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

const WHEEL_TABS = ['Insights', 'Struggle', 'Sessions', 'Pace', 'Graph'];
const WHEEL_SIZE = 520;
const WHEEL_BOTTOM_OFFSET = -340;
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

const GRAPH_WIDTH = 900;
const GRAPH_HEIGHT = 560;
const GRAPH_MIN_FONT = 8;
const GRAPH_MAX_FONT = 14;
const GRAPH_FONT_RATIO = 0.45;

function computeLabelFontSize(radius: number): number {
  return Math.max(GRAPH_MIN_FONT, Math.min(GRAPH_MAX_FONT, radius * GRAPH_FONT_RATIO));
}

function renderGraphEdges(layout: ReturnType<typeof computeGraphLayout>): string {
  const maxWeight = layout.edges.reduce((max, e) => Math.max(max, e.weight), 1);
  const nodeByWord = new Map(layout.nodes.map((n) => [n.word, n]));
  return layout.edges
    .map((edge) => {
      const a = nodeByWord.get(edge.a);
      const b = nodeByWord.get(edge.b);
      if (!a || !b) return '';
      const strength = edge.weight / maxWeight;
      const strokeWidth = (1 + 3 * strength).toFixed(2);
      const opacity = (0.15 + 0.55 * strength).toFixed(2);
      return `<line class="graph-edge" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke-width="${strokeWidth}" opacity="${opacity}" />`;
    })
    .join('');
}

function renderGraphNodes(layout: ReturnType<typeof computeGraphLayout>): string {
  return layout.nodes
    .map((node) => {
      const radius = node.radius.toFixed(2);
      const fontSize = computeLabelFontSize(node.radius).toFixed(2);
      const word = escapeXml(node.word);
      const tooltip = escapeXml(`${node.word}: ${node.count}`);
      return `
      <g class="graph-node-group" data-radius="${radius}" data-word="${word}" data-font-size="${fontSize}">
        <circle class="graph-node" cx="${node.x}" cy="${node.y}" r="${radius}"><title>${tooltip}</title></circle>
        <text class="graph-label" x="${node.x}" y="${node.y}" text-anchor="middle" dominant-baseline="middle" style="display: none; font-size: ${fontSize}px">${word}</text>
      </g>`;
    })
    .join('');
}

function renderGraphSvg(sceneId: string, graph: WordGraph, visibleByDefault: boolean): string {
  const display = visibleByDefault ? 'block' : 'none';
  if (graph.nodes.length === 0) {
    return `<p class="coming-soon" data-graph-scene="${sceneId}" style="display: ${display}">Not enough word data yet &mdash; keep typing and words used together will show up here.</p>`;
  }
  const layout = computeGraphLayout(graph.nodes, graph.edges, { width: GRAPH_WIDTH, height: GRAPH_HEIGHT });
  return `
    <svg class="graph-svg" data-graph-scene="${sceneId}" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" style="display: ${display}">
      <g class="graph-viewport">
        ${renderGraphEdges(layout)}
        ${renderGraphNodes(layout)}
      </g>
    </svg>`;
}

function renderGraphScene(graph: WordGraph, graphNoStopWords: WordGraph): string {
  return `
    <p class="panel-caption">Words you use together &mdash; node size is frequency, scroll to zoom, drag to pan.</p>
    ${renderGraphSvg('graph', graph, true)}
    ${renderGraphSvg('graph-no-stopwords', graphNoStopWords, false)}
    <div class="graph-controls">
      <label class="hide-space-toggle">
        <input type="checkbox" class="hide-graph-stopwords-checkbox" />
        Hide stop words
      </label>
    </div>`;
}

export interface DashboardData {
  topWords: WordCount[];
  topWordsNoStopWords: WordCount[];
  topCharacters: WordCount[];
  topCharactersNoSpace: WordCount[];
  struggleWords: StruggleWord[];
  wordGraph: WordGraph;
  wordGraphNoStopWords: WordGraph;
}

export function renderDashboardPage(data: DashboardData): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Keystroke Dashboard</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Fira+Code:wght@500;600&family=Fira+Sans:wght@400;500;600&display=swap" rel="stylesheet" />
<style>
  :root {
    color-scheme: dark;
    --bg: #0b0f1a;
    --surface: #131a2c;
    --border: rgba(255, 255, 255, 0.1);
    --text: #e7ecf6;
    --text-muted: #8993ac;
    --primary: #6e93dd;
    --primary-strong: #3e63b0;
    --accent: #d98e2b;
    --radius: 6px;
    --font-mono: 'Fira Code', 'Cascadia Code', Consolas, monospace;
    --font-sans: 'Fira Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  }
  body {
    margin: 0;
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    background: var(--bg);
    font-family: var(--font-sans);
    color: var(--text);
    overflow-x: hidden;
  }
  .header-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    padding: 28px 36px 20px;
    border-bottom: 1px solid var(--border);
  }
  .title {
    font-family: var(--font-mono);
    font-size: 22px;
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--text);
  }
  .title::after {
    content: '';
    display: inline-block;
    width: 9px;
    height: 1.1em;
    margin-left: 4px;
    background: var(--primary);
    vertical-align: -0.15em;
  }
  @media (prefers-reduced-motion: no-preference) {
    .title::after {
      animation: caret-blink 1.1s step-end infinite;
    }
  }
  @keyframes caret-blink {
    50% { opacity: 0; }
  }
  .header-meta {
    font-size: 13px;
    color: var(--text-muted);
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
    color: var(--text-muted);
    font-size: 12px;
    letter-spacing: 0.3px;
  }
  .coming-soon {
    color: var(--text-muted);
    font-size: 14px;
    padding: 14px 20px;
    border: 1px dashed var(--border);
    border-radius: var(--radius);
  }
  svg {
    width: min(1150px, 92vw);
    height: auto;
  }
  .gridline {
    stroke: var(--border);
    stroke-width: 1;
  }
  .axis-label {
    fill: var(--text-muted);
    font-family: var(--font-sans);
    font-size: 11px;
  }
  .word-label {
    fill: var(--text);
    font-family: var(--font-sans);
    font-size: 12px;
  }
  .bar {
    fill: var(--primary);
    cursor: pointer;
    transition: fill-opacity 150ms ease;
  }
  .bar:hover {
    fill-opacity: 0.75;
  }
  .bar-struggle {
    fill: var(--accent);
    cursor: pointer;
    transition: fill-opacity 150ms ease;
  }
  .bar-struggle:hover {
    fill-opacity: 0.75;
  }
  .graph-node {
    fill: var(--primary-strong);
    stroke: var(--text);
    stroke-width: 1.5;
  }
  .graph-edge {
    stroke: var(--primary);
  }
  .graph-label {
    fill: var(--text);
    font-family: var(--font-sans);
    pointer-events: none;
  }
  .wheel {
    position: fixed;
    bottom: ${WHEEL_BOTTOM_OFFSET}px;
    left: 50%;
    width: ${WHEEL_SIZE}px;
    height: ${WHEEL_SIZE}px;
    border-radius: 50%;
    border: 1px solid var(--border);
    background: var(--surface);
    cursor: pointer;
    transform: translateX(-50%) rotate(var(--wheel-rotation, 0deg));
  }
  .wheel:hover {
    border-color: var(--primary);
  }
  .wheel:focus-visible {
    outline: 2px solid var(--primary);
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
    font-family: var(--font-sans);
    font-size: 18px;
    font-weight: 700;
    letter-spacing: 1px;
    text-transform: uppercase;
    color: var(--text);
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
  .wheel-hint {
    position: fixed;
    bottom: 16px;
    left: 50%;
    transform: translateX(-50%);
    font-size: 12px;
    color: var(--text-muted);
  }
  .chart-controls {
    position: fixed;
    right: 36px;
    bottom: 36px;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 12px;
  }
  .segmented {
    display: flex;
    gap: 16px;
  }
  .segment {
    border: none;
    border-bottom: 2px solid transparent;
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: 12px;
    padding: 6px 2px;
    cursor: pointer;
    transition: color 150ms ease, border-color 150ms ease;
  }
  .segment:hover {
    color: var(--text);
  }
  .segment.active {
    color: var(--text);
    border-bottom-color: var(--primary);
  }
  .segment:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }
  .hide-space-toggle {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--text-muted);
    font-size: 12px;
    cursor: pointer;
  }
  .hide-space-toggle input {
    accent-color: var(--primary);
  }
  .chart-controls[data-mode='words'] .hide-space-toggle {
    display: none;
  }
  .chart-controls[data-mode='characters'] .hide-stopwords-toggle {
    display: none;
  }
  .graph-controls {
    position: fixed;
    right: 36px;
    bottom: 36px;
  }
</style>
</head>
<body>
  <div class="header-row">
    <div class="title">Keystroke</div>
    <div class="header-meta">All time</div>
  </div>
  <div class="tab-panel" data-tab="Insights">
    <svg width="${SVG_WIDTH}" height="${SVG_HEIGHT}" viewBox="0 0 ${SVG_WIDTH} ${SVG_HEIGHT}">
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
  <div class="tab-panel" data-tab="Graph" style="display: none">
    ${renderGraphScene(data.wordGraph, data.wordGraphNoStopWords)}
  </div>
  <div class="wheel" role="button" tabindex="0" aria-label="Click the left or right side, or press an arrow key, to spin between dashboards">
    ${renderSpokes()}
  </div>
  <div class="wheel-hint">Click either side to switch views</div>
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

      function spin(direction) {
        if (spinning) return;
        spinning = true;
        rotation += direction * STEP;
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
      wheel.addEventListener('click', function (event) {
        var rect = wheel.getBoundingClientRect();
        var center = rect.left + rect.width / 2;
        spin(event.clientX >= center ? 1 : -1);
      });
      wheel.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowRight') {
          event.preventDefault();
          spin(1);
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault();
          spin(-1);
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

    (function () {
      // Hiding stop words swaps in a whole different node/edge set (and
      // therefore a differently-shaped layout), not just a filtered view
      // of the same one — so each scene gets its own <svg>, and each of
      // those gets its own independent zoom/pan state, rather than one
      // shared viewport trying to serve two unrelated layouts.
      var svgs = Array.prototype.slice.call(document.querySelectorAll('.graph-svg'));

      function setupGraphZoom(svg) {
        var viewport = svg.querySelector('.graph-viewport');
        var nodeGroups = Array.prototype.slice.call(svg.querySelectorAll('.graph-node-group'));
        var MIN_SCALE = 0.5;
        var MAX_SCALE = 4;
        var CHAR_WIDTH_RATIO = 0.6; // average glyph width as a fraction of font-size
        var scale = 1;
        var translateX = 0;
        var translateY = 0;
        var dragging = false;
        var dragStart = null;
        var dragOrigin = null;

        function applyTransform() {
          viewport.setAttribute('transform', 'translate(' + translateX + ',' + translateY + ') scale(' + scale + ')');
        }

        function svgPoint(clientX, clientY) {
          var pt = svg.createSVGPoint();
          pt.x = clientX;
          pt.y = clientY;
          var ctm = svg.getScreenCTM();
          return pt.matrixTransform(ctm.inverse());
        }

        function updateLabelVisibility() {
          nodeGroups.forEach(function (group) {
            var radius = parseFloat(group.getAttribute('data-radius'));
            var fontSize = parseFloat(group.getAttribute('data-font-size'));
            var word = group.getAttribute('data-word');
            var onScreenRadius = radius * scale;
            var estimatedTextWidth = word.length * fontSize * CHAR_WIDTH_RATIO;
            var label = group.querySelector('.graph-label');
            label.style.display = onScreenRadius * 2 >= estimatedTextWidth ? 'block' : 'none';
          });
        }

        svg.addEventListener(
          'wheel',
          function (event) {
            event.preventDefault();
            var point = svgPoint(event.clientX, event.clientY);
            var worldX = (point.x - translateX) / scale;
            var worldY = (point.y - translateY) / scale;
            var factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
            var newScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * factor));
            translateX = point.x - worldX * newScale;
            translateY = point.y - worldY * newScale;
            scale = newScale;
            applyTransform();
            updateLabelVisibility();
          },
          { passive: false },
        );

        svg.addEventListener('mousedown', function (event) {
          dragging = true;
          dragStart = { x: event.clientX, y: event.clientY };
          dragOrigin = { x: translateX, y: translateY };
        });

        window.addEventListener('mousemove', function (event) {
          if (!dragging) return;
          var start = svgPoint(dragStart.x, dragStart.y);
          var current = svgPoint(event.clientX, event.clientY);
          translateX = dragOrigin.x + (current.x - start.x);
          translateY = dragOrigin.y + (current.y - start.y);
          applyTransform();
        });

        window.addEventListener('mouseup', function () {
          dragging = false;
        });

        applyTransform();
        updateLabelVisibility();
      }

      svgs.forEach(setupGraphZoom);
    })();

    (function () {
      var checkbox = document.querySelector('.hide-graph-stopwords-checkbox');
      if (!checkbox) return;
      var scenes = Array.prototype.slice.call(document.querySelectorAll('[data-graph-scene]'));

      checkbox.addEventListener('change', function () {
        var active = checkbox.checked ? 'graph-no-stopwords' : 'graph';
        scenes.forEach(function (scene) {
          scene.style.display = scene.getAttribute('data-graph-scene') === active ? 'block' : 'none';
        });
      });
    })();
  </script>
</body>
</html>`;
}
