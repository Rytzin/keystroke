import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeHeader, encodeEvent, encodeContextRecord, type KeyEventRecord } from '../src/binaryFormat';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { startServer, buildDashboardHtml, resetDashboardMemo } from '../web/server';
import { parseDateRange } from '../viewer/dateRange';

function parseDateRangeForTest(query: string) {
  return parseDateRange(new URLSearchParams(query));
}
import { iconCacheDir } from '../viewer/programIcon';

test('startServer serves the rendered dashboard page over HTTP', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-server-test-'));
  const down = (keycode: number, deltaMs: number): KeyEventRecord => ({
    eventType: 'down',
    isRepeat: false,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    keycode,
    deltaMs,
  });
  const H = 0x23;
  const I = 0x17;
  const SPACE = 0x0039;
  const buffers = [encodeHeader(1000), encodeEvent(down(H, 0)), encodeEvent(down(I, 100)), encodeEvent(down(SPACE, 100))];
  writeFileSync(join(dir, '20260101T000000.klog'), Buffer.concat(buffers));

  const server = startServer(dir, 0);
  try {
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address() as AddressInfo;
    // 'localhost' resolves to the IPv4 loopback (127.0.0.1) on Linux/WSL2
    // but commonly to the IPv6 loopback (::1) on Windows — both are
    // loopback-only, so accept either rather than pinning one address
    // family.
    assert.ok(
      address.address === '127.0.0.1' || address.address === '::1',
      `expected a loopback address, got ${address.address}`,
    );
    const response = await fetch(`http://localhost:${address.port}/`);
    assert.equal(response.status, 200);
    const body = await response.text();
    assert.match(body, /<!DOCTYPE html>/i);
    assert.match(body, />hi</);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildDashboardHtml renders the Graph tab as a hub graph with the default twelve hubs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-server-test-'));
  const down = (keycode: number, deltaMs: number): KeyEventRecord => ({
    eventType: 'down',
    isRepeat: false,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    keycode,
    deltaMs,
  });
  const SPACE = 0x0039;
  // QWERTY letter-key scan codes, in keyboard order (see viewer/keycodeNames.ts).
  const LETTERS = [
    0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26,
    0x2c, 0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x32,
  ];
  const WORD_COUNT = 40;
  function wordKeycodes(index: number): number[] {
    return [LETTERS[Math.floor(index / 26)], LETTERS[index % 26]];
  }

  const buffers = [encodeHeader(1000)];
  // Type the same 40 distinct two-letter "words" five times over, so every
  // word clears the default minimum count of 5 and every adjacent pair the
  // minimum link weight of 2. The twelve most frequent become hubs; with
  // equal counts the rest of the graph is still built end to end.
  for (let pass = 0; pass < 5; pass++) {
    for (let i = 0; i < WORD_COUNT; i++) {
      for (const keycode of wordKeycodes(i)) {
        buffers.push(encodeEvent(down(keycode, 50)));
      }
      buffers.push(encodeEvent(down(SPACE, 50)));
    }
  }
  writeFileSync(join(dir, '20260101T000000.klog'), Buffer.concat(buffers));

  try {
    const html = buildDashboardHtml(dir);
    // Scoped to the default-visible (with-stop-words) scene specifically —
    // the hidden "hide stop words" scene is also present in the markup
    // (just display:none), so counting the whole Graph tab-panel would
    // double up on nodes that survive in both.
    const graphScene = html.match(/data-graph-scene="graph"[\s\S]*?<\/svg>/)?.[0] ?? '';
    const hubCount = (graphScene.match(/<circle class="graph-hub"/g) ?? []).length;
    assert.equal(hubCount, 12);
    assert.match(graphScene, /<circle class="graph-dot"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('startServer returns 404 for unknown paths', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-server-test-'));
  const server = startServer(dir, 0);
  try {
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://localhost:${address.port}/does-not-exist`);
    assert.equal(response.status, 404);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildDashboardHtml feeds cached program icons into the page, keyed by folded name', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-server-icons-'));
  try {
    const down = (keycode: number, deltaMs: number): KeyEventRecord => ({
      eventType: 'down',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode,
      deltaMs,
    });
    const H = 0x23;
    writeFileSync(
      join(dir, '20260101T000000.klog'),
      Buffer.concat([encodeHeader(1000), encodeContextRecord({ process: 'Opera.exe', title: 't', deltaMs: 0 }), encodeEvent(down(H, 0))]),
    );
    // A pre-populated cache entry stands in for a real extraction, so this
    // test never needs Windows or a PowerShell spawn.
    mkdirSync(iconCacheDir(dir));
    writeFileSync(join(iconCacheDir(dir), 'opera.png'), Buffer.from('89504e470d0a1a0a', 'hex'));

    const html = buildDashboardHtml(dir);

    assert.match(html, /<img class="program-icon" src="data:image\/png;base64,/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('startServer applies a from/to range query and 404s for a non-root path with query params', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-server-range-'));
  const down = (keycode: number, deltaMs: number): KeyEventRecord => ({
    eventType: 'down',
    isRepeat: false,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    keycode,
    deltaMs,
  });
  const H = 0x23;
  const I = 0x17;
  const SPACE = 0x0039;
  const jan1 = new Date(2026, 0, 1).getTime();
  const jan2 = new Date(2026, 0, 2).getTime();
  writeFileSync(
    join(dir, '20260101T000000.klog'),
    Buffer.concat([encodeHeader(jan1), encodeEvent(down(H, 0)), encodeEvent(down(I, 100)), encodeEvent(down(SPACE, 100))]),
  );
  writeFileSync(
    join(dir, '20260102T000000.klog'),
    Buffer.concat([encodeHeader(jan2), encodeEvent(down(H, 0)), encodeEvent(down(I, 100)), encodeEvent(down(SPACE, 100))]),
  );

  const server = startServer(dir, 0);
  try {
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address() as AddressInfo;

    const all = await fetch(`http://localhost:${address.port}/`);
    assert.equal(all.status, 200);

    const filtered = await fetch(`http://localhost:${address.port}/?from=2026-01-01&to=2026-01-01`);
    assert.equal(filtered.status, 200);
    assert.notEqual(await all.text(), await filtered.text());

    // Query params on a non-root path must still 404 — only the pathname
    // gained routing logic, not a blanket allowance for any query string.
    const unknown = await fetch(`http://localhost:${address.port}/does-not-exist?from=2026-01-01`);
    assert.equal(unknown.status, 404);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildDashboardHtml with garbage from/to params falls back to All time rather than throwing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-server-garbage-range-'));
  const down = (keycode: number, deltaMs: number): KeyEventRecord => ({
    eventType: 'down',
    isRepeat: false,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    keycode,
    deltaMs,
  });
  writeFileSync(join(dir, '20260101T000000.klog'), Buffer.concat([encodeHeader(1000), encodeEvent(down(0x23, 0))]));

  try {
    const withGarbage = buildDashboardHtml(dir, parseDateRangeForTest('from=not-a-date&to=also-not-a-date'));
    const allTime = buildDashboardHtml(dir);
    assert.equal(withGarbage, allTime);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildDashboardHtml memoizes per range: two different ranges over identical files render different HTML', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-server-memo-range-'));
  const down = (keycode: number, deltaMs: number): KeyEventRecord => ({
    eventType: 'down',
    isRepeat: false,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    keycode,
    deltaMs,
  });
  const jan1 = new Date(2026, 0, 1).getTime();
  const jan2 = new Date(2026, 0, 2).getTime();
  writeFileSync(join(dir, '20260101T000000.klog'), Buffer.concat([encodeHeader(jan1), encodeEvent(down(0x23, 0))]));
  writeFileSync(join(dir, '20260102T000000.klog'), Buffer.concat([encodeHeader(jan2), encodeEvent(down(0x17, 0))]));

  try {
    const rangeA = parseDateRangeForTest('from=2026-01-01&to=2026-01-01');
    const rangeB = parseDateRangeForTest('from=2026-01-02&to=2026-01-02');

    const a1 = buildDashboardHtml(dir, rangeA);
    const b1 = buildDashboardHtml(dir, rangeB);
    // Revisit A after B: the memo must still hold A's own entry, not have
    // evicted or overwritten it under B's key.
    const a2 = buildDashboardHtml(dir, rangeA);

    assert.notEqual(a1, b1);
    assert.equal(a1, a2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Extracts one tab's panel markup from a full dashboard render, bounded by
// the next tab's `data-tab` marker (or, for the last tab, the wheel widget
// that follows every panel) — good enough to diff one panel's content
// without depending on exact indentation.
function extractTabPanel(html: string, tabName: string, boundary: string): string {
  const start = html.indexOf(`data-tab="${tabName}"`);
  const end = html.indexOf(boundary, start);
  assert.ok(start >= 0 && end > start, `could not locate ${tabName} panel bounded by ${boundary}`);
  return html.slice(start, end);
}

test('the date range only reaches the Insights tab: Struggle, Programs and Graph render byte-identical HTML regardless of range', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-server-scoped-range-'));
  const down = (keycode: number, deltaMs: number): KeyEventRecord => ({
    eventType: 'down',
    isRepeat: false,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    keycode,
    deltaMs,
  });
  const C = 0x2e;
  const A = 0x1e;
  const T = 0x14;
  const D = 0x20;
  const O = 0x18;
  const G = 0x22;
  const SPACE = 0x0039;
  const jan1 = new Date(2026, 0, 1).getTime();
  const jan2 = new Date(2026, 0, 2).getTime();
  const word = (...keys: number[]) => keys.map((k, i) => encodeEvent(down(k, i === 0 ? 0 : 90))).map((b) => b);
  writeFileSync(
    join(dir, '20260101T000000.klog'),
    Buffer.concat([
      encodeHeader(jan1),
      encodeContextRecord({ deltaMs: 0, process: 'appA.exe', title: 'A' }),
      ...word(C, A, T),
      encodeEvent(down(SPACE, 90)),
      ...word(C, A, T),
      encodeEvent(down(SPACE, 90)),
    ]),
  );
  writeFileSync(
    join(dir, '20260102T000000.klog'),
    Buffer.concat([
      encodeHeader(jan2),
      encodeContextRecord({ deltaMs: 0, process: 'appB.exe', title: 'B' }),
      ...word(D, O, G),
      encodeEvent(down(SPACE, 90)),
      ...word(D, O, G),
      encodeEvent(down(SPACE, 90)),
    ]),
  );

  try {
    const allTime = buildDashboardHtml(dir);
    const filtered = buildDashboardHtml(dir, parseDateRangeForTest('from=2026-01-01&to=2026-01-01'));

    // The two renders must differ overall (Insights' totals shrink), but
    // every other tab's panel must be untouched by the range.
    assert.notEqual(allTime, filtered);
    for (const [tab, boundary] of [
      ['Struggle', 'data-tab="Programs"'],
      ['Programs', 'data-tab="Sessions"'],
      ['Graph', '<div class="wheel"'],
    ] as const) {
      assert.equal(extractTabPanel(allTime, tab, boundary), extractTabPanel(filtered, tab, boundary));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an explicit range spanning the whole corpus produces the same Insights totals as no range at all', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-server-full-range-'));
  const down = (keycode: number, deltaMs: number): KeyEventRecord => ({
    eventType: 'down',
    isRepeat: false,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    keycode,
    deltaMs,
  });
  const jan1 = new Date(2026, 0, 1).getTime();
  const jan2 = new Date(2026, 0, 2).getTime();
  writeFileSync(join(dir, '20260101T000000.klog'), Buffer.concat([encodeHeader(jan1), encodeEvent(down(0x23, 0))]));
  writeFileSync(join(dir, '20260102T000000.klog'), Buffer.concat([encodeHeader(jan2), encodeEvent(down(0x17, 0))]));

  try {
    const allTime = buildDashboardHtml(dir);
    const fullRange = buildDashboardHtml(dir, parseDateRangeForTest('from=2026-01-01&to=2026-01-02'));
    // The rendered from/to inputs legitimately differ (one shows explicit
    // dates, the other blank), so compare the Insights scenes' data-total/
    // data-distinct attributes rather than the whole page byte for byte.
    const totals = (html: string) => [...html.matchAll(/data-total="(\d+)" data-distinct="(\d+)"/g)].map((m) => m[0]);
    assert.deepEqual(totals(fullRange), totals(allTime));
    assert.ok(totals(allTime).length > 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Extracts the Insights panel's <g class="chart-scenes">…</g> content from a
// full-page render, for comparison against the /insights route's own
// `scenes` field — see the anti-drift test below for why this matters.
function extractChartScenes(html: string): string {
  const marker = '<g class="chart-scenes">';
  const start = html.indexOf(marker);
  assert.ok(start >= 0, 'could not find <g class="chart-scenes"> in the page');
  const contentStart = start + marker.length;
  // The scenes are full of their own nested <g> elements (one per chart-scene,
  // gridlines, bars, labels…), so the matching close tag for the wrapper
  // itself has to be found by depth-counting rather than a plain indexOf.
  let depth = 1;
  let i = contentStart;
  while (depth > 0) {
    const nextOpen = html.indexOf('<g', i);
    const nextClose = html.indexOf('</g>', i);
    assert.ok(nextClose >= 0, 'unbalanced <g> tags while scanning for the chart-scenes close tag');
    if (nextOpen !== -1 && nextOpen < nextClose) {
      depth += 1;
      i = nextOpen + 2;
    } else {
      depth -= 1;
      i = nextClose + 4;
    }
  }
  return html.slice(contentStart, i - 4);
}

test('GET /insights returns exactly the markup the full page would render for the same range (anti-drift)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-server-insights-'));
  const down = (keycode: number, deltaMs: number): KeyEventRecord => ({
    eventType: 'down',
    isRepeat: false,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    keycode,
    deltaMs,
  });
  const C = 0x2e;
  const A = 0x1e;
  const T = 0x14;
  const SPACE = 0x0039;
  const jan1 = new Date(2026, 0, 1).getTime();
  writeFileSync(
    join(dir, '20260101T000000.klog'),
    Buffer.concat([
      encodeHeader(jan1),
      encodeContextRecord({ deltaMs: 0, process: 'appA.exe', title: 'A' }),
      encodeEvent(down(C, 0)),
      encodeEvent(down(A, 90)),
      encodeEvent(down(T, 90)),
      encodeEvent(down(SPACE, 90)),
    ]),
  );

  const server = startServer(dir, 0);
  try {
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address() as AddressInfo;

    for (const query of ['', '?from=2026-01-01&to=2026-01-01', '?from=not-a-date&to=also-not-a-date']) {
      const pageResponse = await fetch(`http://localhost:${address.port}/${query}`);
      const pageHtml = await pageResponse.text();
      const insightsResponse = await fetch(`http://localhost:${address.port}/insights${query}`);
      assert.equal(insightsResponse.status, 200);
      const payload = (await insightsResponse.json()) as { scenes: string; emptyNotice: string; sessionsInRange: number };

      assert.equal(payload.scenes, extractChartScenes(pageHtml), `scenes mismatch for query "${query}"`);

      const noticeStart = pageHtml.indexOf('<div data-range-notice>');
      const noticeContentStart = noticeStart + '<div data-range-notice>'.length;
      const noticeEnd = pageHtml.indexOf('</div>', noticeContentStart);
      const pageNotice = pageHtml.slice(noticeContentStart, noticeEnd).trim();
      assert.equal(payload.emptyNotice.trim(), pageNotice, `emptyNotice mismatch for query "${query}"`);
    }
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('GET /insights with garbage from/to falls back to the all-time payload', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-server-insights-garbage-'));
  const down = (keycode: number, deltaMs: number): KeyEventRecord => ({
    eventType: 'down',
    isRepeat: false,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    keycode,
    deltaMs,
  });
  writeFileSync(join(dir, '20260101T000000.klog'), Buffer.concat([encodeHeader(1000), encodeEvent(down(0x23, 0))]));

  const server = startServer(dir, 0);
  try {
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address() as AddressInfo;
    const withGarbage = await (await fetch(`http://localhost:${address.port}/insights?from=not-a-date&to=also-not-a-date`)).json();
    const allTime = await (await fetch(`http://localhost:${address.port}/insights`)).json();
    assert.deepEqual(withGarbage, allTime);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the range-independent base is cached across range switches: appending to a .klog invalidates it, and resetDashboardMemo() clears it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-server-base-memo-'));
  const down = (keycode: number, deltaMs: number): KeyEventRecord => ({
    eventType: 'down',
    isRepeat: false,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    keycode,
    deltaMs,
  });
  const filePath = join(dir, '20260101T000000.klog');
  writeFileSync(filePath, Buffer.concat([encodeHeader(1000), encodeEvent(down(0x23, 0))]));

  try {
    resetDashboardMemo();
    const before = buildDashboardHtml(dir);
    // Extra bytes appended change the file's size, which changes
    // renderInputsKey's stat signature and so must invalidate the base memo
    // even though buildDashboardHtml's own HTML memo is keyed on that same
    // signature and would otherwise never re-render at all.
    writeFileSync(filePath, Buffer.concat([encodeHeader(1000), encodeEvent(down(0x23, 0)), encodeEvent(down(0x17, 100))]));
    // A future mtime guarantees the stat signature changes even on
    // filesystems with coarse mtime resolution.
    const future = new Date(Date.now() + 60_000);
    utimesSync(filePath, future, future);
    const after = buildDashboardHtml(dir);
    assert.notEqual(before, after);

    // Sanity: without resetDashboardMemo, a fully unrelated fresh directory
    // must not see a previous directory's stale base — proving the memo is
    // keyed on sessionsDir too, not just the file-stat signature.
    const otherDir = mkdtempSync(join(tmpdir(), 'klog-server-base-memo-other-'));
    try {
      writeFileSync(join(otherDir, '20260102T000000.klog'), Buffer.concat([encodeHeader(2000), encodeEvent(down(0x17, 0))]));
      const otherHtml = buildDashboardHtml(otherDir);
      assert.notEqual(otherHtml, after);
    } finally {
      rmSync(otherDir, { recursive: true, force: true });
    }

    resetDashboardMemo();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// fetch() refuses to send a forged Host header, so these go through node:http.
async function withServer(run: (get: (path: string, host?: string) => Promise<number>) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'klog-server-test-'));
  const server = startServer(dir, 0);
  try {
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    await run(
      (path, host = `localhost:${port}`) =>
        new Promise((resolve, reject) => {
          const req = request({ host: 'localhost', port, path, headers: { Host: host } }, (res) => {
            res.resume();
            res.on('end', () => resolve(res.statusCode ?? 0));
          });
          req.on('error', reject);
          req.end();
        }),
    );
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

test('startServer survives a request target that is not a valid URL', async () => {
  await withServer(async (get) => {
    assert.equal(await get('//'), 404);
    assert.equal(await get('/'), 200, 'the server is still up afterwards');
  });
});

test('startServer refuses requests addressed to any other site, so a website cannot rebind its domain to it', async () => {
  await withServer(async (get) => {
    assert.equal(await get('/', 'evil.example:5347'), 403);
    assert.equal(await get('/insights', 'localhost.evil.example'), 403);
    assert.equal(await get('/', '127.0.0.1:5347'), 200);
    assert.equal(await get('/', '[::1]:5347'), 200);
    assert.equal(await get('/', 'LOCALHOST'), 200);
  });
});

test('startServer sends a policy that blocks the page from contacting anything else', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-server-test-'));
  const server = startServer(dir, 0);
  try {
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const response = await fetch(`http://localhost:${(server.address() as AddressInfo).port}/`);
    assert.match(response.headers.get('content-security-policy') ?? '', /default-src 'none'.*connect-src 'self'/);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
