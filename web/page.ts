import type { WordCount } from '../viewer/wordStats';
import { MIN_OCCURRENCES, type StruggleWord } from '../viewer/struggleWords';
import type { HubGraph } from '../viewer/wordGraph';
import type { ProgramBreakdown } from '../viewer/aggregateViewer';
import type { SessionFile, ReadableSessionFile } from '../viewer/sessionTimeline';
import { programFoldKey } from '../viewer/programName';
import { formatLocalDay, isAllTime } from '../viewer/dateRange';
import { computeChartLayout, tickToY, DEFAULT_BAR_GAP_RATIO, DEFAULT_TICK_COUNT, type BarGeometry } from './chart';
import { computeHubLayout, type HubLayout, type HubLayoutCluster } from './graphLayout';
import { DEFAULT_THEME, THEMES, renderThemeStyles } from './themes';
import {
  themeRestoreScript,
  THEME_PICKER_SCRIPT,
  wheelScript,
  chartControlsScript,
  BAR_READOUT_SCRIPT,
  graphZoomScript,
  GRAPH_HOVER_SCRIPT,
  GRAPH_FILTERS_SCRIPT,
  STRUGGLE_FILTER_SCRIPT,
  chartZoomScript,
  PROGRAM_LIST_SCRIPT,
  SESSION_LIST_SCRIPT,
  RANGE_CONTROL_SCRIPT,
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
  MARGIN_RIGHT,
  SVG_HEIGHT,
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

function renderInsightsPanel(data: DashboardData): string {
  return `<div data-range-notice>${renderRangeEmptyNotice(data.range)}</div>
    ${renderRangeControl(data.range)}
    <svg class="chart-svg" tabindex="0" width="${SVG_WIDTH}" height="${SVG_HEIGHT}" viewBox="0 0 ${SVG_WIDTH} ${SVG_HEIGHT}">
      ${renderPlotClipDefs(INSIGHTS_CLIP_ID)}
      <g class="chart-scenes">${renderInsightsScenes(data)}</g>
    </svg>
    ${renderBarReadout('insights')}
    <div class="zoom-status">Scroll to zoom, drag to pan</div>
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
    return `<p class="coming-soon">Not enough repeated words yet. A word needs to be typed at least ${MIN_OCCURRENCES} times before it can be scored.</p>`;
  }
  return `<svg class="chart-svg" tabindex="0" width="${SVG_WIDTH}" height="${SVG_HEIGHT}" viewBox="0 0 ${SVG_WIDTH} ${SVG_HEIGHT}">
      ${renderPlotClipDefs(STRUGGLE_CLIP_ID)}
      ${renderStruggleScene('struggle', data.struggleWords, true)}
      ${renderStruggleScene('struggle-no-singles', data.struggleWordsNoSingleLetters, false)}
    </svg>
    ${renderBarReadout('struggle')}
    <div class="zoom-status">Scroll to zoom, drag to pan</div>
    <div class="struggle-controls">
      <label class="toggle-label">
        <input type="checkbox" class="hide-struggle-singles-checkbox" />
        Hide single-letter words
      </label>
    </div>`;
}

function renderProgramsPanel(data: DashboardData): string {
  if (data.byProgram.length === 0) {
    return `<p class="coming-soon">Not enough program data yet. The apps you type in will show up here.</p>`;
  }
  return renderProgramList(data.byProgram, data.programIcons ?? new Map());
}


// ---------------------------------------------------------------------------
// Sessions — a viewer for the .klog capture files themselves. Deliberately
// carries no derived analytics (no words, no struggle scores): every number
// and label below comes straight out of the file's own records, so this tab
// answers "what is actually being captured" rather than "what does it mean".
// ---------------------------------------------------------------------------

// Two spans further apart than this get an explicit idle marker between them.
// This is formatting of a raw deltaMs the file already contains, not a metric.
const IDLE_GAP_MS = 15 * 60 * 1000;
const STRIP_WIDTH = 360;
const STRIP_HEIGHT = 22;
// Every window log on the page, in total. A capture records roughly 400 window
// switches a day, so without a ceiling this panel grows without bound as the
// history does. Files are laid out newest first and spend the budget in that
// order, so it is always the oldest captures that lose their expanded log —
// their header row, activity strip and figures still render in full.
export const SPAN_BUDGET = 5000;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(ms: number): string {
  const totalMinutes = Math.round(ms / 60000);
  if (totalMinutes < 1) return `${Math.round(ms / 1000)}s`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function formatDay(ms: number): string {
  return new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' });
}

function dayKey(ms: number): string {
  return new Date(ms).toDateString();
}

// "22:51 -> 13:12" on a 22-hour file reads as though it ended before it
// started; the suffix says which day the end time is actually on.
function formatSpanRange(startMs: number, endMs: number): string {
  const range = `${formatClock(startMs)} &rarr; ${formatClock(endMs)}`;
  const days = Math.round(
    (new Date(endMs).setHours(0, 0, 0, 0) - new Date(startMs).setHours(0, 0, 0, 0)) / (24 * 60 * 60 * 1000),
  );
  return days > 0 ? `${range} +${days}d` : range;
}

// The file's own key events bucketed across its own span. Bars are sqrt-scaled
// so a 12-press bucket stays visible beside a 400-press one — the point is
// where the file was busy and where it was idle, not the exact ratio.
function renderActivityStrip(file: ReadableSessionFile): string {
  const max = file.activity.reduce((m, n) => Math.max(m, n), 0);
  if (max === 0) {
    return `<span class="activity-strip activity-strip-empty">no keystrokes captured</span>`;
  }
  const slot = STRIP_WIDTH / file.activity.length;
  const bars = file.activity
    .map((count, index) => {
      if (count === 0) return '';
      const height = Math.max(1.5, Math.sqrt(count / max) * STRIP_HEIGHT);
      const x = (index * slot).toFixed(2);
      return `<rect x="${x}" y="${(STRIP_HEIGHT - height).toFixed(2)}" width="${Math.max(1, slot - 0.4).toFixed(2)}" height="${height.toFixed(2)}" />`;
    })
    .join('');
  return `<svg class="activity-strip" width="${STRIP_WIDTH}" height="${STRIP_HEIGHT}" viewBox="0 0 ${STRIP_WIDTH} ${STRIP_HEIGHT}" preserveAspectRatio="none" role="img" aria-label="Keystrokes over the file's span"><g class="activity-bars">${bars}</g></svg>`;
}

// A program's PNG data URI is ~1.7KB and a capture holds thousands of window
// switches, so inlining an <img> per row the way the Programs tab does would
// repeat the same 37 icons across 1,903 rows — 3.1MB of duplicated base64.
// Each icon is instead emitted once as a background-image rule and referenced
// by an index class, which no process name can influence.
class SpanIconSheet {
  private readonly classNames = new Map<string, string>();
  private readonly rules: string[] = [];

  constructor(private readonly icons: Map<string, string>) {}

  render(process: string): string {
    const foldKey = programFoldKey(process);
    const icon = this.icons.get(foldKey);
    if (icon === undefined) {
      const initial = escapeXml(process.slice(0, 1)) || '?';
      return `<span class="program-icon program-icon-fallback" style="--tint: hsl(${fallbackHue(process)} 45% 42%)" aria-hidden="true">${initial}</span>`;
    }
    let className = this.classNames.get(foldKey);
    if (className === undefined) {
      className = `span-icon-${this.classNames.size}`;
      this.classNames.set(foldKey, className);
      this.rules.push(`.${className}{background-image:url("${icon}")}`);
    }
    return `<span class="program-icon span-icon ${className}" aria-hidden="true"></span>`;
  }

  // Emitted after the rows, once every icon actually used is known.
  styleTag(): string {
    return this.rules.length === 0 ? '' : `<style>${this.rules.join('')}</style>`;
  }
}

// The chronological log: one row per context record, with day dividers and
// idle markers interleaved so a file spanning 22 hours still reads in order.
function renderSpanRows(file: ReadableSessionFile, sheet: SpanIconSheet, budget: number): string {
  const rows: string[] = [];
  let previousDay = '';
  let previousEnd: number | null = null;
  // Spans run oldest-first within a file, so the tail is the most recent
  // activity — that is the half worth keeping when the budget bites, and the
  // marker below sits at the top where the dropped ones would have been.
  const omitted = Math.max(0, file.spans.length - budget);
  const shown = file.spans.slice(omitted);
  if (omitted > 0) {
    rows.push(`<li class="session-idle">${omitted.toLocaleString()} earlier windows not shown</li>`);
  }

  for (const span of shown) {
    const day = dayKey(span.startMs);
    if (day !== previousDay) {
      rows.push(`<li class="session-day">${escapeXml(formatDay(span.startMs))}</li>`);
      previousDay = day;
    } else if (previousEnd !== null && span.startMs - previousEnd > IDLE_GAP_MS) {
      rows.push(`<li class="session-idle">idle ${escapeXml(formatDuration(span.startMs - previousEnd))}</li>`);
    }
    // Every span is always rendered, empty or not; the toggle only hides them
    // with CSS, so nothing is ever lost from the log.
    rows.push(`
        <li class="session-span" data-keys="${span.keyPresses}">
          <span class="span-time">${escapeXml(formatClock(span.startMs))}</span>
          ${sheet.render(span.process)}
          <span class="span-process">${escapeXml(span.process)}</span>
          <span class="span-title">${escapeXml(span.title) || '&mdash;'}</span>
          <span class="span-keys">${span.keyPresses.toLocaleString()}</span>
        </li>`);
    previousEnd = span.endMs;
  }
  return rows.join('');
}

function renderSessionBody(file: ReadableSessionFile, sheet: SpanIconSheet, budget: number): string {
  if (file.spans.length === 0) {
    return `<p class="session-note">This file holds nothing but a header. The capture stopped before it recorded anything.</p>`;
  }
  if (budget <= 0) {
    return `<p class="session-note">${file.contextSwitches.toLocaleString()} window switches recorded. The log is omitted here to keep the page small. Newer captures still show theirs.</p>`;
  }
  return `
      <ul class="session-spans hide-empty">${renderSpanRows(file, sheet, budget)}</ul>
      <div class="session-footer">
        <label class="toggle-label">
          <input type="checkbox" class="hide-empty-spans-checkbox" checked />
          Hide windows with no keystrokes
        </label>
        <span class="session-footer-count">${file.contextSwitches.toLocaleString()} window switches, ${file.emptySpans.toLocaleString()} of them with no keystrokes. ${file.totalRecords.toLocaleString()} records in the file, format v${file.formatVersion}.</span>
      </div>`;
}

function renderSessionFigure(label: string, value: string): string {
  return `<span class="session-figure"><span class="stat-label">${label}</span><span class="stat-value">${value}</span></span>`;
}

function renderSessionRow(file: SessionFile, sheet: SpanIconSheet, budget: number): string {
  if (file.kind === 'unreadable') {
    return `
    <li class="session-file session-file-unreadable">
      <div class="session-head">
        <span class="session-when">
          <span class="session-date">Unreadable</span>
          <span class="session-name">${escapeXml(file.fileName)}</span>
        </span>
        <span class="activity-strip activity-strip-empty">${escapeXml(file.reason)}</span>
        <span class="session-figures">${renderSessionFigure('Size', formatBytes(file.fileBytes))}</span>
      </div>
    </li>`;
  }
  const span = file.endEpochMs - file.startEpochMs;
  return `
    <li class="session-file">
      <details class="session-details">
        <summary class="session-head">
          <span class="session-when">
            <span class="session-date">${escapeXml(formatDay(file.startEpochMs))}</span>
            <span class="session-range">${formatSpanRange(file.startEpochMs, file.endEpochMs)}</span>
            <span class="session-name">${escapeXml(file.fileName)}</span>
          </span>
          ${renderActivityStrip(file)}
          <span class="session-figures">
            ${renderSessionFigure('Span', formatDuration(span))}
            ${renderSessionFigure('Key presses', file.keyPresses.toLocaleString())}
            ${renderSessionFigure('Programs', String(file.distinctPrograms))}
            ${renderSessionFigure('Size', formatBytes(file.fileBytes))}
          </span>
        </summary>
        ${renderSessionBody(file, sheet, budget)}
      </details>
    </li>`;
}

function renderSessionsPanel(data: DashboardData): string {
  const files = data.sessions ?? [];
  if (files.length === 0) {
    return `<p class="coming-soon">No capture files yet. Run <span class="session-name">View Keystrokes.bat</span> and they will show up here.</p>`;
  }
  const sheet = new SpanIconSheet(data.programIcons ?? new Map());
  const readable = files.filter((file): file is ReadableSessionFile => file.kind === 'ok');
  const totalBytes = files.reduce((sum, file) => sum + file.fileBytes, 0);
  const totalKeys = readable.reduce((sum, file) => sum + file.keyPresses, 0);
  // Spent newest-first, so a long history costs the oldest files their log
  // rather than truncating every file a little.
  let budget = SPAN_BUDGET;
  const rows = files
    .map((file) => {
      const row = renderSessionRow(file, sheet, budget);
      if (file.kind === 'ok') {
        budget = Math.max(0, budget - file.spans.length);
      }
      return row;
    })
    .join('');
  return `
    <div class="sessions-summary">
      ${files.length.toLocaleString()} capture ${files.length === 1 ? 'file' : 'files'},
      ${formatBytes(totalBytes)} on disk,
      ${totalKeys.toLocaleString()} key presses
    </div>
    <ul class="session-list">${rows}</ul>
    ${sheet.styleTag()}`;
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
  { name: 'Sessions', render: renderSessionsPanel },
  { name: 'Graph', render: renderGraphScene },
];

const WHEEL_TABS = TABS.map((tab) => tab.name);
const WHEEL_SIZE = 400;
const WHEEL_BOTTOM_OFFSET = -270;
const SPOKE_RADIUS = 160;
// Below this the floating controls would sit on top of the wheel.
const NARROW_MAX_WIDTH = 720;
// Half the arc each label is centred on. 55deg of the 72deg slice leaves the
// longest tab name room to curve without running into its neighbour.
const SPOKE_ARC_SPAN = 55;

// A point on the label circle, measured like a CSS rotation: 0 at the top of
// the wheel, growing clockwise.
function spokeArcPoint(degrees: number): string {
  const radians = (degrees * Math.PI) / 180;
  const x = WHEEL_SIZE / 2 + SPOKE_RADIUS * Math.sin(radians);
  const y = WHEEL_SIZE / 2 - SPOKE_RADIUS * Math.cos(radians);
  return `${x.toFixed(2)} ${y.toFixed(2)}`;
}

// Labels ride a circular path so their letters curve with the rim instead of
// sitting on one straight, tilted baseline. <textPath> places each glyph and
// keeps the font's own kerning, which hand-rotating a span per character
// (with a guessed advance width) would not.
function renderSpokes(): string {
  const step = 360 / WHEEL_TABS.length;
  const arcs = WHEEL_TABS.map((_tab, index) => {
    const angle = index * step;
    const from = spokeArcPoint(angle - SPOKE_ARC_SPAN);
    const to = spokeArcPoint(angle + SPOKE_ARC_SPAN);
    return `<path id="spoke-arc-${index}" d="M ${from} A ${SPOKE_RADIUS} ${SPOKE_RADIUS} 0 0 1 ${to}" />`;
  }).join('');
  // data-angle stays on the label itself: wheelScript's cosine fade reads it
  // to dim the spokes that have rotated away from the top.
  const labels = WHEEL_TABS.map((tab, index) => {
    const angle = index * step;
    return `
      <text class="spoke-label" data-angle="${angle}" text-anchor="middle" dominant-baseline="middle"><title>${escapeXml(tab)}</title><textPath href="#spoke-arc-${index}" startOffset="50%">${escapeXml(tab)}</textPath></text>`;
  }).join('');
  // Not aria-hidden: the per-label <title> keeps the tab names in the
  // accessibility tree, the way the old label divs did.
  return `
    <svg class="wheel-labels" viewBox="0 0 ${WHEEL_SIZE} ${WHEEL_SIZE}">
      <defs>${arcs}</defs>${labels}
    </svg>`;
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

// The subset of DashboardData the Insights scenes actually read. DashboardData
// satisfies this structurally, so the full-page render path (renderInsightsPanel
// below) is untouched; the /insights route in server.ts builds one of these
// directly, without a full DashboardData, since it never touches the other tabs.
export interface InsightsScenesInput {
  topWords: WordCount[];
  topWordsNoStopWords: WordCount[];
  topWordsNoSingleLetters: WordCount[];
  topWordsNoStopWordsNoSingleLetters: WordCount[];
  topCharacters: WordCount[];
  topCharactersNoSpace: WordCount[];
  totals: {
    words: DatasetTotals;
    wordsNoStopWords: DatasetTotals;
    wordsNoSingleLetters: DatasetTotals;
    wordsNoStopWordsNoSingleLetters: DatasetTotals;
    characters: DatasetTotals;
    charactersNoSpace: DatasetTotals;
  };
}

export function renderInsightsScenes(data: InsightsScenesInput): string {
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

// The program's icon when we have one, otherwise a tinted initial. Both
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
    <li class="program-row" tabindex="0"
        data-order-used="${orderUsed}" data-order-recent="${orderRecent}"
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
  // recency order is computed here, once, and stamped onto each row as a
  // data attribute, so switching modes on the client is a reseat of
  // existing nodes — never a re-render or refetch.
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

// Hub labels sit inside the hub circle: sized from the radius, then shrunk so a
// long word ("priority") still fits across it.
const HUB_LABEL_MIN_FONT = 9;
const HUB_LABEL_MAX_FONT = 20;
const HUB_LABEL_RADIUS_RATIO = 0.45;
const HUB_LABEL_PADDING = 6;
const CHAR_WIDTH_RATIO = 0.6; // average glyph width as a fraction of font-size
const SATELLITE_LABEL_GAP = 4;

function hubLabelFontSize(radius: number, word: string): number {
  const bySize = radius * HUB_LABEL_RADIUS_RATIO + 4;
  const toFit = (radius * 2 - HUB_LABEL_PADDING) / (Math.max(word.length, 1) * CHAR_WIDTH_RATIO);
  return Math.max(HUB_LABEL_MIN_FONT, Math.min(HUB_LABEL_MAX_FONT, bySize, toFit));
}

// Thicker, brighter lines for stronger links, relative to the strongest of their kind.
function linkStyle(weight: number, maxWeight: number, base: { width: number; opacity: number }): string {
  const strength = maxWeight > 0 ? weight / maxWeight : 0;
  return `stroke-width="${(base.width + 1.6 * strength).toFixed(2)}" opacity="${(base.opacity + 0.4 * strength).toFixed(2)}"`;
}

function renderHubLinks(layout: HubLayout): string {
  const byWord = new Map(layout.clusters.map((c) => [c.word, c]));
  const maxWeight = layout.links.reduce((m, l) => Math.max(m, l.weight), 0);
  return layout.links
    .map((link) => {
      const a = byWord.get(link.a);
      const b = byWord.get(link.b);
      if (!a || !b) return '';
      return `<line class="graph-link" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" ${linkStyle(link.weight, maxWeight, { width: 1, opacity: 0.12 })} />`;
    })
    .join('');
}

// Spokes first, then dots, then the hub on top, so a hub is never hidden
// under its own satellites. Labelled satellites put their word on the far side
// of the dot from the hub; the rest are named by the hover overlay (see
// GRAPH_HOVER_SCRIPT), which reads data-word.
function renderCluster(cluster: HubLayoutCluster): string {
  const maxWeight = cluster.satellites.reduce((m, s) => Math.max(m, s.weight), 0);
  const spokes = cluster.satellites
    .map((s) => `<line class="graph-spoke" x1="${cluster.x}" y1="${cluster.y}" x2="${s.x}" y2="${s.y}" ${linkStyle(s.weight, maxWeight, { width: 0.8, opacity: 0.18 })} />`)
    .join('');
  const satellites = cluster.satellites
    .map((s) => {
      const word = escapeXml(s.word);
      let label = '';
      if (s.labelled) {
        const angle = Math.atan2(s.y - cluster.y, s.x - cluster.x);
        const lx = (s.x + Math.cos(angle) * (s.radius + SATELLITE_LABEL_GAP)).toFixed(2);
        const ly = (s.y + Math.sin(angle) * (s.radius + SATELLITE_LABEL_GAP)).toFixed(2);
        const anchor = Math.cos(angle) >= 0 ? 'start' : 'end';
        label = `<text class="graph-satellite-label" x="${lx}" y="${ly}" text-anchor="${anchor}" dominant-baseline="middle">${word}</text>`;
      }
      return `<g class="graph-satellite" data-word="${word}"><circle class="graph-dot" cx="${s.x}" cy="${s.y}" r="${s.radius.toFixed(2)}" />${label}</g>`;
    })
    .join('');
  const word = escapeXml(cluster.word);
  return `
      <g class="graph-cluster" data-hub="${word}">
        ${spokes}${satellites}
        <circle class="graph-hub" cx="${cluster.x}" cy="${cluster.y}" r="${cluster.radius.toFixed(2)}" />
        <text class="graph-hub-label" x="${cluster.x}" y="${cluster.y}" text-anchor="middle" dominant-baseline="central" style="font-size: ${hubLabelFontSize(cluster.radius, cluster.word).toFixed(2)}px">${word}</text>
      </g>`;
}

// computeHubLayout is deterministic (seeded per hub, no Math.random, no clock
// — see graphLayout.ts), so the same graph object always produces the same
// markup. Struggle/Programs/Graph are range-independent (see server.ts's
// DashboardBase), so across a range switch the four graph objects keep their
// identity and this memo turns the layout work into a WeakMap lookup. Keyed on
// the graph object itself: a new merge naturally produces a new key, so this
// can never serve stale markup for changed data.
const graphSvgCache = new WeakMap<HubGraph, Map<string, string>>();

function renderGraphSvg(sceneId: string, graph: HubGraph, visibleByDefault: boolean): string {
  const cacheKey = `${sceneId}|${visibleByDefault}`;
  let cached = graphSvgCache.get(graph);
  const hit = cached?.get(cacheKey);
  if (hit !== undefined) {
    return hit;
  }
  const display = visibleByDefault ? 'block' : 'none';
  let html: string;
  if (graph.hubs.length === 0) {
    html = `<p class="coming-soon" data-graph-scene="${sceneId}" style="display: ${display}">Not enough word data yet. Words you often type together will show up here.</p>`;
  } else {
    const layout = computeHubLayout(graph);
    html = `
    <svg class="graph-svg" data-graph-scene="${sceneId}" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" style="display: ${display}">
      <g class="graph-viewport">
        ${renderHubLinks(layout)}
        ${layout.clusters.map(renderCluster).join('')}
      </g>
    </svg>`;
  }
  if (!cached) {
    cached = new Map();
    graphSvgCache.set(graph, cached);
  }
  cached.set(cacheKey, html);
  return html;
}

// One pre-laid-out scene per combination of the two filters. Each is its own
// hub graph because removing a word doesn't just hide a dot — it changes which
// words are most frequent, which are adjacent, and so which hub each word joins.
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

// The selected date range, plus enough about the full corpus and the
// filtered result to render the control and its empty state. fromMs/toMs
// mirror DateRange (null = open); corpusFromMs/corpusToMs bound what the date
// inputs let you pick and are null only when there are no readable sessions
// at all.
export interface RangeInfo {
  fromMs: number | null;
  toMs: number | null;
  corpusFromMs: number | null;
  corpusToMs: number | null;
  sessionsInRange: number;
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
  wordGraph: HubGraph;
  wordGraphNoStopWords: HubGraph;
  wordGraphNoSingleLetters: HubGraph;
  wordGraphNoStopWordsNoSingleLetters: HubGraph;
  byProgram: ProgramBreakdown[];
  // The .klog files themselves, newest first, for the Sessions tab. Read
  // straight from disk rather than through the aggregate cache, so window
  // titles never have to be persisted a second time.
  sessions?: SessionFile[];
  // Program name (folded, see programFoldKey) -> PNG data URI. Absent entries
  // simply render the fallback tile — icons are decoration, never required.
  programIcons?: Map<string, string>;
  // Absent only in tests that don't care about it — the server always
  // supplies one, All time included.
  range?: RangeInfo;
  totals: {
    words: DatasetTotals;
    wordsNoStopWords: DatasetTotals;
    wordsNoSingleLetters: DatasetTotals;
    wordsNoStopWordsNoSingleLetters: DatasetTotals;
    characters: DatasetTotals;
    charactersNoSpace: DatasetTotals;
  };
}

// The presets shown as buttons. Each maps to a concrete from/to computed
// client-side from the viewer's local clock — never rendered here, since
// buildDashboardHtml must stay a pure function of its explicit inputs (no
// Date.now() may reach the server-rendered HTML, or repeat renders of an
// unchanged directory would stop being byte-identical). RANGE_CONTROL_SCRIPT
// carries the matching preset logic and is the only thing that computes them.
const RANGE_PRESETS: Array<{ id: string; label: string }> = [
  { id: 'all', label: 'All time' },
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'month', label: 'This month' },
];

// No preset carries `.active` here for the same reason none is computed here:
// only the client knows which preset (if any) the current from/to matches.
function renderRangeControl(range: RangeInfo | undefined): string {
  if (!range) {
    return '';
  }
  const fromValue = range.fromMs !== null ? formatLocalDay(range.fromMs) : '';
  const toValue = range.toMs !== null ? formatLocalDay(range.toMs) : '';
  const minValue = range.corpusFromMs !== null ? formatLocalDay(range.corpusFromMs) : '';
  const maxValue = range.corpusToMs !== null ? formatLocalDay(range.corpusToMs) : '';
  return `
    <div class="range-control" data-range-control data-from="${fromValue}" data-to="${toValue}">
      <div class="segmented" role="group" aria-label="Date range preset">
        ${RANGE_PRESETS.map(
          (preset) => `<button type="button" class="segment" data-preset="${preset.id}">${preset.label}</button>`,
        ).join('')}
      </div>
      <div class="range-inputs">
        <label class="range-input-label">From
          <input type="date" class="range-from-input" value="${fromValue}" min="${minValue}" max="${maxValue}" />
        </label>
        <label class="range-input-label">To
          <input type="date" class="range-to-input" value="${toValue}" min="${minValue}" max="${maxValue}" />
        </label>
      </div>
    </div>`;
}

// A range that matched nothing still renders Insights (its empty axes
// predate this feature), but a plain empty chart with no explanation would
// read as broken rather than as "try a wider range". The reset button clears
// from/to via RANGE_CONTROL_SCRIPT while preserving the rest of the view
// state (tab, mode, sort, toggles) — unlike a plain link to "/", which would
// drop all of it.
export function renderRangeEmptyNotice(range: RangeInfo | undefined): string {
  if (!range || range.sessionsInRange > 0 || isAllTime(range)) {
    return '';
  }
  return `
  <div class="range-empty-notice">
    <span>No sessions found in the selected range.</span>
    <button type="button" class="range-reset">View all time</button>
  </div>`;
}

// Always marks the default as chosen: the server can't see a choice saved in
// the browser, so THEME_PICKER_SCRIPT corrects the marks on load.
function renderThemePicker(): string {
  const dots = THEMES.map(
    (theme) =>
      `<button type="button" class="theme-dot" data-theme-button="${theme.id}" aria-pressed="${theme === DEFAULT_THEME}" aria-label="${theme.label}" title="${theme.label}" style="--swatch: ${theme.swatch}"></button>`,
  ).join('');
  return `<div class="theme-picker" role="group" aria-label="Colour theme">${dots}</div>`;
}

// The title's caret on the page background. Inlined as a data URI so the page
// stays one self-contained response and the server needs no extra route.
const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="${DEFAULT_THEME.tokens.surface}"/><rect x="11" y="6" width="10" height="20" fill="${DEFAULT_THEME.tokens.primary}"/></svg>`;
const FAVICON_HREF = `data:image/svg+xml,${encodeURIComponent(FAVICON_SVG)}`;

export function renderDashboardPage(data: DashboardData): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Keystroke Dashboard</title>
<link rel="icon" type="image/svg+xml" href="${FAVICON_HREF}" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Fira+Code:wght@500;600&family=Fira+Sans:wght@400;500;600&display=swap" rel="stylesheet" />
<script>${themeRestoreScript(THEMES.map((theme) => theme.id))}</script>
<style>
${renderThemeStyles()}
  :root {
    --radius: 6px;
    --font-mono: 'Fira Code', 'Cascadia Code', Consolas, monospace;
    --font-sans: 'Fira Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  }
  body {
    margin: 0;
    height: 100vh;
    /* Phone browsers count the area behind their toolbars in 100vh. */
    height: 100dvh;
    display: flex;
    flex-direction: column;
    background: var(--page-pattern) var(--bg);
    font-family: var(--font-sans);
    /* Equal-width digits, so figures line up down a column and don't jitter as
       the readout changes. Monospace is kept for the title and filenames. */
    font-variant-numeric: tabular-nums;
    color: var(--text);
    overflow: hidden;
  }
  .header-row {
    display: flex;
    align-items: baseline;
    padding: 28px 36px 20px;
    border-bottom: 1px solid var(--border);
  }
  /* Passes the body's column layout through to the panels, which size
     themselves with flex: 1. */
  main {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  /* The wheel already shows the tab's name, so its heading exists only for
     screen readers and document structure. */
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .title {
    margin: 0;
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
  .theme-picker {
    display: flex;
    align-self: center;
    margin-left: auto;
    /* Lines the last dot up with the controls below, past its padding. */
    margin-right: -6px;
  }
  /* The button is larger than the dot it draws, for an easier target. */
  .theme-dot {
    width: 28px;
    height: 28px;
    padding: 6px;
    border: none;
    border-radius: 50%;
    background: transparent;
    cursor: pointer;
  }
  .theme-dot::before {
    content: '';
    display: block;
    box-sizing: border-box;
    width: 16px;
    height: 16px;
    border: 1px solid var(--text-muted);
    border-radius: 50%;
    background: var(--swatch);
  }
  .theme-dot[aria-pressed='true']::before {
    outline: 2px solid var(--text);
    outline-offset: 2px;
  }
  .theme-dot:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 1px;
  }
  .range-control {
    flex: 0 0 auto;
    align-self: flex-end;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 8px 24px;
    margin-bottom: 8px;
  }
  .range-inputs {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .range-input-label {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--text-muted);
  }
  .range-input-label input[type='date'] {
    font: inherit;
    font-size: 12px;
    color: var(--text);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 4px 6px;
  }
  .range-input-label input[type='date']:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }
  .range-empty-notice {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 14px;
    margin-bottom: 12px;
    font-size: 12px;
    color: var(--text-muted);
    border: 1px dashed var(--border);
    border-radius: var(--radius);
  }
  .range-reset {
    border: none;
    background: transparent;
    color: var(--primary);
    font: inherit;
    font-size: inherit;
    padding: 0;
    cursor: pointer;
    text-decoration: underline;
  }
  /* Set on the Insights tab-panel by RANGE_CONTROL_SCRIPT's applyRange while
     a /insights fetch for a newly picked date range is in flight. */
  .tab-panel[aria-busy='true'] {
    opacity: 0.6;
    pointer-events: none;
    transition: opacity 0.15s ease;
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
    /* The sides match the header's, so content lines up with the title. */
    padding: 10px 36px 170px;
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
  .graph-svg {
    /* The zoom script handles drags and pinches itself. */
    touch-action: none;
    width: 100%;
    height: 100%;
    max-width: none;
    max-height: none;
  }
  /* Takes all the space left in the panel; the zoom script then redraws the
     plot to that shape. The cap stops text ballooning on very tall windows. */
  .chart-svg {
    flex: 1 1 0;
    width: 100%;
    max-height: 760px;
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
    transition: fill 150ms ease;
  }
  .bar-struggle {
    fill: var(--accent);
    cursor: pointer;
    transition: fill 150ms ease;
  }
  .bar-hit {
    fill: transparent;
    pointer-events: all;
    cursor: pointer;
  }
  .chart-scene.is-hovering .bar-group:not(.is-active) .bar {
    fill: var(--primary-dim);
  }
  .chart-scene.is-hovering .bar-group:not(.is-active) .bar-struggle {
    fill: var(--accent-dim);
  }
  .chart-scene.is-hovering .bar-group:not(.is-active) .word-label {
    fill: var(--text-muted);
  }
  .bar-group.is-active .bar,
  .bar-group.is-active .bar-struggle {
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
    font-size: 12px;
    color: var(--text-muted);
  }
  .readout-value {
    font-size: 14px;
    color: var(--text);
  }
  .programs-controls {
    flex: 0 0 auto;
    display: flex;
    justify-content: center;
    width: 100%;
    box-sizing: border-box;
    margin-bottom: 8px;
  }
  .program-list {
    flex: 1 1 auto;
    min-height: 0;
    width: 100%;
    overflow-y: auto;
    margin: 0;
    padding: 0;
    list-style: none;
    box-sizing: border-box;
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
    font-size: 11px;
    color: #fff;
    text-transform: uppercase;
  }
  .program-name {
    font-size: 14px;
    color: var(--text);
    /* Fixed, not a minimum: a long name wraps instead of pushing its row's
       stats out of line with the columns above and below. */
    flex: 0 0 200px;
    overflow-wrap: anywhere;
  }
  @media (prefers-reduced-motion: no-preference) {
    .program-name {
      transition: color 150ms ease;
    }
    .program-icon {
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
  /* The fixed basis makes every row drop its stats below the name at the same
     window width, instead of each row wrapping by its own content. */
  .program-stats {
    flex: 1 1 560px;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 24px;
  }
  .program-stat {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 90px;
  }
  .program-stat-wide {
    flex: 1 1 180px;
  }
  .program-stat-wide .stat-value {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .stat-label {
    font-size: 12px;
    color: var(--text-muted);
  }
  .stat-value {
    font-size: 14px;
    color: var(--text);
  }
  .tab-panel > svg {
    min-height: 0;
  }
  /* Hub graph: one colour scheme from the dashboard tokens; clusters are told
     apart by space alone (no per-cluster colours or outlines, by design). */
  .graph-hub {
    fill: var(--primary-strong);
    stroke: var(--text);
    stroke-width: 1.5;
  }
  .graph-hub-label {
    fill: #fff;
    font-family: var(--font-sans);
    font-weight: 600;
    pointer-events: none;
  }
  .graph-dot {
    fill: var(--primary);
    stroke: var(--bg);
    stroke-width: 1;
  }
  .graph-spoke,
  .graph-link {
    stroke: var(--primary);
  }
  .graph-satellite-label {
    fill: var(--text);
    opacity: 0.8;
    font-family: var(--font-sans);
    font-size: 11px;
    pointer-events: none;
  }
  /* Keyed on a hovered cluster rather than on the svg, which fills the whole
     tab: :hover on the svg faded every cluster over empty space too. */
  .graph-svg:has(.graph-cluster:hover) .graph-cluster:not(:hover) {
    opacity: 0.35;
  }
  /* Hovering a satellite: every other cluster (and the hub links) goes soft,
     and the hovered word appears in .graph-tip above everything. */
  .graph-cluster,
  .graph-link {
    transition: opacity 0.15s ease, filter 0.15s ease;
  }
  .graph-svg.satellite-hover .graph-cluster:not(.active),
  .graph-svg.satellite-hover .graph-link {
    filter: blur(1.2px);
  }
  .graph-tip {
    position: fixed;
    z-index: 50;
    pointer-events: none;
    transform: translate(-50%, calc(-100% - 12px));
    padding: 7px 11px;
    border: 1px solid var(--primary);
    border-radius: 8px;
    background: var(--surface);
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.45);
    color: var(--text);
    font-family: var(--font-sans);
    font-size: 15px;
    font-weight: 600;
    white-space: nowrap;
    opacity: 0;
    transition: opacity 0.12s ease;
  }
  .graph-tip.show {
    opacity: 1;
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
  .wheel-labels {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }
  .spoke-label {
    fill: var(--text);
    font-family: var(--font-sans);
    font-size: 18px;
    font-weight: 700;
    letter-spacing: 1px;
    text-transform: uppercase;
  }
  @media (prefers-reduced-motion: no-preference) {
    .wheel {
      transition: transform 700ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .spoke-label {
      transition: opacity 700ms ease;
    }
  }
  /* Outside the media query above (and thus always winning, regardless of
     prefers-reduced-motion) so setActiveTab's restore-on-load jump never
     animates: it toggles this class around the rotation/opacity change it
     makes, suppressing exactly the two transitions spin() otherwise relies
     on. */
  .wheel.wheel-instant,
  .wheel.wheel-instant .spoke-label {
    transition: none;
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
    margin-left: 8px;
    border: none;
    background: transparent;
    color: var(--primary);
    font: inherit;
    font-size: 12px;
    padding: 0;
    cursor: pointer;
    text-decoration: underline;
  }
  /* ---- Sessions: a viewer for the .klog files ---- */
  .tab-panel[data-tab='Sessions'] {
    justify-content: flex-start;
  }
  .sessions-summary {
    flex: 0 0 auto;
    width: 100%;
    box-sizing: border-box;
    padding: 0 14px 8px;
    font-size: 12px;
    color: var(--text-muted);
  }
  .session-list {
    flex: 1 1 auto;
    min-height: 0;
    width: 100%;
    overflow-y: auto;
    margin: 0;
    padding: 0;
    list-style: none;
    box-sizing: border-box;
  }
  .session-file {
    border-bottom: 1px solid var(--border);
  }
  .session-head {
    display: flex;
    align-items: center;
    gap: 20px;
    padding: 10px 14px;
    cursor: pointer;
    border-radius: var(--radius);
    list-style: none;
  }
  /* The default disclosure triangle is replaced by one that can be styled and
     kept vertically centred against a 22px-tall activity strip. */
  .session-head::-webkit-details-marker {
    display: none;
  }
  .session-head::before {
    content: '';
    flex: 0 0 auto;
    width: 0;
    height: 0;
    border-left: 5px solid var(--text-muted);
    border-top: 4px solid transparent;
    border-bottom: 4px solid transparent;
  }
  .session-details[open] > .session-head::before {
    transform: rotate(90deg);
  }
  .session-head:hover {
    background: var(--surface);
  }
  .session-head:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: -2px;
  }
  .session-file-unreadable .session-head {
    cursor: default;
  }
  .session-when {
    flex: 0 0 auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 200px;
  }
  .session-date {
    font-size: 13px;
    color: var(--text);
  }
  .session-range {
    font-size: 11px;
    color: var(--text-muted);
  }
  .activity-strip {
    flex: 1 1 360px;
    min-width: 0;
    height: 22px;
  }
  .activity-bars {
    fill: var(--primary);
  }
  .activity-strip-empty {
    font-size: 11px;
    font-style: italic;
    color: var(--text-muted);
  }
  .session-file-unreadable .activity-strip-empty {
    color: var(--accent-text);
  }
  .session-figures {
    flex: 0 1 auto;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 4px 24px;
  }
  .session-figure {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 76px;
  }
  .session-name {
    font-family: var(--font-mono);
    font-size: 10px;
    color: var(--text-muted);
    opacity: 0.75;
  }
  .session-note {
    margin: 0;
    padding: 8px 14px 12px 33px;
    font-size: 12px;
    color: var(--text-muted);
  }
  .session-spans {
    margin: 4px 14px 0 33px;
    padding: 0 0 0 12px;
    border-left: 1px solid var(--border);
    list-style: none;
    font-size: 12px;
  }
  /* Checked by default: 78% of the context records in a real capture are
     windows that were focused without a key being pressed. They are always
     rendered — the toggle only hides them, so nothing is lost. */
  .session-spans.hide-empty .session-span[data-keys='0'] {
    display: none;
  }
  .session-span {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 3px 0;
  }
  .session-span:hover {
    background: var(--surface);
  }
  .span-time {
    flex: 0 0 auto;
    width: 42px;
    color: var(--text-muted);
  }
  .session-span .program-icon {
    width: 16px;
    height: 16px;
    font-size: 9px;
  }
  /* The image itself comes from a generated per-program rule (SpanIconSheet),
     so the same data URI is sent once rather than once per row. */
  .span-icon {
    flex: 0 0 auto;
    background-size: contain;
    background-repeat: no-repeat;
    background-position: center;
  }
  .span-process {
    flex: 0 0 auto;
    width: 150px;
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .span-title {
    flex: 1 1 auto;
    min-width: 0;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .span-keys {
    flex: 0 0 auto;
    width: 64px;
    text-align: right;
    color: var(--accent-text);
  }
  .session-span[data-keys='0'] .span-keys {
    color: var(--text-muted);
    opacity: 0.5;
  }
  .session-day {
    margin-top: 6px;
    padding: 4px 0;
    font-size: 12px;
    color: var(--primary);
  }
  .session-idle {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 0;
    font-size: 11px;
    color: var(--text-muted);
  }
  .session-idle::after {
    content: '';
    flex: 1 1 auto;
    border-top: 1px dashed var(--border);
  }
  .session-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 20px;
    margin: 8px 14px 0 33px;
    padding: 8px 0 12px;
  }
  .session-footer-count {
    font-size: 11px;
    color: var(--text-muted);
  }
  /* ---- Narrow windows and phones ----
     The desktop layout floats its controls beside the wheel, and a phone has
     no "beside". Here they join the panel's column and the wheel shrinks. Kept
     last so it overrides the rules above without raising specificity. */
  @media (max-width: ${NARROW_MAX_WIDTH}px) {
    .header-row {
      padding: 16px 16px 12px;
    }
    .tab-panel,
    .tab-panel[data-tab='Graph'] {
      padding: 10px 16px 112px;
    }
    .wheel {
      bottom: -230px;
      width: 330px;
      height: 330px;
    }
    /* A touch screen has no pointer to bring near the edge, so a tucked wheel
       could not be brought back. */
    .wheel.wheel-tucked {
      --wheel-tuck: 0px;
    }
    .wheel-hint.wheel-tucked {
      opacity: 1;
    }
    .wheel-hint {
      bottom: 12px;
      width: max-content;
    }
    .range-control {
      align-self: stretch;
      justify-content: center;
    }
    .range-control .segmented {
      gap: 14px;
    }
    .segment {
      white-space: nowrap;
      padding: 8px 2px;
    }
    /* Wider than this tall, so ten bars keep room for their labels. */
    .chart-svg {
      max-height: 92vw;
    }
    /* The drawing is scaled to about half size here, so its text is set
       larger to come out near 11px. */
    .axis-label,
    .word-label {
      font-size: 21px;
    }
    /* Two columns of single lines, so the readout is as tall filled as empty.
       If it grew, the chart would shrink and slide the tapped bar out from
       under the finger, which clears the readout again. */
    .bar-readout {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 4px 12px;
      width: 100%;
    }
    .readout-cell {
      min-width: 0;
      white-space: nowrap;
    }
    /* Insights has the most controls and the least room; "Vs. top word" can be
       read off the bars. */
    .bar-readout[data-readout='insights'] .readout-cell:last-child {
      display: none;
    }
    .zoom-status {
      display: none;
    }
    .chart-controls,
    .graph-controls,
    .struggle-controls {
      position: static;
      flex: 0 0 auto;
      flex-flow: row wrap;
      align-items: center;
      justify-content: center;
      gap: 4px 20px;
      width: 100%;
      margin-top: 12px;
    }
    .toggle-label {
      align-self: center;
      padding: 6px 0;
    }
    .program-name {
      flex: 1 1 0;
    }
    .program-row {
      gap: 8px 12px;
      padding: 12px 0;
    }
    .program-stats {
      flex-basis: 100%;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px 12px;
    }
    .program-stat {
      min-width: 0;
    }
    .program-stat-wide {
      grid-column: 1 / -1;
    }
    .sessions-summary {
      padding: 0 0 8px;
    }
    .session-head {
      flex-wrap: wrap;
      gap: 8px 12px;
      padding: 12px 0;
    }
    .session-when {
      flex: 1 1 0;
      min-width: 0;
    }
    .session-name {
      overflow-wrap: anywhere;
    }
    .activity-strip {
      flex: 1 1 100%;
    }
    .session-figures {
      flex: 1 1 100%;
      display: grid;
      grid-template-columns: repeat(4, auto);
      justify-content: space-between;
    }
    .session-figure {
      min-width: 0;
    }
    .session-spans,
    .session-footer {
      margin-left: 0;
      margin-right: 0;
    }
    /* The title gives way first: the icon and name say which program it was. */
    .span-process {
      width: 84px;
    }
    .span-keys {
      width: 44px;
    }
  }
  /* A phone on its side: wide enough for the desktop layout, but the header,
     wheel and paddings would leave the chart a sliver. */
  @media (min-width: ${NARROW_MAX_WIDTH + 1}px) and (max-height: 500px) {
    .header-row {
      padding: 8px 24px;
    }
    .tab-panel {
      padding: 6px 24px 76px;
    }
    .wheel {
      bottom: -230px;
      width: 300px;
      height: 300px;
    }
    .wheel.wheel-tucked {
      --wheel-tuck: 0px;
    }
    .wheel-hint {
      bottom: 6px;
    }
    .axis-label,
    .word-label {
      font-size: 21px;
    }
    .bar-readout {
      margin-top: 4px;
      min-height: 36px;
      flex-wrap: nowrap;
      justify-content: flex-start;
      column-gap: 20px;
      white-space: nowrap;
    }
    .readout-cell {
      min-width: 0;
    }
    .zoom-status {
      display: none;
    }
    .chart-controls,
    .graph-controls,
    .struggle-controls {
      right: 24px;
      bottom: 6px;
      gap: 0;
    }
    .toggle-label {
      padding: 3px 0;
    }
    /* Leaves the controls' column clear, since they no longer fit below it. */
    .chart-svg,
    .bar-readout {
      width: calc(100% - 170px);
      align-self: flex-start;
    }
  }
</style>
</head>
<body>
  <header class="header-row">
    <h1 class="title">Keystroke</h1>
    ${renderThemePicker()}
  </header>
  <main>
  ${TABS.map(
    (tab, index) =>
      `<div class="tab-panel" data-tab="${escapeXml(tab.name)}"${index === 0 ? '' : ' style="display: none"'}>
    <h2 class="visually-hidden">${escapeXml(tab.name)}</h2>
    ${tab.render(data)}
  </div>`,
  ).join('\n  ')}
  </main>
  <nav aria-label="Dashboard views">
  <div class="wheel" role="button" tabindex="0" aria-label="Click the left or right side, or press an arrow key, to spin between dashboards">
    ${renderSpokes()}
  </div>
  <div class="wheel-hint">Click either side to switch views</div>
  </nav>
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
    // Set by wheelScript. Jumps straight to a named tab with no spin
    // animation — used to restore the tab a reload landed on.
    var setActiveTab = function () {};
    // Set by RANGE_CONTROL_SCRIPT once the initial view-state restore below
    // has finished, so wheelScript's own init call and setActiveTab's restore
    // call don't write a URL before there's anything worth recording. Called
    // by wheelScript's updatePanels() on every real tab change afterwards.
    var onTabChange = function () {};
    // Set by chartControlsScript. Called by RANGE_CONTROL_SCRIPT after a
    // range swap replaces the Insights panel's <g class="chart-scenes">, so
    // the scene elements chartControlsScript cached at load get re-queried
    // and the currently selected mode/topN/filters are re-applied to
    // whichever of the freshly fetched scenes matches.
    var reloadInsightsScenes = function () {};

    ${THEME_PICKER_SCRIPT}

    ${wheelScript(WHEEL_TABS)}

    ${chartControlsScript(TOP_N_OPTIONS)}

    ${BAR_READOUT_SCRIPT}

    ${graphZoomScript(NARROW_MAX_WIDTH)}
    ${GRAPH_HOVER_SCRIPT}

    ${GRAPH_FILTERS_SCRIPT}

    ${chartZoomScript(CHART_GEOMETRY)}

    ${STRUGGLE_FILTER_SCRIPT}

    ${PROGRAM_LIST_SCRIPT}

    ${SESSION_LIST_SCRIPT}

    ${RANGE_CONTROL_SCRIPT}
  </script>
</body>
</html>`;
}
