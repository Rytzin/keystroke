import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeHeader, encodeEvent, encodeContextRecord, type KeyEventRecord } from '../src/binaryFormat';
import type { AddressInfo } from 'node:net';
import { startServer, buildDashboardHtml } from '../web/server';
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

test('buildDashboardHtml requests a wider word graph than the wordGraph module default of 30 nodes', () => {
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
  // Type the same 40 distinct two-letter "words" twice in a row, so every
  // word's count and every adjacent-word edge weight clears the graph's
  // default minEdgeWeight of 2 — all 40 survive as graph nodes only if
  // maxNodes is wired past wordGraph's default cap of 30.
  for (let pass = 0; pass < 2; pass++) {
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
    const circleCount = (graphScene.match(/<circle class="graph-node"/g) ?? []).length;
    assert.equal(circleCount, WORD_COUNT);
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
