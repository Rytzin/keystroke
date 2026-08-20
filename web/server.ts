import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { listSessionFiles, buildAggregateSummary } from '../viewer/aggregateViewer';
import { renderDashboardPage } from './page';

const DEFAULT_PORT = 5347;

export function buildDashboardHtml(sessionsDir: string): string {
  const files = listSessionFiles(sessionsDir);
  const summary = buildAggregateSummary(files);
  return renderDashboardPage(summary.topWords);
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
