import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

export const PROGRAM_PATHS_FILENAME = '.program-paths.json';

export type ProgramPaths = Record<string, string>;

// Deliberately a sidecar file rather than a field on the .klog context record:
// the paths are only ever needed to look up an icon, so keeping them out of
// the binary format avoids a FORMAT_VERSION bump (and the reader/aggregator/
// cache changes that come with it) and leaves existing sessions readable.
export function programPathsFile(sessionsDir: string): string {
  return join(sessionsDir, PROGRAM_PATHS_FILENAME);
}

// A hand-edited, truncated, or otherwise unparseable file must never take the
// capture process down — it just means we start collecting paths again.
export function readProgramPaths(sessionsDir: string): ProgramPaths {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(programPathsFile(sessionsDir), 'utf8'));
  } catch {
    return {};
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {};
  }
  const paths: ProgramPaths = {};
  for (const [name, path] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof path === 'string' && path.length > 0) {
      paths[name] = path;
    }
  }
  return paths;
}

export class ProgramPathStore {
  private readonly paths: ProgramPaths;

  constructor(private readonly sessionsDir: string) {
    this.paths = readProgramPaths(sessionsDir);
  }

  entries(): ProgramPaths {
    return { ...this.paths };
  }

  // Called from the context-change branch of the capture poller, so it must be
  // cheap and total: a program already in the map costs one property lookup,
  // and a failed write is swallowed rather than allowed to disturb capture.
  record(process: string, path: string | undefined): void {
    if (this.add(process, path)) {
      this.flush();
    }
  }

  // Batch form for the startup sweep, which offers every running process at
  // once — recording them one at a time would rewrite the whole file per
  // entry. Returns how many were actually new. Writes once, or not at all.
  recordMany(entries: Iterable<readonly [string, string | undefined]>): number {
    let added = 0;
    for (const [process, path] of entries) {
      if (this.add(process, path)) {
        added += 1;
      }
    }
    if (added > 0) {
      this.flush();
    }
    return added;
  }

  private add(process: string, path: string | undefined): boolean {
    if (!path || this.paths[process] !== undefined) {
      return false;
    }
    this.paths[process] = path;
    return true;
  }

  private flush(): void {
    try {
      writeFileSync(programPathsFile(this.sessionsDir), `${JSON.stringify(this.paths, null, 2)}\n`);
    } catch {
      // Keep the in-memory entries regardless — a later successful write picks them up.
    }
  }
}

// Get-Process reports a bare name ("opera") while capture keys on the image
// filename ("opera.exe"), so the two are reconciled here.
export interface RunningProgram {
  name: string;
  path: string;
}

export type RunningProgramLister = () => Promise<RunningProgram[]>;

export async function listRunningPrograms(): Promise<RunningProgram[]> {
  if (process.platform !== 'win32') {
    return [];
  }
  const { stdout } = await promisify(execFile)(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Get-Process | Where-Object Path | Select-Object -Property Name, Path -Unique | ConvertTo-Json -Compress',
    ],
    { encoding: 'utf8', timeout: 15_000, windowsHide: true },
  );
  const parsed: unknown = JSON.parse(stdout.trim() || '[]');
  // ConvertTo-Json emits a bare object, not an array, for a single process.
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  return rows.flatMap((row) => {
    const { Name, Path } = (row ?? {}) as { Name?: unknown; Path?: unknown };
    return typeof Name === 'string' && typeof Path === 'string' ? [{ name: Name, path: Path }] : [];
  });
}

// Run once when capture starts. Without it the path map only fills in as the
// user switches programs, so whatever is already running would have no icon.
// Asynchronous because key presses are timed when this thread handles them:
// waiting here for PowerShell would hold up every key typed meanwhile and then
// record them all as typed at once.
export async function backfillRunningPrograms(
  store: ProgramPathStore,
  lister: RunningProgramLister = listRunningPrograms,
): Promise<void> {
  try {
    const programs = await lister();
    store.recordMany(programs.map(({ name, path }) => [/\.exe$/i.test(name) ? name : `${name}.exe`, path] as const));
  } catch {
    // Icons are decoration; a failed backfill must never stop capture.
  }
}
