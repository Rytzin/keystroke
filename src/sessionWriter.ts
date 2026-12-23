import { openSync, writeSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { encodeHeader, encodeEvent, encodeContextRecord, type KeyEventRecord } from './binaryFormat';
import type { WindowContext } from './activeWindow';

// A key event as the hook reports it. The writer adds the time.
export type RawKeyEvent = Omit<KeyEventRecord, 'deltaMs'>;

const FLUSH_EVENT_COUNT = 50;
const FLUSH_INTERVAL_MS = 1000;
const NS_PER_MS = 1_000_000n;

export class SessionWriter {
  private readonly directory: string;
  private readonly clockFn: () => bigint;
  private fd: number | null = null;
  private filePath: string | null = null;
  private buffer: Buffer[] = [];
  private lastRecordNs: bigint = 0n;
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
    this.lastRecordNs = this.clockFn();
    this.timer = setInterval(() => this.flush(), FLUSH_INTERVAL_MS);
  }

  recordEvent(event: RawKeyEvent): void {
    this.append(encodeEvent({ ...event, deltaMs: this.consumeDeltaMs() }));
  }

  recordContext(context: WindowContext): void {
    this.append(encodeContextRecord({ ...context, deltaMs: this.consumeDeltaMs() }));
  }

  private append(record: Buffer): void {
    if (this.fd === null) {
      throw new Error('SessionWriter has not been started or has been stopped');
    }
    this.buffer.push(record);
    if (this.buffer.length >= FLUSH_EVENT_COUNT) {
      this.flush();
    }
  }

  // Moves on by whole milliseconds only, so the part that was rounded off
  // counts towards the next record. Dropping it would make a session's clock
  // run slow by about half a millisecond for every record.
  private consumeDeltaMs(): number {
    const elapsedMs = (this.clockFn() - this.lastRecordNs) / NS_PER_MS;
    this.lastRecordNs += elapsedMs * NS_PER_MS;
    return Number(elapsedMs);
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
