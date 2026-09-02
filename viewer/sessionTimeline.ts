import { readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { decodeHeader, decodeRecord, HEADER_LENGTH } from '../src/binaryFormat';
import { UNKNOWN_CONTEXT } from '../src/activeWindow';
import { listSessionFiles } from './aggregateViewer';
import { programDisplayName, programFoldKey } from './programName';

// How many columns the activity strip on a file row is drawn with. Fixed rather
// than time-based so every row's strip is the same width regardless of whether
// the file covers four minutes or twenty-three hours — the strip shows a file's
// *shape*, and the header next to it carries the absolute duration.
export const ACTIVITY_BUCKETS = 120;

// One stretch of time during which a single window was in the foreground —
// i.e. exactly one context record in the .klog, plus the key events that
// followed it before the next one.
export interface ContextSpan {
  startMs: number;
  // The last record belonging to this span, which is startMs when the window
  // was focused without a key being pressed. Deliberately NOT the next span's
  // start: the whole point of tracking it is that the difference between one
  // span's last record and the next span's first is exactly the stretch during
  // which the .klog recorded nothing at all — an idle gap.
  endMs: number;
  // Display name (".exe" stripped), matching how the Programs tab labels the
  // same process.
  process: string;
  title: string;
  // 'down' events that are not OS auto-repeat — the same definition of "a key
  // press" that computeFileContribution uses, so the two tabs agree.
  keyPresses: number;
  repeats: number;
}

export interface ReadableSessionFile {
  kind: 'ok';
  fileName: string;
  fileBytes: number;
  // v1 files predate context capture entirely; surfacing this explains why such
  // a file shows a single "Unknown" span.
  formatVersion: number;
  startEpochMs: number;
  endEpochMs: number;
  totalRecords: number;
  keyPresses: number;
  repeats: number;
  keyUps: number;
  contextSwitches: number;
  distinctPrograms: number;
  foldKeys: string[];
  spans: ContextSpan[];
  emptySpans: number;
  activity: number[];
}

export interface UnreadableSessionFile {
  kind: 'unreadable';
  fileName: string;
  fileBytes: number;
  reason: string;
}

export type SessionFile = ReadableSessionFile | UnreadableSessionFile;

function fileSize(filePath: string): number {
  try {
    return statSync(filePath).size;
  } catch {
    return 0;
  }
}

// Deliberately not built on readSessionFile: that reader folds context records
// into each event's `context` and then discards them, which erases every window
// the user passed through without typing — 78% of the records in a real capture,
// and precisely what this tab exists to show. It also drops the header version.
// Both readers share the same decodeRecord primitive, so the wire format still
// has exactly one definition.
export function readSessionTimeline(filePath: string): SessionFile {
  const fileName = basename(filePath);
  const fileBytes = fileSize(filePath);
  let buf: Buffer;
  let header: ReturnType<typeof decodeHeader>;
  try {
    buf = readFileSync(filePath);
    header = decodeHeader(buf.subarray(0, HEADER_LENGTH));
  } catch (err) {
    // A zero-length file, a stray non-.klog, or one deleted mid-read. The
    // aggregate pipeline skips these silently; a file viewer shows them,
    // because "this file on disk is unreadable" is itself what the user came
    // to find out.
    return { kind: 'unreadable', fileName, fileBytes, reason: (err as Error).message };
  }

  const spans: ContextSpan[] = [];
  const foldKeys = new Set<string>();
  let offset = HEADER_LENGTH;
  let cumulativeMs = 0;
  let totalRecords = 0;
  let keyPresses = 0;
  let repeats = 0;
  let keyUps = 0;
  let contextSwitches = 0;
  // Key presses keyed on absolute ms, bucketed only once the file's full span
  // is known — the last record's time is what sets the strip's right edge.
  const pressTimes: number[] = [];
  let current: ContextSpan | null = null;

  while (offset < buf.length) {
    let decoded: ReturnType<typeof decodeRecord>;
    try {
      decoded = decodeRecord(buf, offset);
    } catch (err) {
      // Same truncated-tail handling as sessionReader: a crash or power cut
      // mid-write must not discard the records decoded before it.
      if (err instanceof RangeError) {
        break;
      }
      throw err;
    }
    cumulativeMs += decoded.record.deltaMs;
    const absoluteMs = header.startEpochMs + cumulativeMs;
    totalRecords += 1;
    offset += decoded.bytesRead;

    if (decoded.kind === 'context') {
      contextSwitches += 1;
      current = {
        startMs: absoluteMs,
        endMs: absoluteMs,
        process: programDisplayName(decoded.record.process),
        title: decoded.record.title,
        keyPresses: 0,
        repeats: 0,
      };
      foldKeys.add(programFoldKey(decoded.record.process));
      spans.push(current);
      continue;
    }

    if (current === null) {
      // A key event before any context record — every event in a v1 file, and
      // the first few of a v2 file written before the window poller reported.
      current = {
        startMs: absoluteMs,
        endMs: absoluteMs,
        process: programDisplayName(UNKNOWN_CONTEXT.process),
        title: UNKNOWN_CONTEXT.title,
        keyPresses: 0,
        repeats: 0,
      };
      foldKeys.add(programFoldKey(UNKNOWN_CONTEXT.process));
      spans.push(current);
    }

    if (decoded.record.eventType === 'up') {
      keyUps += 1;
    } else if (decoded.record.isRepeat) {
      repeats += 1;
      current.repeats += 1;
    } else {
      keyPresses += 1;
      current.keyPresses += 1;
      pressTimes.push(absoluteMs);
    }
    current.endMs = absoluteMs;
  }

  const endEpochMs = header.startEpochMs + cumulativeMs;
  return {
    kind: 'ok',
    fileName,
    fileBytes,
    formatVersion: header.version,
    startEpochMs: header.startEpochMs,
    endEpochMs,
    totalRecords,
    keyPresses,
    repeats,
    keyUps,
    contextSwitches,
    distinctPrograms: foldKeys.size,
    foldKeys: [...foldKeys],
    spans,
    emptySpans: spans.reduce((count, span) => count + (span.keyPresses === 0 ? 1 : 0), 0),
    activity: bucketActivity(pressTimes, header.startEpochMs, endEpochMs),
  };
}

// A histogram of the file's own key events across its own span. Every press
// lands in exactly one bucket, so the buckets always sum back to keyPresses.
function bucketActivity(pressTimes: number[], startMs: number, endMs: number): number[] {
  const buckets = new Array<number>(ACTIVITY_BUCKETS).fill(0);
  const span = endMs - startMs;
  for (const time of pressTimes) {
    // A file whose events all share one timestamp has zero span; everything
    // belongs in the first bucket rather than dividing by zero.
    const fraction = span > 0 ? (time - startMs) / span : 0;
    const index = Math.min(ACTIVITY_BUCKETS - 1, Math.floor(fraction * ACTIVITY_BUCKETS));
    buckets[index] += 1;
  }
  return buckets;
}

// Newest first: listSessionFiles sorts ascending, and the ISO-like capture
// filenames sort chronologically, so reversing is enough.
export function readSessionTimelines(sessionsDir: string): SessionFile[] {
  return listSessionFiles(sessionsDir).reverse().map(readSessionTimeline);
}
