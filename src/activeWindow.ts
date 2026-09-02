import { win32 } from 'node:path';
import koffi from 'koffi';

// title is stored verbatim (truncated, not redacted) in .klog files — it can
// contain document names, page titles, or URLs from whatever window was
// focused. Session logs are local-only; no redaction is applied.
export interface WindowContext {
  process: string;
  title: string;
  // Full image path, kept only so a program's icon can be extracted later —
  // it is never written to the .klog. Absent whenever the process name could
  // not be resolved, and on every non-Windows platform.
  path?: string;
}

// The single definition of "we could not tell which window was focused".
// Exported because sessionReader stamps decoded events with the same value for
// files written before context capture existed — the two must not drift.
export const UNKNOWN_CONTEXT: WindowContext = { process: 'Unknown', title: '' };

// Two contexts are the same window if both the process and the title match: a
// title change within one app (a new tab, a different document) is a context
// change. Used by the capture poller to decide when to write a context record,
// and by word extraction to decide when a word can no longer continue.
export function contextsEqual(a: WindowContext, b: WindowContext): boolean {
  return a.process === b.process && a.title === b.title;
}
const MAX_TITLE_BYTES = 255;

// The image path always comes from QueryFullProcessImageNameW, i.e. always
// backslash-separated Windows-style — win32.basename is used explicitly
// (rather than the platform-generic basename) so this stays correct and
// testable when this module is loaded on a non-Windows host.
export function normalizeProcessName(imagePath: string): string {
  return win32.basename(imagePath);
}

export function trimNulTerminated(value: string): string {
  const nulIndex = value.indexOf('\0');
  return nulIndex === -1 ? value : value.slice(0, nulIndex);
}

// Truncates on a UTF-8 byte boundary rather than a JS string index, so a
// multi-byte character never gets split in half.
export function truncateTitle(title: string, maxBytes: number = MAX_TITLE_BYTES): string {
  const bytes = Buffer.from(title, 'utf8');
  if (bytes.length <= maxBytes) {
    return title;
  }
  let end = maxBytes;
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) {
    end -= 1;
  }
  return bytes.toString('utf8', 0, end);
}

type ForegroundWindowReader = () => WindowContext;

// Win32 BOOL is a 4-byte int, not C99 bool — using koffi's 1-byte 'bool'
// here would misalign the stack for stdcall, so BOOL-typed values are
// declared/read as int32_t and treated as a C truthiness check instead.
function loadWin32Reader(): ForegroundWindowReader | null {
  if (process.platform !== 'win32') {
    return null;
  }
  try {
    const user32 = koffi.load('user32.dll');
    const kernel32 = koffi.load('kernel32.dll');

    const getForegroundWindow = user32.func('void *__stdcall GetForegroundWindow()');
    const getWindowTextW = user32.func(
      'int __stdcall GetWindowTextW(void *hWnd, _Out_ char16_t *lpString, int nMaxCount)',
    );
    const getWindowThreadProcessId = user32.func(
      'uint32_t __stdcall GetWindowThreadProcessId(void *hWnd, _Out_ uint32_t *lpdwProcessId)',
    );
    const openProcess = kernel32.func(
      'void *__stdcall OpenProcess(uint32_t dwDesiredAccess, int32_t bInheritHandle, uint32_t dwProcessId)',
    );
    const queryFullProcessImageNameW = kernel32.func(
      'int32_t __stdcall QueryFullProcessImageNameW(void *hProcess, uint32_t dwFlags, _Out_ char16_t *lpExeName, _Inout_ uint32_t *lpdwSize)',
    );
    const closeHandle = kernel32.func('int32_t __stdcall CloseHandle(void *hObject)');

    const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
    const TITLE_BUFFER_CHARS = 512;
    const PATH_BUFFER_CHARS = 512;

    return function readForegroundWindow(): WindowContext {
      const hwnd = getForegroundWindow();
      if (!hwnd) {
        return UNKNOWN_CONTEXT;
      }

      const titleBuf = Buffer.alloc(TITLE_BUFFER_CHARS * 2);
      const titleLen = getWindowTextW(hwnd, titleBuf, TITLE_BUFFER_CHARS);
      const title = truncateTitle(trimNulTerminated(titleBuf.toString('utf16le', 0, Math.max(0, titleLen) * 2)));

      const pidOut = [0];
      getWindowThreadProcessId(hwnd, pidOut);
      const pid = pidOut[0];
      if (!pid) {
        return { process: 'Unknown', title };
      }

      const hProcess = openProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
      if (!hProcess) {
        return { process: 'Unknown', title };
      }
      try {
        const pathBuf = Buffer.alloc(PATH_BUFFER_CHARS * 2);
        const sizeOut = [PATH_BUFFER_CHARS];
        const ok = queryFullProcessImageNameW(hProcess, 0, pathBuf, sizeOut);
        if (!ok) {
          return { process: 'Unknown', title };
        }
        const imagePath = trimNulTerminated(pathBuf.toString('utf16le', 0, sizeOut[0] * 2));
        return { process: normalizeProcessName(imagePath), title, path: imagePath };
      } finally {
        closeHandle(hProcess);
      }
    };
  } catch {
    return null;
  }
}

const win32Reader = loadWin32Reader();

// Falls back to a synthetic "Unknown" context on any non-Windows platform,
// or if the native calls fail for any reason — the dashboard should never
// crash just because window context couldn't be read.
export function readForegroundWindow(): WindowContext {
  if (!win32Reader) {
    return UNKNOWN_CONTEXT;
  }
  try {
    return win32Reader();
  } catch {
    return UNKNOWN_CONTEXT;
  }
}
