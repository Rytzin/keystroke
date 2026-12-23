import assert from 'node:assert/strict';
import { mkdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';
import { defaultCachePath } from '../viewer/aggregateCache';
import { parseDateRange } from '../viewer/dateRange';
import { iconCacheDir } from '../viewer/programIcon';
import { buildDashboardHtml, resetDashboardMemo, startServer } from '../web/server';
import {
  A,
  C,
  D,
  down,
  G,
  H,
  I,
  inWindow,
  O,
  PNG,
  SPACE,
  T,
  tempDir,
  writeSessionFile,
  writeTwoSessions,
} from './helpers';

const rangeOf = (query: string) => parseDateRange(new URLSearchParams(query));
const JAN_1 = 'from=2026-01-01&to=2026-01-01';
const JAN_2 = 'from=2026-01-02&to=2026-01-02';

async function withServer(dir: string, run: (baseUrl: string, address: AddressInfo) => Promise<void>): Promise<void> {
  const server = startServer(dir, 0);
  try {
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address() as AddressInfo;
    await run(`http://localhost:${address.port}`, address);
  } finally {
    server.close();
  }
}

// fetch() refuses to send a forged Host header or a malformed path.
function rawStatus(port: number, path: string, host = `localhost:${port}`): Promise<number | undefined> {
  return new Promise((resolve, reject) => {
    const req = request({ host: 'localhost', port, path, headers: { Host: host } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });
}

function extractTabPanel(html: string, tab: string): string {
  const panel = html.match(
    new RegExp(`<div class="tab-panel" data-tab="${tab}"[\\s\\S]*?(?=<div class="tab-panel"|<div class="wheel")`),
  );
  assert.ok(panel, `could not find the ${tab} panel`);
  return panel[0];
}

// --- Over HTTP -------------------------------------------------------------

test('startServer serves the dashboard on this computer only', async () => {
  const dir = tempDir();
  writeTwoSessions(dir);
  await withServer(dir, async (baseUrl, { address }) => {
    // Which one "localhost" means differs between systems.
    assert.ok(['127.0.0.1', '::1'].includes(address), `expected a loopback address, got ${address}`);
    const response = await fetch(`${baseUrl}/`);
    assert.equal(response.status, 200);
    const body = await response.text();
    assert.match(body, /<!DOCTYPE html>/i);
    assert.match(body, />hi</);
  });
});

test('startServer applies a date range, and answers 404 for unknown paths', async () => {
  const dir = tempDir();
  writeTwoSessions(dir);
  await withServer(dir, async (baseUrl) => {
    const all = await fetch(`${baseUrl}/`);
    const filtered = await fetch(`${baseUrl}/?${JAN_1}`);
    assert.equal(filtered.status, 200);
    assert.notEqual(await all.text(), await filtered.text());
    assert.equal((await fetch(`${baseUrl}/does-not-exist`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/does-not-exist?${JAN_1}`)).status, 404);
  });
});

test('startServer survives a request target that is not a valid URL', async () => {
  await withServer(tempDir(), async (_, { port }) => {
    assert.equal(await rawStatus(port, '//'), 404);
    assert.equal(await rawStatus(port, '/'), 200, 'the server is still up afterwards');
  });
});

test('startServer refuses requests addressed to any other site, so a website cannot rebind its domain to it', async () => {
  await withServer(tempDir(), async (_, { port }) => {
    assert.equal(await rawStatus(port, '/', 'evil.example:5347'), 403);
    assert.equal(await rawStatus(port, '/insights', 'localhost.evil.example'), 403);
    assert.equal(await rawStatus(port, '/', '127.0.0.1:5347'), 200);
    assert.equal(await rawStatus(port, '/', '[::1]:5347'), 200);
    assert.equal(await rawStatus(port, '/', 'LOCALHOST'), 200);
  });
});

test('startServer sends a policy that blocks the page from contacting anything else', async () => {
  await withServer(tempDir(), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/`);
    assert.match(response.headers.get('content-security-policy') ?? '', /default-src 'none'.*connect-src 'self'/);
  });
});

test('GET /insights returns the markup the full page has for the same range', async () => {
  const dir = tempDir();
  writeTwoSessions(dir);
  await withServer(dir, async (baseUrl) => {
    for (const query of ['', JAN_1, 'from=2030-01-01&to=2030-01-02', 'from=not-a-date&to=also-not-a-date']) {
      const page = await (await fetch(`${baseUrl}/?${query}`)).text();
      const response = await fetch(`${baseUrl}/insights?${query}`);
      assert.equal(response.status, 200);
      const { scenes, emptyNotice } = (await response.json()) as { scenes: string; emptyNotice: string };
      assert.ok(page.includes(`<g class="chart-scenes">${scenes}</g>`), `scenes differ for "${query}"`);
      assert.ok(page.includes(`<div data-range-notice>${emptyNotice}</div>`), `the notice differs for "${query}"`);
    }
  });
});

// --- The page --------------------------------------------------------------

test('buildDashboardHtml renders the Graph tab with twelve hubs', () => {
  const dir = tempDir();
  // Forty two-letter words, typed often enough to be on the graph and next to
  // the same neighbours each time.
  const letters = [C, A, T, D, O, G, H];
  const words = Array.from({ length: 40 }, (_, i) => [letters[Math.floor(i / 7)], letters[i % 7], SPACE]);
  const events = Array.from({ length: 5 }, () => words.flat().map((keycode) => down(keycode, 50))).flat();
  writeSessionFile(dir, '20260101T000000.klog', 1000, events);

  const scene = buildDashboardHtml(dir).match(/data-graph-scene="graph"[\s\S]*?<\/svg>/)?.[0] ?? '';
  assert.equal((scene.match(/<circle class="graph-hub"/g) ?? []).length, 12);
  assert.match(scene, /<circle class="graph-dot"/);
});

test('buildDashboardHtml shows extracted program icons, matched by folded name', () => {
  const dir = tempDir();
  writeSessionFile(dir, '20260101T000000.klog', 1000, [inWindow('Opera.exe'), down(H)]);
  // Stands in for a real extraction, which needs Windows.
  mkdirSync(iconCacheDir(dir));
  writeFileSync(join(iconCacheDir(dir), 'opera.png'), PNG);

  assert.match(buildDashboardHtml(dir), /<img class="program-icon" src="data:image\/png;base64,/);
});

test('buildDashboardHtml still renders when a session file is unreadable', () => {
  const dir = tempDir();
  writeTwoSessions(dir);
  writeFileSync(join(dir, '20260103T000000.klog'), Buffer.alloc(0));
  assert.match(buildDashboardHtml(dir), /<div class="tab-panel"/);
});

test('the wheel has one label per tab panel, in the same order, and only the first panel is visible', () => {
  const html = buildDashboardHtml(tempDir());
  const labels = [...html.matchAll(/<textPath href="#spoke-arc-\d+" startOffset="50%">([^<]*)<\/textPath>/g)].map(
    (m) => m[1],
  );
  const panels = [...html.matchAll(/<div class="tab-panel" data-tab="([^"]*)"([^>]*)>/g)];

  assert.ok(labels.length > 0);
  assert.deepEqual(
    panels.map((m) => m[1]),
    labels,
  );
  assert.deepEqual(
    panels.filter((m) => !m[2].includes('display: none')).map((m) => m[1]),
    [labels[0]],
  );
});

// --- Date ranges -----------------------------------------------------------

test('a date range changes the Insights tab and no other', () => {
  const dir = tempDir();
  writeTwoSessions(dir);
  const allTime = buildDashboardHtml(dir);
  const filtered = buildDashboardHtml(dir, rangeOf(JAN_1));

  assert.notEqual(extractTabPanel(allTime, 'Insights'), extractTabPanel(filtered, 'Insights'));
  for (const tab of ['Struggle', 'Programs', 'Sessions', 'Graph']) {
    assert.equal(extractTabPanel(allTime, tab), extractTabPanel(filtered, tab), `${tab} changed`);
  }
});

test('a range over everything recorded has the same totals as no range', () => {
  const dir = tempDir();
  writeTwoSessions(dir);
  const totals = (html: string) => [...html.matchAll(/data-total="\d+" data-distinct="\d+"/g)].map((m) => m[0]);
  const allTime = totals(buildDashboardHtml(dir));
  assert.ok(allTime.length > 0);
  assert.deepEqual(totals(buildDashboardHtml(dir, rangeOf('from=2026-01-01&to=2026-01-02'))), allTime);
});

test('a range that is not a date falls back to all time', () => {
  const dir = tempDir();
  writeTwoSessions(dir);
  assert.equal(buildDashboardHtml(dir, rangeOf('from=not-a-date&to=also-not-a-date')), buildDashboardHtml(dir));
});

// --- Caching ---------------------------------------------------------------

test('each range has its own cached page', () => {
  const dir = tempDir();
  writeTwoSessions(dir);
  const first = buildDashboardHtml(dir, rangeOf(JAN_1));
  assert.notEqual(buildDashboardHtml(dir, rangeOf(JAN_2)), first);
  assert.notEqual(buildDashboardHtml(dir), first);
  assert.equal(buildDashboardHtml(dir, rangeOf(JAN_1)), first);
});

test('each sessions folder has its own cached page', () => {
  const first = tempDir();
  const second = tempDir();
  writeTwoSessions(first);
  writeSessionFile(second, '20260101T000000.klog', 1_000, [
    inWindow('slack.exe'),
    down(H),
    down(I, 100),
    down(SPACE, 100),
  ]);

  const firstHtml = buildDashboardHtml(first);
  const secondHtml = buildDashboardHtml(second);
  assert.match(secondHtml, /slack/);
  assert.doesNotMatch(extractTabPanel(secondHtml, 'Programs'), /chrome/i);
  assert.equal(buildDashboardHtml(first), firstHtml);
});

test('the cached page is replaced when a session file grows', () => {
  const dir = tempDir();
  const events = [inWindow('Code.exe'), down(H), down(I, 100), down(SPACE, 100)];
  writeSessionFile(dir, '20260101T000000.klog', 1_000, events);
  const before = buildDashboardHtml(dir);

  writeSessionFile(dir, '20260101T000000.klog', 1_000, [...events, inWindow('slack.exe'), down(H, 100)]);
  const after = buildDashboardHtml(dir);
  assert.doesNotMatch(before, /slack/);
  assert.match(after, /slack/);
});

test('the page is not rebuilt while no session file has changed size or time', () => {
  // Swaps in a file with other words but the same size and time, which real
  // capture never does, so that only a rebuild would notice.
  const dir = tempDir();
  const time = new Date(1_700_000_000_000);
  const write = (letters: number[]) => {
    const events = [...letters, SPACE].map((keycode) => down(keycode, 100));
    const filePath = writeSessionFile(dir, '20260101T000000.klog', 1_000, events);
    utimesSync(filePath, time, time);
    return statSync(filePath).size;
  };

  const size = write([C, A, T]);
  const before = buildDashboardHtml(dir);
  assert.match(before, />cat</);

  assert.equal(write([D, O, G]), size);
  rmSync(defaultCachePath(dir), { force: true });
  assert.equal(buildDashboardHtml(dir), before);

  resetDashboardMemo();
  assert.match(buildDashboardHtml(dir), />dog</);
});
