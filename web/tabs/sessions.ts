import type { ReadableSessionFile, SessionFile } from '../../viewer/sessionTimeline';
import { escapeXml, renderCheckbox, renderEmptyMessage } from '../html';
import { IconSheet, type ProgramIcons } from '../programIcons';

// The Sessions tab shows the .klog files themselves. Every number here comes
// straight out of a file's own records: no words, no scores.

// Two spans further apart than this get an explicit idle marker between them.
// This is formatting of a raw deltaMs the file already contains, not a metric.
const IDLE_GAP_MS = 15 * 60 * 1000;
const STRIP_WIDTH = 360;
const STRIP_HEIGHT = 22;
// Every window log on the page, in total. A capture records roughly 400 window
// switches a day, so without a ceiling this panel grows without bound as the
// history does. Files are laid out newest first and spend the budget in that
// order, so it is always the oldest captures that lose their expanded log —
// their header row, activity strip and figures still render in full.
export const SPAN_BUDGET = 5000;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(ms: number): string {
  const totalMinutes = Math.round(ms / 60000);
  if (totalMinutes < 1) return `${Math.round(ms / 1000)}s`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function formatDay(ms: number): string {
  return new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' });
}

function dayKey(ms: number): string {
  return new Date(ms).toDateString();
}

// "22:51 -> 13:12" on a 22-hour file reads as though it ended before it
// started; the suffix says which day the end time is actually on.
function formatSpanRange(startMs: number, endMs: number): string {
  const range = `${formatClock(startMs)} &rarr; ${formatClock(endMs)}`;
  const days = Math.round(
    (new Date(endMs).setHours(0, 0, 0, 0) - new Date(startMs).setHours(0, 0, 0, 0)) / (24 * 60 * 60 * 1000),
  );
  return days > 0 ? `${range} +${days}d` : range;
}

// The file's own key events bucketed across its own span. Bars are sqrt-scaled
// so a 12-press bucket stays visible beside a 400-press one — the point is
// where the file was busy and where it was idle, not the exact ratio.
function renderActivityStrip(file: ReadableSessionFile): string {
  const max = file.activity.reduce((m, n) => Math.max(m, n), 0);
  if (max === 0) {
    return `<span class="activity-strip activity-strip-empty">no keystrokes captured</span>`;
  }
  const slot = STRIP_WIDTH / file.activity.length;
  const bars = file.activity
    .map((count, index) => {
      if (count === 0) return '';
      const height = Math.max(1.5, Math.sqrt(count / max) * STRIP_HEIGHT);
      const x = (index * slot).toFixed(2);
      return `<rect x="${x}" y="${(STRIP_HEIGHT - height).toFixed(2)}" width="${Math.max(1, slot - 0.4).toFixed(2)}" height="${height.toFixed(2)}" />`;
    })
    .join('');
  return `<svg class="activity-strip" width="${STRIP_WIDTH}" height="${STRIP_HEIGHT}" viewBox="0 0 ${STRIP_WIDTH} ${STRIP_HEIGHT}" preserveAspectRatio="none" role="img" aria-label="Keystrokes over the file's span"><g class="activity-bars">${bars}</g></svg>`;
}

// The chronological log: one row per context record, with day dividers and
// idle markers interleaved so a file spanning 22 hours still reads in order.
function renderSpanRows(file: ReadableSessionFile, sheet: IconSheet, budget: number): string {
  const rows: string[] = [];
  let previousDay = '';
  let previousEnd: number | null = null;
  // Spans run oldest-first within a file, so the tail is the most recent
  // activity — that is the half worth keeping when the budget bites, and the
  // marker below sits at the top where the dropped ones would have been.
  const omitted = Math.max(0, file.spans.length - budget);
  const shown = file.spans.slice(omitted);
  if (omitted > 0) {
    rows.push(`<li class="session-idle">${omitted.toLocaleString()} earlier windows not shown</li>`);
  }

  for (const span of shown) {
    const day = dayKey(span.startMs);
    if (day !== previousDay) {
      rows.push(`<li class="session-day">${escapeXml(formatDay(span.startMs))}</li>`);
      previousDay = day;
    } else if (previousEnd !== null && span.startMs - previousEnd > IDLE_GAP_MS) {
      rows.push(`<li class="session-idle">idle ${escapeXml(formatDuration(span.startMs - previousEnd))}</li>`);
    }
    // Every span is always rendered, empty or not; the toggle only hides them
    // with CSS, so nothing is ever lost from the log.
    rows.push(`
        <li class="session-span" data-keys="${span.keyPresses}">
          <span class="span-time">${escapeXml(formatClock(span.startMs))}</span>
          ${sheet.render(span.process)}
          <span class="span-process">${escapeXml(span.process)}</span>
          <span class="span-title">${escapeXml(span.title) || '&mdash;'}</span>
          <span class="span-keys">${span.keyPresses.toLocaleString()}</span>
        </li>`);
    previousEnd = span.endMs;
  }
  return rows.join('');
}

function renderSessionBody(file: ReadableSessionFile, sheet: IconSheet, budget: number): string {
  if (file.spans.length === 0) {
    return `<p class="session-note">This file holds nothing but a header. The capture stopped before it recorded anything.</p>`;
  }
  if (budget <= 0) {
    return `<p class="session-note">${file.contextSwitches.toLocaleString()} window switches recorded. The log is omitted here to keep the page small. Newer captures still show theirs.</p>`;
  }
  return `
      <ul class="session-spans hide-empty">${renderSpanRows(file, sheet, budget)}</ul>
      <div class="session-footer">
        ${renderCheckbox('hide-empty-spans-checkbox', 'Hide windows with no keystrokes', { checked: true })}
        <span class="session-footer-count">${file.contextSwitches.toLocaleString()} window switches, ${file.emptySpans.toLocaleString()} of them with no keystrokes. ${file.totalRecords.toLocaleString()} records in the file, format v${file.formatVersion}.</span>
      </div>`;
}

function renderSessionFigure(label: string, value: string): string {
  return `<span class="session-figure"><span class="stat-label">${label}</span><span class="stat-value">${value}</span></span>`;
}

function renderSessionRow(file: SessionFile, sheet: IconSheet, budget: number): string {
  if (file.kind === 'unreadable') {
    return `
    <li class="session-file session-file-unreadable">
      <div class="session-head">
        <span class="session-when">
          <span class="session-date">Unreadable</span>
          <span class="session-name">${escapeXml(file.fileName)}</span>
        </span>
        <span class="activity-strip activity-strip-empty">${escapeXml(file.reason)}</span>
        <span class="session-figures">${renderSessionFigure('Size', formatBytes(file.fileBytes))}</span>
      </div>
    </li>`;
  }
  const span = file.endEpochMs - file.startEpochMs;
  return `
    <li class="session-file">
      <details class="session-details">
        <summary class="session-head">
          <span class="session-when">
            <span class="session-date">${escapeXml(formatDay(file.startEpochMs))}</span>
            <span class="session-range">${formatSpanRange(file.startEpochMs, file.endEpochMs)}</span>
            <span class="session-name">${escapeXml(file.fileName)}</span>
          </span>
          ${renderActivityStrip(file)}
          <span class="session-figures">
            ${renderSessionFigure('Span', formatDuration(span))}
            ${renderSessionFigure('Key presses', file.keyPresses.toLocaleString())}
            ${renderSessionFigure('Programs', String(file.distinctPrograms))}
            ${renderSessionFigure('Size', formatBytes(file.fileBytes))}
          </span>
        </summary>
        ${renderSessionBody(file, sheet, budget)}
      </details>
    </li>`;
}

export function renderSessionsTab(files: SessionFile[], icons: ProgramIcons): string {
  if (files.length === 0) {
    return renderEmptyMessage(
      `No capture files yet. Run <span class="session-name">npm start</span> on Windows and they will show up here.`,
    );
  }
  const sheet = new IconSheet(icons);
  const readable = files.filter((file): file is ReadableSessionFile => file.kind === 'ok');
  const totalBytes = files.reduce((sum, file) => sum + file.fileBytes, 0);
  const totalKeys = readable.reduce((sum, file) => sum + file.keyPresses, 0);
  // Spent newest-first, so a long history costs the oldest files their log
  // rather than truncating every file a little.
  let budget = SPAN_BUDGET;
  const rows = files
    .map((file) => {
      const row = renderSessionRow(file, sheet, budget);
      if (file.kind === 'ok') {
        budget = Math.max(0, budget - file.spans.length);
      }
      return row;
    })
    .join('');
  return `
    <div class="sessions-summary">
      ${files.length.toLocaleString()} capture ${files.length === 1 ? 'file' : 'files'},
      ${formatBytes(totalBytes)} on disk,
      ${totalKeys.toLocaleString()} key presses
    </div>
    <ul class="session-list">${rows}</ul>
    ${sheet.styleTag()}`;
}
