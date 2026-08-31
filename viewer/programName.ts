// Display-only cleanup of the raw process names captured by
// normalizeProcessName (src/activeWindow.ts) — captured data always keeps
// its ".exe" suffix; only aggregation (folding) and display (stripping) use
// these.
export function programDisplayName(process: string): string {
  return /\.exe$/i.test(process) ? process.slice(0, -4) : process;
}

// The key used to fold case-variant duplicates ("Chrome.exe" / "chrome.exe")
// into a single program entry during aggregation.
export function programFoldKey(process: string): string {
  return programDisplayName(process).toLowerCase();
}
