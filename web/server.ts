import { statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { programPathsFile } from '../src/programPaths';
import { loadCachedContributions } from '../viewer/aggregateCache';
import { type AggregateSummary, mergeContributions } from '../viewer/aggregateViewer';
import { withBundledIcons } from '../viewer/bundledIcons';
import { ALL_TIME, type DateRange, isAllTime, parseDateRange } from '../viewer/dateRange';
import type { FileContribution } from '../viewer/fileContribution';
import { resolveProgramIcons } from '../viewer/programIcon';
import { programFoldKey } from '../viewer/programName';
import { listSessionFiles } from '../viewer/sessionFiles';
import { readSessionTimelines, type SessionFile } from '../viewer/sessionTimeline';
import { loadPageAssets } from './assets';
import { LruCache } from './lruCache';
import { renderDashboardPage } from './page';
import { type InsightsData, insightsData, type RangeInfo, renderInsightsUpdate } from './tabs/insights';

const DEFAULT_PORT = 5347;
const TOP_LIMIT = 50;

// Identifies everything the page is built from: each session file and the
// program paths, by size and modification time.
function inputsKey(sessionsDir: string): string {
  const parts = [...listSessionFiles(sessionsDir), programPathsFile(sessionsDir)].map((path) => {
    const stat = statSync(path, { throwIfNoEntry: false });
    return `${path}:${stat?.size}:${stat?.mtimeMs}`;
  });
  return [sessionsDir, ...parts].join('|');
}

// The slow part of a page: everything that stays the same whichever date range
// is picked, since the range only applies to the Insights tab.
interface DashboardBase {
  contributions: FileContribution[];
  summary: AggregateSummary;
  sessions: SessionFile[];
  corpus: Pick<RangeInfo, 'corpusFromMs' | 'corpusToMs'>;
  programIcons: Map<string, string>;
}

// Only the latest, since an older one is never asked for again.
const baseCache = new LruCache<DashboardBase>(1);
const pageCache = new LruCache<string>(8);
const insightsCache = new LruCache<string>(8);

// For tests, which need to force a rebuild.
export function resetDashboardMemo(): void {
  baseCache.clear();
  pageCache.clear();
  insightsCache.clear();
}

function loadDashboardBase(sessionsDir: string): DashboardBase {
  const contributions = loadCachedContributions(sessionsDir);
  const summary = mergeContributions(contributions, { topLimit: TOP_LIMIT });
  const sessions = readSessionTimelines(sessionsDir);
  // A program can appear in a session's window log without ever being typed in.
  const shownPrograms = [
    ...summary.byProgram.map((program) => programFoldKey(program.process)),
    ...sessions.flatMap((file) => (file.kind === 'ok' ? file.foldKeys : [])),
  ];
  return {
    contributions,
    summary,
    sessions,
    corpus: { corpusFromMs: summary.earliestStartMs, corpusToMs: summary.latestStartMs },
    programIcons: withBundledIcons(resolveProgramIcons(sessionsDir, shownPrograms), shownPrograms),
  };
}

function selectInsights(base: DashboardBase, range: DateRange): { insights: InsightsData; range: RangeInfo } {
  const summary = isAllTime(range)
    ? base.summary
    : mergeContributions(base.contributions, { topLimit: TOP_LIMIT, wordGraph: false, range });
  return {
    insights: insightsData(summary),
    range: { ...range, ...base.corpus, sessionsInRange: summary.sessionCount },
  };
}

// Builds a response from the current recordings, or returns the one built last
// time if neither they nor the range have changed.
function renderCached(
  cache: LruCache<string>,
  sessionsDir: string,
  range: DateRange,
  render: (base: DashboardBase) => string,
): string {
  const key = inputsKey(sessionsDir);
  return cache.getOrCreate(`${key}|${range.fromMs}|${range.toMs}`, () =>
    render(baseCache.getOrCreate(key, () => loadDashboardBase(sessionsDir))),
  );
}

export function buildDashboardHtml(sessionsDir: string, range: DateRange = ALL_TIME): string {
  return renderCached(pageCache, sessionsDir, range, (base) => {
    const { struggleWords, wordGraphs, byProgram } = base.summary;
    const { sessions, programIcons } = base;
    return renderDashboardPage(
      { ...selectInsights(base, range), struggleWords, wordGraphs, byProgram, sessions, programIcons },
      loadPageAssets(),
    );
  });
}

function buildInsightsJson(sessionsDir: string, range: DateRange): string {
  return renderCached(insightsCache, sessionsDir, range, (base) => {
    const { insights, range: rangeInfo } = selectInsights(base, range);
    return JSON.stringify(renderInsightsUpdate(insights, rangeInfo));
  });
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
