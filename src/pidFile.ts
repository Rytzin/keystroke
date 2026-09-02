import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';

export interface PidClaim {
  claimed: boolean;
  // The PID already capturing, when the claim was refused.
  runningPid?: number;
}

// True if a process with this id currently exists. Signal 0 sends nothing — it
// only performs the permission/existence check. EPERM means the process exists
// but belongs to another user, which still counts as running.
export function isProcessRunning(pid: number, kill: (pid: number, signal: 0) => void = process.kill): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

// Takes ownership of the pid file, refusing if a live capture process already
// holds it. Without this check a second logger (the Startup shortcut plus a
// manual `npm start`, say) would install a second keyboard hook and record every
// keystroke twice, while overwriting the pid that stop-capture.ps1 reads — so
// the first process could never be stopped again.
//
// A pid file left behind by a crash names a process that no longer exists, and
// is reclaimed rather than treated as a lock.
export function claimPidFile(
  pidFilePath: string,
  ownPid: number = process.pid,
  isRunning: (pid: number) => boolean = isProcessRunning,
): PidClaim {
  if (existsSync(pidFilePath)) {
    let recorded = Number.NaN;
    try {
      recorded = Number(readFileSync(pidFilePath, 'utf8').trim());
    } catch {
      // Unreadable: treat as stale and reclaim below.
    }
    if (recorded !== ownPid && isRunning(recorded)) {
      return { claimed: false, runningPid: recorded };
    }
  }
  writeFileSync(pidFilePath, String(ownPid));
  return { claimed: true };
}

// Removes the pid file, but only while it still names this process — so a
// shutdown racing a newer instance cannot delete the newer one's claim.
export function releasePidFile(pidFilePath: string, ownPid: number = process.pid): void {
  try {
    if (Number(readFileSync(pidFilePath, 'utf8').trim()) !== ownPid) {
      return;
    }
    unlinkSync(pidFilePath);
  } catch {
    // Already removed, or never created — nothing to clean up.
  }
}
