import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadCachedContributions } from '../viewer/aggregateCache';
import { listSessionFiles, mergeContributions, type AggregateSummary, type FileContribution } from '../viewer/aggregateViewer';
import { programPathsFile } from '../src/programPaths';
import { keycodeName } from '../viewer/keycodeNames';
import { loadFontFaceCss } from './fonts';
import { renderDashboardPage, renderInsightsScenes, renderRangeEmptyNotice, type RangeInfo } from './page';
import { withBundledIcons } from '../viewer/bundledIcons';
import { resolveProgramIcons } from '../viewer/programIcon';
import { readSessionTimelines, type SessionFile } from '../viewer/sessionTimeline';
import { programFoldKey } from '../viewer/programName';
import { ALL_TIME, isAllTime, parseDateRange, type DateRange } from '../viewer/dateRange';
import type { WordCount } from '../viewer/wordStats';

const DEFAULT_PORT = 5347;

function asWordCounts(keycodes: Array<{ keycode: number; count: number }>): WordCount[] {
  return keycodes.map(({ keycode, count }) => ({ word: keycodeName(keycode), count }));
}

// Identifies the exact inputs the rendered page depends on: every session file
// and the program-path sidecar, by size and mtime. Any capture activity changes
// one of them; nothing else can change the page.
function renderInputsKey(sessionsDir: string): string {
  const parts: string[] = [];
  for (const filePath of listSessionFiles(sessionsDir)) {
    try {
      const stat = statSync(filePath);
      parts.push(`${filePath}:${stat.size}:${stat.mtimeMs}`);
    } catch {
      // Vanished between listing and stat — the builder skips it too, and its
      // absence is itself part of the key.
      parts.push(`${filePath}:missing`);
    }
  }
  try {
    const stat = statSync(programPathsFile(sessionsDir));
    parts.push(`paths:${stat.size}:${stat.mtimeMs}`);
  } catch {
    parts.push('paths:missing');
  }
  return parts.join('|');
}

// Rendering is expensive and entirely synchronous: four hub-graph layouts
// (each cluster relaxes O(satellites² × 220 iterations), tens of ms apiece on
// six months of data — see renderGraphSvg's own memo in page.ts for why these
// don't get paid twice), a
// full cache reparse, the whole merge, and a ~500ms decode of every .klog for
// the Sessions tab. Only the Insights numbers below actually depend on the
// selected range — see loadDashboardBase — so the HTML memo mainly exists to
// serve byte-identical repeat requests (reloads, a second tab, a hard
// refresh) without re-running renderDashboardPage's own string assembly.
// Keyed on the range too, so a small bounded LRU (rather than a single slot)
// keeps a few recently-viewed ranges warm. A Map's insertion order is the
// recency order: a hit is deleted and re-set to move it to the end, and the
// oldest entry is evicted once the map outgrows the limit.
const MEMO_LIMIT = 8;
let memo = new Map<string, string>();

// The range-independent half of a dashboard build: everything Struggle,
// Programs, Graph and the Sessions tab need, plus the full-corpus summary
// Insights falls back to for an all-time range. None of this depends on the
// selected range, so it is kept in a single slot (not an LRU — the key only
// changes when capture data itself changes) and reused across every range
// switch instead of being rebuilt ~880ms at a time.
interface DashboardBase {
  contributions: FileContribution[];
  summary: AggregateSummary;
  sessions: SessionFile[];
  corpusFromMs: number | null;
  corpusToMs: number | null;
  programIcons: Map<string, string>;
}

let baseMemo: { key: string; base: DashboardBase } | null = null;

// The Insights-only JSON payload (`GET /insights`) is cheap enough — a ranged
// merge plus rendering a handful of <g> scenes — that a bounded LRU keyed the
// same way as the HTML memo is enough; no single-slot base is needed here.
const INSIGHTS_MEMO_LIMIT = 8;
let insightsMemo = new Map<string, string>();

// Test seam: drops every memo so a test can force a rebuild.
export function resetDashboardMemo(): void {
  memo = new Map();
  baseMemo = null;
  insightsMemo = new Map();
}

function rangeKey(range: DateRange): string {
  return `${range.fromMs ?? ''}\u0000${range.toMs ?? ''}`;
}

function loadDashboardBase(sessionsDir: string, inputsKey: string): DashboardBase {
  const key = `${sessionsDir}\u0000${inputsKey}`;
  if (baseMemo && baseMemo.key === key) {
    return baseMemo.base;
  }
  const contributions = loadCachedContributions(sessionsDir);
  // Struggle, Programs and Graph are deliberately never scoped by the range —
  // the range control lives on the Insights panel and only claims to filter
  // that panel, so these three always see the full corpus.
  const summary = mergeContributions(contributions, { topLimit: 50 });
  // Read straight from the .klog files rather than through the aggregate
  // cache: the Sessions tab shows the raw record stream, including the window
  // switches that captured no keystrokes and the titles the cache
  // deliberately drops. Deliberately unfiltered by range — the Sessions tab
  // stays a complete inventory of what has been captured, independent of
  // whatever range the rest of the page is scoped to.
  const sessions = readSessionTimelines(sessionsDir);
  // The full corpus's span, not the filtered range — this bounds what the
  // date inputs let you pick, so it must reflect every session ever
  // captured. Unreadable files carry no timestamp and are skipped. A loop
  // rather than Math.min(...spread) — same reasoning as mergeContributions's
  // own earliestStartMs/latestStartMs tracking: unbounded list, no argument
  // limit to worry about.
  let corpusFromMs: number | null = null;
  let corpusToMs: number | null = null;
  for (const file of sessions) {
    if (file.kind !== 'ok') continue;
    if (corpusFromMs === null || file.startEpochMs < corpusFromMs) corpusFromMs = file.startEpochMs;
    if (corpusToMs === null || file.startEpochMs > corpusToMs) corpusToMs = file.startEpochMs;
  }
  // Only programs actually on the page, so an app the user no longer types in
  // never costs an extraction. The Sessions tab widens this beyond
  // byProgram: a program can appear in a capture file's window log having
  // never been typed in, and it still needs its icon.
  const shownPrograms = [
    ...summary.byProgram.map((p) => programFoldKey(p.process)),
    ...sessions.flatMap((file) => (file.kind === 'ok' ? file.foldKeys : [])),
  ];
  const programIcons = withBundledIcons(resolveProgramIcons(sessionsDir, shownPrograms), shownPrograms);
  const base: DashboardBase = { contributions, summary, sessions, corpusFromMs, corpusToMs, programIcons };
  baseMemo = { key, base };
  return base;
}

// Insights only. hubCount: 0 skips building the four hub graphs, since the
// Graph tab reads base.summary's wordGraph fields, never this one.
// An all-time range needs no second merge at all.
function mergeInsights(base: DashboardBase, range: DateRange): AggregateSummary {
  return isAllTime(range)
    ? base.summary
    : mergeContributions(base.contributions, { topLimit: 50, wordGraph: { hubCount: 0 }, range });
}

function insightsTotals(insights: AggregateSummary) {
  return {
    words: { total: insights.totalWords, distinct: insights.distinctWords },
    wordsNoStopWords: { total: insights.totalWordsNoStopWords, distinct: insights.distinctWordsNoStopWords },
    wordsNoSingleLetters: {
      total: insights.totalWordsNoSingleLetters,
      distinct: insights.distinctWordsNoSingleLetters,
    },
    wordsNoStopWordsNoSingleLetters: {
      total: insights.totalWordsNoStopWordsNoSingleLetters,
      distinct: insights.distinctWordsNoStopWordsNoSingleLetters,
    },
    characters: { total: insights.totalKeyPresses, distinct: insights.distinctKeys },
    charactersNoSpace: { total: insights.totalKeyPressesNoSpace, distinct: insights.distinctKeysNoSpace },
  };
}

export function buildDashboardHtml(sessionsDir: string, range: DateRange = ALL_TIME): string {
  const inputsKey = renderInputsKey(sessionsDir);
  const key = `${sessionsDir}\u0000${inputsKey}\u0000${rangeKey(range)}`;
  const cached = memo.get(key);
  if (cached !== undefined) {
    memo.delete(key);
    memo.set(key, cached);
    return cached;
  }
  const html = renderDashboard(sessionsDir, range, inputsKey);
  memo.set(key, html);
  if (memo.size > MEMO_LIMIT) {
    const oldest = memo.keys().next().value;
    if (oldest !== undefined) {
      memo.delete(oldest);
    }
  }
  return html;
}

function renderDashboard(sessionsDir: string, range: DateRange, inputsKey: string): string {
  const base = loadDashboardBase(sessionsDir, inputsKey);
  const insights = mergeInsights(base, range);
  return renderDashboardPage({
    sessions: base.sessions,
    range: {
      fromMs: range.fromMs,
      toMs: range.toMs,
      corpusFromMs: base.corpusFromMs,
      corpusToMs: base.corpusToMs,
      sessionsInRange: insights.sessionCount,
    },
    topWords: insights.topWords,
    topWordsNoStopWords: insights.topWordsNoStopWords,
    topWordsNoSingleLetters: insights.topWordsNoSingleLetters,
    topWordsNoStopWordsNoSingleLetters: insights.topWordsNoStopWordsNoSingleLetters,
    topCharacters: asWordCounts(insights.topKeycodes),
    topCharactersNoSpace: asWordCounts(insights.topKeycodesNoSpace),
    struggleWords: base.summary.struggleWords,
    struggleWordsNoSingleLetters: base.summary.struggleWordsNoSingleLetters,
    wordGraph: base.summary.wordGraph,
    wordGraphNoStopWords: base.summary.wordGraphNoStopWords,
    wordGraphNoSingleLetters: base.summary.wordGraphNoSingleLetters,
    wordGraphNoStopWordsNoSingleLetters: base.summary.wordGraphNoStopWordsNoSingleLetters,
    byProgram: base.summary.byProgram,
    programIcons: base.programIcons,
    fontFaceCss: loadFontFaceCss(),
    totals: insightsTotals(insights),
  });
}

// The Insights panel's own markup plus the range-empty notice and session
// count, as JSON — everything a range switch needs, and nothing else.
// Memoized the same way as buildDashboardHtml, keyed on the range too, so
// picking between a few recent ranges costs nothing after the first time.
function buildInsightsJson(sessionsDir: string, range: DateRange): string {
  const inputsKey = renderInputsKey(sessionsDir);
  const key = `${sessionsDir}\u0000${inputsKey}\u0000${rangeKey(range)}`;
  const cached = insightsMemo.get(key);
  if (cached !== undefined) {
    insightsMemo.delete(key);
    insightsMemo.set(key, cached);
    return cached;
  }
  const base = loadDashboardBase(sessionsDir, inputsKey);
  const insights = mergeInsights(base, range);
  const rangeInfo: RangeInfo = {
    fromMs: range.fromMs,
    toMs: range.toMs,
    corpusFromMs: base.corpusFromMs,
    corpusToMs: base.corpusToMs,
    sessionsInRange: insights.sessionCount,
  };
  const scenes = renderInsightsScenes({
    topWords: insights.topWords,
    topWordsNoStopWords: insights.topWordsNoStopWords,
    topWordsNoSingleLetters: insights.topWordsNoSingleLetters,
    topWordsNoStopWordsNoSingleLetters: insights.topWordsNoStopWordsNoSingleLetters,
    topCharacters: asWordCounts(insights.topKeycodes),
    topCharactersNoSpace: asWordCounts(insights.topKeycodesNoSpace),
    totals: insightsTotals(insights),
  });
  const emptyNotice = renderRangeEmptyNotice(rangeInfo);
  const json = JSON.stringify({ scenes, emptyNotice, sessionsInRange: insights.sessionCount });
  insightsMemo.set(key, json);
  if (insightsMemo.size > INSIGHTS_MEMO_LIMIT) {
    const oldest = insightsMemo.keys().next().value;
    if (oldest !== undefined) {
      insightsMemo.delete(oldest);
    }
  }
  return json;
}

// Only a page on this machine may read the dashboard. Binding to localhost
// already keeps other computers out, but not other websites: one can point its
// own domain at 127.0.0.1 (DNS rebinding) and have the visitor's browser fetch
// this server as if it were that site. The browser still sends the site's name
// in Host, so checking it closes that hole.
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

function isLocalHost(host: string | undefined): boolean {
  return LOCAL_HOSTNAMES.has((host ?? '').replace(/:\d+$/, '').toLowerCase());
}

// Everything the page needs is inlined or served from here, so the policy
// blocks every other request. It backs up the promise that nothing typed ever
// leaves the computer, even if some markup escaping were to be missed.
const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    'img-src data:',
    'font-src data:',
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

const PLAIN_TEXT = 'text/plain; charset=utf-8';

interface Route {
  contentType: string;
  render(sessionsDir: string, range: DateRange): string;
}

const ROUTES = new Map<string, Route>([
  ['/', { contentType: 'text/html; charset=utf-8', render: buildDashboardHtml }],
  // Only the Insights panel's own markup, so picking a new date range doesn't
  // resend the whole page.
  ['/insights', { contentType: 'application/json; charset=utf-8', render: buildInsightsJson }],
]);

function handleRequest(sessionsDir: string, req: IncomingMessage, res: ServerResponse): void {
  function send(status: number, contentType: string, body: string): void {
    res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': contentType });
    res.end(body);
  }

  if (!isLocalHost(req.headers.host)) {
    send(403, PLAIN_TEXT, 'Forbidden');
    return;
  }
  // Split by hand rather than with new URL(), which throws on a request target
  // like "//" and would take the process down with it.
  const [pathname, query = ''] = (req.url ?? '/').split('?', 2);
  const route = req.method === 'GET' ? ROUTES.get(pathname) : undefined;
  if (route === undefined) {
    send(404, PLAIN_TEXT, 'Not found');
    return;
  }
  try {
    send(200, route.contentType, route.render(sessionsDir, parseDateRange(new URLSearchParams(query))));
  } catch (err) {
    console.error(`Failed to render ${pathname}:`, err);
    send(500, PLAIN_TEXT, 'Failed to render the dashboard');
  }
}

export function startServer(sessionsDir: string, port: number = DEFAULT_PORT): Server {
  const server = createServer((req, res) => handleRequest(sessionsDir, req, res));
  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Dashboard already running at http://localhost:${port}`);
      process.exit(1);
    } else {
      console.error('Dashboard server error:', err);
    }
  });
  server.listen(port, 'localhost', () => {
    console.log(`Dashboard running at http://localhost:${port}`);
  });
  return server;
}

if (pathToFileURL(process.argv[1]).href === import.meta.url) {
  const sessionsDir = join(process.cwd(), 'sessions');
  startServer(sessionsDir);
}
