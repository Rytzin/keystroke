import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readProgramPaths } from '../src/programPaths';
import { programFoldKey } from './programName';

export const ICONS_DIRNAME = 'icons';

// Marks a program we've already failed to extract an icon for, so a missing or
// uninstalled executable doesn't re-spawn PowerShell on every page render.
const NO_ICON_SUFFIX = '.none';

export type IconExtractor = (paths: Map<string, string>) => Map<string, Buffer>;

export function iconCacheDir(sessionsDir: string): string {
  return join(sessionsDir, ICONS_DIRNAME);
}

// Process names come from a Win32 basename and are normally already safe, but
// they end up in a filesystem path, so anything outside a conservative set is
// replaced rather than trusted — no name can escape the icons directory.
export function iconCacheKey(process: string): string {
  return process.replace(/[^A-Za-z0-9._-]/g, '_');
}

// One PowerShell process for every missing icon at once: the spawn dominates
// the cost, so batching turns N round trips into one. Emits a JSON object of
// name -> base64 PNG, skipping (rather than failing on) any exe it can't read.
const EXTRACT_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$out = @{}
$input | ForEach-Object {
  $pair = $_ -split '\\|', 2
  try {
    $icon = [System.Drawing.Icon]::ExtractAssociatedIcon($pair[1])
    $bmp = $icon.ToBitmap()
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $out[$pair[0]] = [Convert]::ToBase64String($ms.ToArray())
    $ms.Dispose(); $bmp.Dispose(); $icon.Dispose()
  } catch {}
}
$out | ConvertTo-Json -Compress
`;

// What actually decides whether icons can be extracted is whether PowerShell
// can be reached — not whether this is Windows. Under WSL2 the Windows
// filesystem is mounted and powershell.exe is on PATH, and the paths recorded
// in .program-paths.json are already Windows-style, so it understands them
// unchanged. Gating on process.platform meant the dashboard rendered every
// program as a letter tile whenever it was served from the WSL side of a
// dual checkout, even though extraction would have worked.
//
// Probed once per process and cached: `undefined` = not yet probed, `null` =
// no PowerShell here.
let powerShellCommand: string | null | undefined;

export function resolvePowerShellCommand(): string | null {
  if (powerShellCommand !== undefined) {
    return powerShellCommand;
  }
  if (process.platform === 'win32') {
    powerShellCommand = 'powershell.exe';
    return powerShellCommand;
  }
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'], {
      timeout: 20_000,
      stdio: 'ignore',
    });
    powerShellCommand = 'powershell.exe';
  } catch {
    powerShellCommand = null;
  }
  return powerShellCommand;
}

// Test seam: forget the cached probe result.
export function resetPowerShellProbe(): void {
  powerShellCommand = undefined;
}

export function extractIconsWithPowerShell(
  paths: Map<string, string>,
  powerShell: string | null = resolvePowerShellCommand(),
): Map<string, Buffer> {
  const icons = new Map<string, Buffer>();
  if (paths.size === 0) {
    return icons;
  }
  // Not "these exes have no icon" but "this machine cannot look" — the same
  // distinction the catch below draws. Returning an empty map here would make
  // resolveProgramIcons write a permanent .none marker for every program, so a
  // sessions directory that ever met a machine without PowerShell would keep
  // its icons hidden afterwards even on Windows. Throwing routes it into the
  // no-markers path instead.
  if (powerShell === null) {
    throw new Error(`Icon extraction needs PowerShell, which is not available on this machine (${process.platform})`);
  }
  try {
    const stdin = [...paths].map(([name, path]) => `${name}|${path}`).join('\n');
    const stdout = execFileSync(powerShell, ['-NoProfile', '-NonInteractive', '-Command', EXTRACT_SCRIPT], {
      input: stdin,
      encoding: 'utf8',
      timeout: 30_000,
      windowsHide: true,
    });
    const parsed: unknown = JSON.parse(stdout.trim() || '{}');
    if (typeof parsed !== 'object' || parsed === null) {
      // Also a batch-level failure, for the same reason as the catch below —
      // not evidence that any individual exe lacks an icon.
      throw new Error(`Icon extraction returned a non-object result: ${typeof parsed}`);
    }
    for (const [name, base64] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof base64 === 'string' && base64.length > 0) {
        icons.set(name, Buffer.from(base64, 'base64'));
      }
    }
  } catch (err) {
    // A batch-level failure (timeout, spawn failure, unparseable output) is NOT
    // the same as "these exes have no icon", and must not be reported as an
    // empty result: resolveProgramIcons writes a permanent .none marker for
    // every name the extractor omits, so swallowing this here would mark every
    // pending program icon-less forever. Throwing routes it into that
    // function's outer catch instead, which degrades to "no icons this render,
    // no markers written" — so a later render retries. Per-exe failures are
    // still skipped silently, inside EXTRACT_SCRIPT's own `catch {}`.
    throw new Error('Icon extraction batch failed', { cause: err });
  }
  return icons;
}

export function toDataUri(png: Buffer): string {
  return `data:image/png;base64,${png.toString('base64')}`;
}

// Paths are captured under the raw process name ("Opera.exe") while the
// dashboard works in folded display names ("opera"), so the map is folded once
// here and everything downstream — cache filenames included — speaks fold keys.
function pathsByFoldKey(sessionsDir: string): Map<string, string> {
  const folded = new Map<string, string>();
  for (const [rawName, path] of Object.entries(readProgramPaths(sessionsDir))) {
    folded.set(programFoldKey(rawName), path);
  }
  return folded;
}

// Takes and returns fold keys (see programFoldKey). Icons are decoration:
// every failure path here degrades to "no icon" rather than propagating, so
// the Programs tab renders regardless.
export function resolveProgramIcons(
  sessionsDir: string,
  foldKeys: string[],
  extractor: IconExtractor = extractIconsWithPowerShell,
): Map<string, string> {
  const icons = new Map<string, string>();
  try {
    const dir = iconCacheDir(sessionsDir);
    const cached = new Set(existsSync(dir) ? readdirSync(dir) : []);
    const missing = new Map<string, string>();
    let programPaths: Map<string, string> | null = null;

    for (const name of new Set(foldKeys)) {
      const key = iconCacheKey(name);
      if (cached.has(`${key}.png`)) {
        icons.set(name, toDataUri(readFileSync(join(dir, `${key}.png`))));
        continue;
      }
      if (cached.has(`${key}${NO_ICON_SUFFIX}`)) {
        continue;
      }
      // A program with no path yet is skipped *without* a marker: the path
      // arrives the next time the user switches to it, and the icon with it.
      programPaths ??= pathsByFoldKey(sessionsDir);
      const path = programPaths.get(name);
      if (path) {
        missing.set(name, path);
      }
    }

    if (missing.size === 0) {
      return icons;
    }

    const extracted = extractor(missing);
    mkdirSync(dir, { recursive: true });
    for (const name of missing.keys()) {
      const key = iconCacheKey(name);
      const png = extracted.get(name);
      if (png && png.length > 0) {
        writeFileSync(join(dir, `${key}.png`), png);
        icons.set(name, toDataUri(png));
      } else {
        writeFileSync(join(dir, `${key}${NO_ICON_SUFFIX}`), '');
      }
    }
  } catch {
    return icons;
  }
  return icons;
}
