// A date range narrows the dashboard to sessions whose startEpochMs falls
// within [fromMs, toMs] (inclusive both ends). Either bound can be open
// (null), and "All time" is the range with both bounds open.
export interface DateRange {
  fromMs: number | null;
  toMs: number | null;
}

export const ALL_TIME: DateRange = { fromMs: null, toMs: null };

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// Parses a YYYY-MM-DD string as local midnight. Any other shape, or a string
// that shape-matches but names an invalid calendar date (Date silently rolls
// those over, e.g. 2026-02-30 becomes March), is rejected rather than
// producing a plausible-looking wrong date.
function parseLocalDay(value: string): Date | null {
  if (!DAY_PATTERN.test(value)) {
    return null;
  }
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

// The millisecond before the next local midnight. Not "plus 24 hours": a day is
// 23 or 25 hours long when daylight saving changes.
function endOfDay(day: Date): number {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime() - 1;
}

// Reads `from`/`to` query params as local calendar days: `from` becomes that
// day's start, `to` becomes that day's end (23:59:59.999), so a range naming
// the same day both ways still includes every session that started that day.
// A missing or unparseable param leaves that bound open rather than falling
// back to some default — the caller decides what "no range" means.
export function parseDateRange(params: URLSearchParams): DateRange {
  const fromParam = params.get('from');
  const toParam = params.get('to');

  const fromDate = fromParam !== null ? parseLocalDay(fromParam) : null;
  const toDate = toParam !== null ? parseLocalDay(toParam) : null;

  return {
    fromMs: fromDate !== null ? fromDate.getTime() : null,
    toMs: toDate !== null ? endOfDay(toDate) : null,
  };
}

export function isInRange(startEpochMs: number, range: DateRange): boolean {
  if (range.fromMs !== null && startEpochMs < range.fromMs) {
    return false;
  }
  if (range.toMs !== null && startEpochMs > range.toMs) {
    return false;
  }
  return true;
}

export function isAllTime(range: DateRange): boolean {
  return range.fromMs === null && range.toMs === null;
}

// YYYY-MM-DD in the server's local timezone — the same convention
// parseDateRange reads and web/page.ts's formatDay uses for the Sessions tab,
// so a date typed into the range control names the same day everywhere on
// the page.
export function formatLocalDay(epochMs: number): string {
  const date = new Date(epochMs);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
