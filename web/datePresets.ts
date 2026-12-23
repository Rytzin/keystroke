import { formatLocalDay } from '../viewer/dateRange';

export const RANGE_PRESETS = [
  { value: 'all', text: 'All time' },
  { value: 'today', text: 'Today' },
  { value: '7d', text: 'Last 7 days' },
  { value: '30d', text: 'Last 30 days' },
  { value: 'month', text: 'This month' },
] as const;

export type RangePreset = (typeof RANGE_PRESETS)[number]['value'];

// Days as YYYY-MM-DD, or '' for an open end.
export interface DayRange {
  from: string;
  to: string;
}

export function presetRange(preset: RangePreset, now: Date): DayRange {
  const today = formatLocalDay(now.getTime());
  const since = (day: number) =>
    formatLocalDay(new Date(now.getFullYear(), now.getMonth(), day).getTime());
  switch (preset) {
    case 'all':
      return { from: '', to: '' };
    case 'today':
      return { from: today, to: today };
    case '7d':
      return { from: since(now.getDate() - 6), to: today };
    case '30d':
      return { from: since(now.getDate() - 29), to: today };
    case 'month':
      return { from: since(1), to: today };
  }
}
