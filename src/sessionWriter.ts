import { openSync, writeSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { encodeHeader, encodeEvent, encodeContextRecord, type KeyEventRecord } from './binaryFormat';
import type { WindowContext } from './activeWindow';

export interface RawKeyEvent {
  eventType: 'down' | 'up';
  isRepeat: boolean;
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  meta: boolean;
  keycode: number;
}

const FLUSH_EVENT_COUNT = 50;
const FLUSH_INTERVAL_MS = 1000;

export class SessionWriter {
  private readonly directory: string;
  private readonly clockFn: () => bigint;
  private fd: number | null = null;
  private filePath: string | null = null;
  private buffer: Buffer[] = [];
  private lastEventMonotonicNs: bigint = 0n;
  private timer: NodeJS.Timeout | null = null;

  constructor(directory: string, clockFn: () => bigint = process.hrtime.bigint) {
    this.directory = directory;
    this.clockFn = clockFn;
  }

  start(): void {
    const startEpochMs = Date.now();
    const isoLike = new Date(startEpochMs).toISOString().replace(/[:.]/g, '').replace('Z', '');
    this.filePath = join(this.directory, `${isoLike}.klog`);
    this.fd = openSync(this.filePath, 'a');
    writeSync(this.fd, encodeHeader(startEpochMs));
    this.lastEventMonotonicNs = this.clockFn();
    this.timer = setInterval(() => this.flush(), FLUSH_INTERVAL_MS);
  }

  recordEvent(event: RawKeyEvent): void {
    if (this.fd === null) {
      throw new Error('SessionWriter has not been started or has been stopped');
    }
    const record: KeyEventRecord = { ...event, deltaMs: this.consumeDeltaMs() };
    this.buffer.push(encodeEvent(record));
    if (this.buffer.length >= FLUSH_EVENT_COUNT) {
      this.flush();
    }
  }

  recordContext(context: WindowContext): void {
    if (this.fd === null) {
      throw new Error('SessionWriter has not been started or has been stopped');
    }
    this.buffer.push(encodeContextRecord({ ...context, deltaMs: this.consumeDeltaMs() }));
    if (this.buffer.length >= FLUSH_EVENT_COUNT) {
      this.flush();
    }
  }

  private consumeDeltaMs(): number {
    const nowNs = this.clockFn();
    const deltaMs = Math.floor(Number(nowNs - this.lastEventMonotonicNs) / 1_000_000);
    this.lastEventMonotonicNs = nowNs;
    return deltaMs;
  }

  flush(): void {
    if (this.fd === null || this.buffer.length === 0) {
      return;
    }
    writeSync(this.fd, Buffer.concat(this.buffer));
    this.buffer = [];
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.flush();
    if (this.fd !== null) {
      closeSync(this.fd);
      this.fd = null;
    }
  }

  getFilePath(): string {
    if (this.filePath === null) {
      throw new Error('SessionWriter has not been started');
    }
    return this.filePath;
  }
}
