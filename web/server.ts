import { createServer, type Server } from 'node:http';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildCachedAggregateSummary } from '../viewer/aggregateCache';
import { listSessionFiles } from '../viewer/aggregateViewer';
import { programPathsFile } from '../src/programPaths';
import { keycodeName } from '../viewer/keycodeNames';
import { renderDashboardPage } from './page';
import { resolveProgramIcons } from '../viewer/programIcon';
import { readSessionTimelines } from '../viewer/sessionTimeline';
import { programFoldKey } from '../viewer/programName';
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

// Rendering is expensive and entirely synchronous: four force-directed graph
// layouts (O(n^2 * 400 iterations) each, ~90ms apiece at maxNodes 200) — one
// per combination of the graph's two word filters — a full
// cache reparse, and the whole merge. The server is long-lived and most
// requests — reloads, a second tab, a hard refresh — arrive with byte-identical
// inputs, so the result is memoized on the stat signature of those inputs.
// Capture activity changes the signature and invalidates it immediately.
let memo: { key: string; html: string } | null = null;

// Test seam: drops the memo so a test can force a rebuild.
export function resetDashboardMemo(): void {
  memo = null;
}

export function buildDashboardHtml(sessionsDir: string): string {
  const key = `${sessionsDir}\u0000${renderInputsKey(sessionsDir)}`;
  if (memo !== null && memo.key === key) {
    return memo.html;
  }
  const html = renderDashboard(sessionsDir);
  memo = { key, html };
  return html;
}

function renderDashboard(sessionsDir: string): string {
  const summary = buildCachedAggregateSummary(sessionsDir, { topLimit: 50, wordGraph: { maxNodes: 200 } });
  // Read straight from the .klog files rather than through the aggregate
  // cache: the Sessions tab shows the raw record stream, including the window
  // switches that captured no keystrokes and the titles the cache
  // deliberately drops. Decoding every file costs ~28ms against the ~360ms of
  // graph layout below, and the memo above means it only reruns when capture
  // data actually changes.
  const sessions = readSessionTimelines(sessionsDir);
  return renderDashboardPage({
    sessions,
    topWords: summary.topWords,
    topWordsNoStopWords: summary.topWordsNoStopWords,
    topWordsNoSingleLetters: summary.topWordsNoSingleLetters,
    topWordsNoStopWordsNoSingleLetters: summary.topWordsNoStopWordsNoSingleLetters,
    topCharacters: asWordCounts(summary.topKeycodes),
    topCharactersNoSpace: asWordCounts(summary.topKeycodesNoSpace),
    struggleWords: summary.struggleWords,
    struggleWordsNoSingleLetters: summary.struggleWordsNoSingleLetters,
    wordGraph: summary.wordGraph,
    wordGraphNoStopWords: summary.wordGraphNoStopWords,
    wordGraphNoSingleLetters: summary.wordGraphNoSingleLetters,
    wordGraphNoStopWordsNoSingleLetters: summary.wordGraphNoStopWordsNoSingleLetters,
    byProgram: summary.byProgram,
    // Only programs actually on the page, so an app the user no longer
    // types in never costs an extraction. The Sessions tab widens this beyond
    // byProgram: a program can appear in a capture file's window log having
    // never been typed in, and it still needs its icon.
    programIcons: resolveProgramIcons(sessionsDir, [
      ...summary.byProgram.map((p) => programFoldKey(p.process)),
      ...sessions.flatMap((file) => (file.kind === 'ok' ? file.foldKeys : [])),
    ]),
    totals: {
      words: { total: summary.totalWords, distinct: summary.distinctWords },
      wordsNoStopWords: { total: summary.totalWordsNoStopWords, distinct: summary.distinctWordsNoStopWords },
      wordsNoSingleLetters: {
        total: summary.totalWordsNoSingleLetters,
        distinct: summary.distinctWordsNoSingleLetters,
      },
      wordsNoStopWordsNoSingleLetters: {
        total: summary.totalWordsNoStopWordsNoSingleLetters,
        distinct: summary.distinctWordsNoStopWordsNoSingleLetters,
      },
      characters: { total: summary.totalKeyPresses, distinct: summary.distinctKeys },
      charactersNoSpace: { total: summary.totalKeyPressesNoSpace, distinct: summary.distinctKeysNoSpace },
    },
  });
}

export function startServer(sessionsDir: string, port: number = DEFAULT_PORT): Server {
  const server = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/') {
      try {
        const html = buildDashboardHtml(sessionsDir);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
      } catch (err) {
        console.error('Failed to render dashboard:', err);
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Failed to render dashboard');
      }
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  });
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
