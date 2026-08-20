import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeHeader, encodeEvent, type KeyEventRecord } from '../src/binaryFormat';
import type { AddressInfo } from 'node:net';
import { startServer } from '../web/server';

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
