import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type ContextRecord,
  encodeContextRecord,
  encodeEvent,
  encodeHeader,
  type KeyEventRecord,
} from '../src/binaryFormat';

// Shared by the test files. Not a test itself, so its name doesn't match the
// pattern that `npm test` runs.

export const A = 0x1e;
export const B = 0x30;
export const C = 0x2e;
export const D = 0x20;
export const E = 0x12;
export const F = 0x21;
export const G = 0x22;
export const H = 0x23;
export const I = 0x17;
export const J = 0x24;
export const K = 0x25;
export const M = 0x32;
export const O = 0x18;
export const P = 0x19;
export const Q = 0x10;
export const T = 0x14;
export const U = 0x16;
export const X = 0x2d;
export const Y = 0x15;
export const SPACE = 0x39;
export const BACKSPACE = 0x0e;
export const TAB = 0x0f;
export const LEFT_ALT = 0x38;

// A 1x1 PNG, small and real enough to prove the bytes survive a round trip.
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const tempDirs: string[] = [];
process.on('exit', () => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

// A new empty folder, deleted when the test file is done.
export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'keystroke-test-'));
  tempDirs.push(dir);
  return dir;
}

export function down(keycode: number, deltaMs = 0, overrides: Partial<KeyEventRecord> = {}): KeyEventRecord {
  return {
    eventType: 'down',
    isRepeat: false,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    keycode,
    deltaMs,
    ...overrides,
  };
}

export function inWindow(process: string, title = '', deltaMs = 0): ContextRecord {
  return { process, title, deltaMs };
}

export function writeSessionFile(
  dir: string,
  name: string,
  startEpochMs: number,
  records: Array<KeyEventRecord | ContextRecord>,
): string {
  const filePath = join(dir, name);
  const encoded = records.map((record) => ('process' in record ? encodeContextRecord(record) : encodeEvent(record)));
  writeFileSync(filePath, Buffer.concat([encodeHeader(startEpochMs), ...encoded]));
  return filePath;
}

// Two sessions in two programs, on the first two days of 2026, with enough
// typed in them to fill every tab.
export function writeTwoSessions(dir: string): string[] {
  const jan1 = new Date(2026, 0, 1).getTime();
  const jan2 = new Date(2026, 0, 2).getTime();
  const cat = [down(C, 100), down(A, 120), down(T, 140), down(SPACE, 90)];
  const dog = [down(D, 100), down(O, 105), down(G, 115), down(SPACE, 85)];
  const hi = [down(H, 100), down(I, 110), down(SPACE, 95)];
  return [
    writeSessionFile(dir, '20260101T000000.klog', jan1, [inWindow('chrome.exe', 'Inbox'), ...cat, ...dog, ...cat]),
    writeSessionFile(dir, '20260102T000000.klog', jan2, [inWindow('Code.exe', 'main.ts'), ...hi, ...dog, ...hi]),
  ];
}
