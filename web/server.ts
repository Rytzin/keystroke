import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildCachedAggregateSummary } from '../viewer/aggregateCache';
import { keycodeName } from '../viewer/keycodeNames';
import { renderDashboardPage } from './page';
import { resolveProgramIcons } from '../viewer/programIcon';
import { programFoldKey } from '../viewer/programName';
import type { WordCount } from '../viewer/wordStats';

const DEFAULT_PORT = 5347;

function asWordCounts(keycodes: Array<{ keycode: number; count: number }>): WordCount[] {
  return keycodes.map(({ keycode, count }) => ({ word: keycodeName(keycode), count }));
}

export function buildDashboardHtml(sessionsDir: string): string {
  const summary = buildCachedAggregateSummary(sessionsDir, { topLimit: 50, wordGraph: { maxNodes: 200 } });
  return renderDashboardPage({
    topWords: summary.topWords,
    topWordsNoStopWords: summary.topWordsNoStopWords,
    topCharacters: asWordCounts(summary.topKeycodes),
    topCharactersNoSpace: asWordCounts(summary.topKeycodesNoSpace),
    struggleWords: summary.struggleWords,
    wordGraph: summary.wordGraph,
    wordGraphNoStopWords: summary.wordGraphNoStopWords,
    byProgram: summary.byProgram,
    // Only programs actually on the page, so an app the user no longer
    // types in never costs an extraction.
    programIcons: resolveProgramIcons(sessionsDir, summary.byProgram.map((p) => programFoldKey(p.process))),
    totals: {
      words: { total: summary.totalWords, distinct: summary.distinctWords },
      wordsNoStopWords: { total: summary.totalWordsNoStopWords, distinct: summary.distinctWordsNoStopWords },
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
