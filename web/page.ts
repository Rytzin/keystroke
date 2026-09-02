import type { WordCount } from '../viewer/wordStats';
import type { StruggleWord } from '../viewer/struggleWords';
import type { WordGraph } from '../viewer/wordGraph';
import type { ProgramBreakdown } from '../viewer/aggregateViewer';
import { programFoldKey } from '../viewer/programName';
import { computeChartLayout, tickToY, DEFAULT_BAR_GAP_RATIO, DEFAULT_TICK_COUNT, type BarGeometry } from './chart';
import { computeGraphLayout } from './graphLayout';
import {
  wheelScript,
  chartControlsScript,
  BAR_READOUT_SCRIPT,
  GRAPH_ZOOM_SCRIPT,
  GRAPH_FILTERS_SCRIPT,
  STRUGGLE_FILTER_SCRIPT,
  chartZoomScript,
  PROGRAM_LIST_SCRIPT,
  type ChartGeometry,
} from './pageScript';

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
  // Wrapped in its own group so CHART_ZOOM_SCRIPT can rebuild the tick set
  // wholesale (via createElementNS) whenever the zoomed window's y-axis refits.
  const lines = yAxisTicks
    .map((tick) => {
      const y = MARGIN_TOP + tickToY(tick, topTick, CHART_HEIGHT);
      return `
        <line class="gridline" x1="${MARGIN_LEFT}" y1="${y}" x2="${MARGIN_LEFT + CHART_WIDTH}" y2="${y}" />
        <text class="axis-label" x="${MARGIN_LEFT - 10}" y="${y + 4}" text-anchor="end">${tick}</text>`;
    })
    .join('');
  return `<g class="gridlines">${lines}</g>`;
}

// A bar's label is shown once its slot is wide enough to plausibly fit
// rotated text — this replaces the old "only the Top-10 scene gets labels"
// rule with something CHART_ZOOM_SCRIPT can recompute as the zoomed window
// narrows or widens (its twin constant lives there).
const LABEL_MIN_SLOT_WIDTH = 46;

// Distance from the plot's bottom edge down to a rotated bar label's anchor.
const LABEL_Y_OFFSET = 15;

// The one description of the plot's geometry, shared by the server-side render
// below and the client-side re-layout in chartZoomScript. Previously both sides
// carried their own copy of these numbers as literals.
const CHART_GEOMETRY: ChartGeometry = {
  MARGIN_LEFT,
  MARGIN_TOP,
  CHART_WIDTH,
  CHART_HEIGHT,
  BAR_GAP_RATIO: DEFAULT_BAR_GAP_RATIO,
  LABEL_Y_OFFSET,
  LABEL_MIN_SLOT_WIDTH,
  TICK_COUNT: DEFAULT_TICK_COUNT,
};

function renderBarLabels(bars: BarGeometry[]): string {
  const slotWidth = bars.length > 0 ? CHART_WIDTH / bars.length : CHART_WIDTH;
  const display = slotWidth >= LABEL_MIN_SLOT_WIDTH ? 'block' : 'none';
  return bars
    .map((bar) => {
      const x = MARGIN_LEFT + bar.x;
      const labelX = x + bar.width / 2;
      const labelY = MARGIN_TOP + CHART_HEIGHT + LABEL_Y_OFFSET;
      return `
        <text class="word-label" x="${labelX}" y="${labelY}" text-anchor="end"
              transform="rotate(-45 ${labelX} ${labelY})" style="display: ${display}">${escapeXml(bar.word)}</text>`;
    })
    .join('');
}

function renderPlotClipDefs(clipId: string): string {
  return `<defs><clipPath id="${clipId}"><rect x="${MARGIN_LEFT}" y="${MARGIN_TOP}" width="${CHART_WIDTH}" height="${CHART_HEIGHT}" /></clipPath></defs>`;
}

function comingSoonPanel(label: string): string {
  return `<p class="coming-soon">${escapeXml(label)} &mdash; coming soon.</p>`;
}

function renderInsightsPanel(data: DashboardData): string {
  return `<svg class="chart-svg" tabindex="0" width="${SVG_WIDTH}" height="${SVG_HEIGHT}" viewBox="0 0 ${SVG_WIDTH} ${SVG_HEIGHT}">
      ${renderPlotClipDefs(INSIGHTS_CLIP_ID)}
      ${renderInsightsScenes(data)}
    </svg>
    ${renderBarReadout('insights')}
    <div class="zoom-status">Scroll to zoom &middot; drag to pan</div>
    <div class="chart-controls" data-mode="words" data-topn="${DEFAULT_TOP_N}">
      <div class="segmented" role="group" aria-label="Chart data">
        <button type="button" class="segment active" data-mode-button="words">Words</button>
        <button type="button" class="segment" data-mode-button="characters">Characters</button>
      </div>
      <div class="segmented" role="group" aria-label="Top N">
        ${TOP_N_OPTIONS.map(
          (n) =>
            `<button type="button" class="segment${n === DEFAULT_TOP_N ? ' active' : ''}" data-topn-button="${n}">Top ${n}</button>`,
        ).join('')}
      </div>
      <label class="toggle-label hide-space-toggle">
        <input type="checkbox" class="hide-space-checkbox" />
        Hide space
      </label>
      <label class="toggle-label hide-stopwords-toggle">
        <input type="checkbox" class="hide-stopwords-checkbox" />
        Hide stop words
      </label>
      <label class="toggle-label hide-singles-toggle">
        <input type="checkbox" class="hide-singles-checkbox" />
        Hide single-letter words
      </label>
    </div>`;
}

function renderStrugglePanel(data: DashboardData): string {
  // The filtered list is a subset of the unfiltered one, so this single guard
  // covers both scenes: if there's nothing to rank at all, neither has bars.
  if (data.struggleWords.length === 0) {
    return `<p class="coming-soon">Not enough repeated words yet &mdash; a word needs to be typed at least twice before it can be scored.</p>`;
  }
  return `<svg class="chart-svg" tabindex="0" width="${SVG_WIDTH}" height="${SVG_HEIGHT}" viewBox="0 0 ${SVG_WIDTH} ${SVG_HEIGHT}">
      ${renderPlotClipDefs(STRUGGLE_CLIP_ID)}
      ${renderStruggleScene('struggle', data.struggleWords, true)}
      ${renderStruggleScene('struggle-no-singles', data.struggleWordsNoSingleLetters, false)}
    </svg>
    ${renderBarReadout('struggle')}
    <div class="zoom-status">Scroll to zoom &middot; drag to pan</div>
    <div class="struggle-controls">
      <label class="toggle-label">
        <input type="checkbox" class="hide-struggle-singles-checkbox" />
        Hide single-letter words
      </label>
    </div>`;
}

function renderProgramsPanel(data: DashboardData): string {
  if (data.byProgram.length === 0) {
    return `<p class="coming-soon">Not enough program data yet &mdash; keep typing and the apps you use will show up here.</p>`;
  }
  return renderProgramList(data.byProgram, data.programIcons ?? new Map());
}

// One tab = one spoke on the wheel + one panel, derived from a single entry.
// These were previously two hand-maintained lists 800 lines apart, and a
// mismatch produced a spoke that rotated to a blank screen with no error.
interface TabDescriptor {
  name: string;
  render(data: DashboardData): string;
}

// Order is the wheel order, and the first entry is the tab shown on load.
const TABS: TabDescriptor[] = [
  { name: 'Insights', render: renderInsightsPanel },
  { name: 'Struggle', render: renderStrugglePanel },
  { name: 'Programs', render: renderProgramsPanel },
  { name: 'Sessions', render: () => comingSoonPanel('Sessions view') },
  { name: 'Pace', render: () => comingSoonPanel('Pace view') },
  { name: 'Graph', render: renderGraphScene },
];

const WHEEL_TABS = TABS.map((tab) => tab.name);
const WHEEL_SIZE = 400;
const WHEEL_BOTTOM_OFFSET = -270;
const SPOKE_RADIUS = 160;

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

function renderBars(layout: ReturnType<typeof computeChartLayout>, clipId: string): string {
  // The visible <rect class="bar"> can be a few px — or, at the tail of a
  // Top-50 scene, sub-pixel — tall. A full chart-height hit rect on top of
  // it (transparent, pointer-events: all) is what actually makes every bar
  // hoverable, not just the tall ones.
  //
  // Bars live in a clipped group (a zoomed window can cut a fractional bar
  // at the plot's left/right edge); labels sit below the plot in their own
  // unclipped group, hidden instead via the width rule or, once zoomed, by
  // CHART_ZOOM_SCRIPT when the bar's centre falls outside the window.
  const bars = layout.bars
    .map((bar, index) => {
      const x = MARGIN_LEFT + bar.x;
      const y = MARGIN_TOP + bar.y;
      return `
      <g class="bar-group" data-word="${escapeXml(bar.word)}" data-count="${bar.count}" data-rank="${index + 1}">
        <rect class="bar" x="${x}" y="${y}" width="${bar.width}" height="${bar.height}" rx="3" />
        <rect class="bar-hit" x="${x}" y="${MARGIN_TOP}" width="${bar.width}" height="${CHART_HEIGHT}" />
      </g>`;
    })
    .join('');
  return `<g class="bars" clip-path="url(#${clipId})">${bars}</g><g class="labels">${renderBarLabels(layout.bars)}</g>`;
}

const TOP_N_OPTIONS = [10, 25, 50] as const;
const DEFAULT_TOP_N = 10;
const INSIGHTS_CLIP_ID = 'insights-plot-clip';
const STRUGGLE_CLIP_ID = 'struggle-plot-clip';

export interface DatasetTotals {
  total: number;
  distinct: number;
}

type ChartUnit = 'words' | 'keys';

function renderChartScene(
  sceneId: string,
  entries: WordCount[],
  visibleByDefault: boolean,
  totals: DatasetTotals,
  unit: ChartUnit,
): string {
  const layout = computeChartLayout(entries, { chartWidth: CHART_WIDTH, chartHeight: CHART_HEIGHT });
  const topTick = layout.yAxisTicks[layout.yAxisTicks.length - 1];
  const topCount = entries[0]?.count ?? 0;
  return `
      <g class="chart-scene" data-scene="${sceneId}" data-total="${totals.total}" data-distinct="${totals.distinct}" data-top-count="${topCount}" data-unit="${unit}" style="display: ${visibleByDefault ? 'block' : 'none'}">
        ${renderGridlines(layout.yAxisTicks, topTick)}
        ${renderBars(layout, INSIGHTS_CLIP_ID)}
      </g>`;
}

function renderChartScenesForDataset(
  datasetId: string,
  entries: WordCount[],
  visibleByDefault: boolean,
  totals: DatasetTotals,
  unit: ChartUnit,
): string {
  return TOP_N_OPTIONS.map((n) =>
    renderChartScene(`${datasetId}-${n}`, entries.slice(0, n), visibleByDefault && n === DEFAULT_TOP_N, totals, unit),
  ).join('');
}

interface InsightsDatasetDescriptor {
  id: string;
  entries: WordCount[];
  totals: DatasetTotals;
  unit: ChartUnit;
  visibleByDefault: boolean;
}

function renderInsightsScenes(data: DashboardData): string {
  const datasets: InsightsDatasetDescriptor[] = [
    { id: 'words', entries: data.topWords, totals: data.totals.words, unit: 'words', visibleByDefault: true },
    {
      id: 'words-no-stopwords',
      entries: data.topWordsNoStopWords,
      totals: data.totals.wordsNoStopWords,
      unit: 'words',
      visibleByDefault: false,
    },
    {
      id: 'words-no-singles',
      entries: data.topWordsNoSingleLetters,
      totals: data.totals.wordsNoSingleLetters,
      unit: 'words',
      visibleByDefault: false,
    },
    {
      id: 'words-no-stopwords-no-singles',
      entries: data.topWordsNoStopWordsNoSingleLetters,
      totals: data.totals.wordsNoStopWordsNoSingleLetters,
      unit: 'words',
      visibleByDefault: false,
    },
    {
      id: 'characters',
      entries: data.topCharacters,
      totals: data.totals.characters,
      unit: 'keys',
      visibleByDefault: false,
    },
    {
      id: 'characters-no-space',
      entries: data.topCharactersNoSpace,
      totals: data.totals.charactersNoSpace,
      unit: 'keys',
      visibleByDefault: false,
    },
  ];
  return datasets
    .map((dataset) =>
      renderChartScenesForDataset(dataset.id, dataset.entries, dataset.visibleByDefault, dataset.totals, dataset.unit),
    )
    .join('');
}

function renderStruggleBars(layout: ReturnType<typeof computeChartLayout>, words: StruggleWord[]): string {
  const bars = layout.bars
    .map((bar, index) => {
      const source = words[index];
      const x = MARGIN_LEFT + bar.x;
      const y = MARGIN_TOP + bar.y;
      const medianMs = Math.round(source.medianDeltaMs);
      const backspaces = source.avgBackspaces.toFixed(1);
      return `
      <g class="bar-group" data-word="${escapeXml(source.word)}" data-count="${bar.count}" data-rank="${index + 1}"
         data-score="${source.score}" data-occurrences="${source.occurrences}" data-median-ms="${medianMs}" data-backspaces="${backspaces}">
        <rect class="bar-struggle" x="${x}" y="${y}" width="${bar.width}" height="${bar.height}" rx="3" />
        <rect class="bar-hit" x="${x}" y="${MARGIN_TOP}" width="${bar.width}" height="${CHART_HEIGHT}" />
      </g>`;
    })
    .join('');
  return `<g class="bars" clip-path="url(#${STRUGGLE_CLIP_ID})">${bars}</g><g class="labels">${renderBarLabels(layout.bars)}</g>`;
}

// The inline `display` is load-bearing, not just an initial state: the zoom
// script finds the scene to operate on with
// `.chart-scene[style*="display: block"]`, so a scene without one is invisible
// to it and the panel would silently zoom the wrong chart.
function renderStruggleScene(sceneId: string, words: StruggleWord[], visibleByDefault: boolean): string {
  const entries = words.map((w) => ({ word: w.word, count: w.score }));
  const layout = computeChartLayout(entries, { chartWidth: CHART_WIDTH, chartHeight: CHART_HEIGHT });
  const topTick = layout.yAxisTicks[layout.yAxisTicks.length - 1];
  return `
      <g class="chart-scene" data-scene="${sceneId}" style="display: ${visibleByDefault ? 'block' : 'none'}">
        ${renderGridlines(layout.yAxisTicks, topTick)}
        ${renderStruggleBars(layout, words)}
      </g>`;
}

// Deterministic hue from the program name, so a program without an icon keeps
// the same colour on every render rather than flickering between reloads.
function fallbackHue(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 360;
}

// The real Windows icon when we have one, otherwise a tinted initial. Both
// occupy the same box, so the name column stays aligned either way.
function renderProgramIcon(program: ProgramBreakdown, icon: string | undefined): string {
  if (icon) {
    return `<img class="program-icon" src="${escapeXml(icon)}" alt="" width="20" height="20" />`;
  }
  const initial = escapeXml(program.process.slice(0, 1)) || '?';
  return `<span class="program-icon program-icon-fallback" style="--tint: hsl(${fallbackHue(program.process)} 45% 42%)" aria-hidden="true">${initial}</span>`;
}

function renderProgramRow(program: ProgramBreakdown, rank: number, distinct: number, orderUsed: number, orderRecent: number, icon: string | undefined): string {
  const topWordsText = program.topWords.map((w) => w.word).join(', ');
  const name = escapeXml(program.process);
  return `
    <li class="program-row" tabindex="0" style="--order-used: ${orderUsed}; --order-recent: ${orderRecent}"
        data-name="${name}" data-count="${program.keyPresses}" data-rank="${rank}" data-distinct="${distinct}"
        data-words="${program.words}" data-top-words="${escapeXml(topWordsText)}">
      ${renderProgramIcon(program, icon)}
      <span class="program-name">${name}</span>
      <span class="program-stats">
        <span class="program-stat"><span class="stat-label">Key presses</span><span class="stat-value">${program.keyPresses.toLocaleString()}</span></span>
        <span class="program-stat"><span class="stat-label">Rank</span><span class="stat-value">#${rank} of ${distinct}</span></span>
        <span class="program-stat"><span class="stat-label">Words</span><span class="stat-value">${program.words.toLocaleString()}</span></span>
        <span class="program-stat program-stat-wide"><span class="stat-label">Top words</span><span class="stat-value">${escapeXml(topWordsText) || '&mdash;'}</span></span>
      </span>
    </li>`;
}

function renderProgramList(programs: ProgramBreakdown[], icons: Map<string, string>): string {
  const distinct = programs.length;
  const totalKeyPresses = programs.reduce((sum, p) => sum + p.keyPresses, 0);
  // programs is already sorted by keyPresses desc (mergeContributions);
  // recency order is computed here, once, so re-sorting on the client is
  // pure CSS (`order`) instead of re-rendering the list.
  const recentOrder = new Map(
    [...programs]
      .sort((a, b) => b.lastUsedMs - a.lastUsedMs)
      .map((p, index) => [p.process, index + 1]),
  );
  const rows = programs
    .map((program, index) =>
      renderProgramRow(
        program,
        index + 1,
        distinct,
        index + 1,
        recentOrder.get(program.process) ?? index + 1,
        // Icons are keyed on the fold key because byProgram carries display
        // labels (".exe" stripped, case folded) while the icon cache is keyed
        // on the raw process name it was captured under.
        icons.get(programFoldKey(program.process)),
      ),
    )
    .join('');
  return `
    <div class="programs-controls">
      <div class="segmented" role="group" aria-label="Sort programs">
        <button type="button" class="segment active" data-sort-button="used">Most used</button>
        <button type="button" class="segment" data-sort-button="recent">Recently used</button>
      </div>
    </div>
    <ul class="program-list" data-sort="used" data-total="${totalKeyPresses}" data-distinct="${distinct}">
      ${rows}
    </ul>`;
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

// One pre-laid-out scene per combination of the two filters. Each is its own
// force simulation because removing a word doesn't just hide a circle — it
// changes which words are adjacent, and so where every remaining node settles.
function renderGraphScene(data: DashboardData): string {
  return `
    ${renderGraphSvg('graph', data.wordGraph, true)}
    ${renderGraphSvg('graph-no-stopwords', data.wordGraphNoStopWords, false)}
    ${renderGraphSvg('graph-no-singles', data.wordGraphNoSingleLetters, false)}
    ${renderGraphSvg('graph-no-stopwords-no-singles', data.wordGraphNoStopWordsNoSingleLetters, false)}
    <div class="graph-controls">
      <label class="toggle-label">
        <input type="checkbox" class="hide-graph-stopwords-checkbox" />
        Hide stop words
      </label>
      <label class="toggle-label">
        <input type="checkbox" class="hide-graph-singles-checkbox" />
        Hide single-letter words
      </label>
    </div>`;
}

function renderBarReadout(kind: 'insights' | 'struggle'): string {
  if (kind === 'struggle') {
    return `
    <div class="bar-readout" data-readout="struggle" role="status">
      <div class="readout-cell">
        <span class="readout-label">Word</span>
        <span class="readout-value" data-readout-field="word">&mdash;</span>
      </div>
      <div class="readout-cell">
        <span class="readout-label">Rank</span>
        <span class="readout-value" data-readout-field="rank">&mdash;</span>
      </div>
      <div class="readout-cell">
        <span class="readout-label">Struggle index</span>
        <span class="readout-value" data-readout-field="score">&mdash;</span>
      </div>
      <div class="readout-cell">
        <span class="readout-label">Times typed</span>
        <span class="readout-value" data-readout-field="occurrences">&mdash;</span>
      </div>
      <div class="readout-cell">
        <span class="readout-label">Median gap</span>
        <span class="readout-value" data-readout-field="medianGap">&mdash;</span>
      </div>
      <div class="readout-cell">
        <span class="readout-label">Backspaces / attempt</span>
        <span class="readout-value" data-readout-field="backspaces">&mdash;</span>
      </div>
    </div>`;
  }
  return `
    <div class="bar-readout" data-readout="insights" role="status">
      <div class="readout-cell">
        <span class="readout-label">Word</span>
        <span class="readout-value" data-readout-field="word">&mdash;</span>
      </div>
      <div class="readout-cell">
        <span class="readout-label">Rank</span>
        <span class="readout-value" data-readout-field="rank">&mdash;</span>
      </div>
      <div class="readout-cell">
        <span class="readout-label" data-readout-label="count">Times typed</span>
        <span class="readout-value" data-readout-field="count">&mdash;</span>
      </div>
      <div class="readout-cell">
        <span class="readout-label" data-readout-label="share">Share</span>
        <span class="readout-value" data-readout-field="share">&mdash;</span>
      </div>
      <div class="readout-cell">
        <span class="readout-label">Vs. top word</span>
        <span class="readout-value" data-readout-field="vsTop">&mdash;</span>
      </div>
    </div>`;
}

export interface DashboardData {
  topWords: WordCount[];
  topWordsNoStopWords: WordCount[];
  topWordsNoSingleLetters: WordCount[];
  topWordsNoStopWordsNoSingleLetters: WordCount[];
  topCharacters: WordCount[];
  topCharactersNoSpace: WordCount[];
  struggleWords: StruggleWord[];
  struggleWordsNoSingleLetters: StruggleWord[];
  wordGraph: WordGraph;
  wordGraphNoStopWords: WordGraph;
  wordGraphNoSingleLetters: WordGraph;
  wordGraphNoStopWordsNoSingleLetters: WordGraph;
  byProgram: ProgramBreakdown[];
  // Program name (folded, see programFoldKey) -> PNG data URI. Absent entries
  // simply render the fallback tile — icons are decoration, never required.
  programIcons?: Map<string, string>;
  totals: {
    words: DatasetTotals;
    wordsNoStopWords: DatasetTotals;
    wordsNoSingleLetters: DatasetTotals;
    wordsNoStopWordsNoSingleLetters: DatasetTotals;
    characters: DatasetTotals;
    charactersNoSpace: DatasetTotals;
  };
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
    height: 100vh;
    display: flex;
    flex-direction: column;
    background: var(--bg);
    font-family: var(--font-sans);
    color: var(--text);
    overflow: hidden;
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
    min-height: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 100%;
    box-sizing: border-box;
    padding: 10px 20px 170px;
  }
  .tab-panel[data-tab='Graph'] {
    padding-bottom: 10px;
  }
  .tab-panel[data-tab='Programs'] {
    justify-content: flex-start;
  }
  .coming-soon {
    color: var(--text-muted);
    font-size: 14px;
    padding: 14px 20px;
    border: 1px dashed var(--border);
    border-radius: var(--radius);
  }
  svg {
    max-width: min(1150px, 92vw);
    max-height: 100%;
    width: auto;
    height: auto;
  }
  .graph-svg {
    width: 100%;
    height: 100%;
    max-width: none;
    max-height: none;
  }
  .chart-svg {
    cursor: grab;
  }
  .chart-svg.is-panning {
    cursor: grabbing;
  }
  .chart-svg:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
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
    pointer-events: none;
  }
  .bar {
    fill: var(--primary);
    cursor: pointer;
    transition: fill-opacity 150ms ease;
  }
  .bar-struggle {
    fill: var(--accent);
    cursor: pointer;
    transition: fill-opacity 150ms ease;
  }
  .bar-hit {
    fill: transparent;
    pointer-events: all;
    cursor: pointer;
  }
  .chart-scene.is-hovering .bar-group:not(.is-active) .bar,
  .chart-scene.is-hovering .bar-group:not(.is-active) .bar-struggle {
    fill-opacity: 0.28;
  }
  .chart-scene.is-hovering .bar-group:not(.is-active) .word-label {
    fill: var(--text-muted);
  }
  .bar-group.is-active .bar,
  .bar-group.is-active .bar-struggle {
    fill-opacity: 1;
    stroke: var(--text);
    stroke-width: 2;
  }
  .bar-readout {
    flex: 0 0 auto;
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: center;
    gap: 4px 32px;
    min-height: 44px;
    width: auto;
    max-width: min(1150px, 92vw);
    margin-top: 12px;
    box-sizing: border-box;
  }
  .readout-cell {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 90px;
  }
  .readout-label {
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
  }
  .readout-value {
    font-family: var(--font-mono);
    font-size: 14px;
    color: var(--text);
  }
  .programs-controls {
    flex: 0 0 auto;
    display: flex;
    justify-content: center;
    width: 100%;
    max-width: min(1150px, 92vw);
    box-sizing: border-box;
    margin-bottom: 8px;
  }
  .program-list {
    flex: 1 1 auto;
    min-height: 0;
    width: 100%;
    max-width: min(1150px, 92vw);
    overflow-y: auto;
    margin: 0;
    padding: 0;
    list-style: none;
    box-sizing: border-box;
  }
  .program-list[data-sort='used'] .program-row {
    order: var(--order-used);
  }
  .program-list[data-sort='recent'] .program-row {
    order: var(--order-recent);
  }
  .program-row {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 4px 24px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--border);
    border-radius: var(--radius);
    cursor: default;
  }
  .program-icon {
    /* .program-row is align-items: baseline, which would leave an image
       hanging below the text — these keep it centred and never squashed. */
    flex: 0 0 auto;
    align-self: center;
    width: 20px;
    height: 20px;
    border-radius: 4px;
  }
  .program-icon-fallback {
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--tint);
    font-family: var(--font-mono);
    font-size: 11px;
    color: #fff;
    text-transform: uppercase;
  }
  .program-name {
    font-family: var(--font-mono);
    font-size: 14px;
    color: var(--text);
    min-width: 160px;
  }
  @media (prefers-reduced-motion: no-preference) {
    .program-name {
      transition: color 150ms ease;
    }
    .program-icon {
      transition: opacity 150ms ease;
    }
    .program-stats {
      transition: opacity 150ms ease;
    }
  }
  .program-list.is-hovering .program-row:not(.is-active) .program-name {
    color: var(--text-muted);
  }
  .program-list.is-hovering .program-row:not(.is-active) .program-icon {
    opacity: 0.45;
  }
  .program-row.is-active {
    background: var(--surface);
  }
  .program-row:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }
  .program-stats {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 24px;
    opacity: 0;
  }
  .program-row.is-active .program-stats {
    opacity: 1;
  }
  .program-stat {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 90px;
  }
  .program-stat-wide {
    max-width: 340px;
  }
  .program-stat-wide .stat-value {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .stat-label {
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
  }
  .stat-value {
    font-family: var(--font-mono);
    font-size: 14px;
    color: var(--text);
  }
  .tab-panel > svg {
    min-height: 0;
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
    transform: translate(-50%, var(--wheel-tuck, 0px)) rotate(var(--wheel-rotation, 0deg));
  }
  .wheel.wheel-tucked {
    --wheel-tuck: 150px;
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
  @media (prefers-reduced-motion: no-preference) {
    .wheel-hint {
      transition: opacity 700ms cubic-bezier(0.22, 1, 0.36, 1);
    }
  }
  .wheel-hint.wheel-tucked {
    opacity: 0;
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
  .toggle-label {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--text-muted);
    font-size: 12px;
    cursor: pointer;
    /* The controls column is right-aligned, which would leave every toggle's
       checkbox at a different x once there is more than one of them. Stretching
       each label to the column's width and packing its contents left puts the
       boxes on a common edge while the column as a whole stays right-aligned. */
    align-self: stretch;
    justify-content: flex-start;
  }
  .toggle-label input {
    accent-color: var(--primary);
  }
  /* Each mode only offers the filters that mean anything for it: "hide space"
     is a keycode filter, the two word filters are word filters. These override
     .toggle-label's display, so they must come after it. */
  .chart-controls[data-mode='words'] .hide-space-toggle {
    display: none;
  }
  .chart-controls[data-mode='characters'] .hide-stopwords-toggle,
  .chart-controls[data-mode='characters'] .hide-singles-toggle {
    display: none;
  }
  .graph-controls,
  .struggle-controls {
    position: fixed;
    right: 36px;
    bottom: 36px;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 12px;
  }
  .zoom-status {
    position: fixed;
    left: 36px;
    bottom: 36px;
    font-size: 12px;
    color: var(--text-muted);
  }
  .zoom-status .zoom-reset {
    border: none;
    background: transparent;
    color: var(--primary);
    font: inherit;
    font-size: 12px;
    padding: 0;
    cursor: pointer;
    text-decoration: underline;
  }
</style>
</head>
<body>
  <div class="header-row">
    <div class="title">Keystroke</div>
    <div class="header-meta">All time</div>
  </div>
  ${TABS.map(
    (tab, index) =>
      `<div class="tab-panel" data-tab="${escapeXml(tab.name)}"${index === 0 ? '' : ' style="display: none"'}>
    ${tab.render(data)}
  </div>`,
  ).join('\n  ')}
  <div class="wheel" role="button" tabindex="0" aria-label="Click the left or right side, or press an arrow key, to spin between dashboards">
    ${renderSpokes()}
  </div>
  <div class="wheel-hint">Click either side to switch views</div>
  <script>
    // Shared between the topN/mode controls and the bar-hover IIFE below:
    // switching scenes (Top N, Words/Characters, and the hide space / stop
    // words / single-letter words filters on either chart panel) must clear
    // any highlighted bar and readout from the scene it's hiding, since
    // display:none doesn't reliably fire mouseleave.
    var clearBarReadouts = function () {};
    // Set by CHART_ZOOM_SCRIPT once it wires up each chart panel; called by
    // chartControlsScript's render() so switching scenes also resets zoom.
    var resetChartZoom = function () {};

    ${wheelScript(WHEEL_TABS)}

    ${chartControlsScript(TOP_N_OPTIONS)}

    ${BAR_READOUT_SCRIPT}

    ${GRAPH_ZOOM_SCRIPT}

    ${GRAPH_FILTERS_SCRIPT}

    ${chartZoomScript(CHART_GEOMETRY)}

    ${STRUGGLE_FILTER_SCRIPT}

    ${PROGRAM_LIST_SCRIPT}
  </script>
</body>
</html>`;
}
