import type { ProgramBreakdown } from '../../viewer/aggregateViewer';
import { escapeXml, renderEmptyMessage, renderSegmented } from '../html';
import { renderProgramIcon, type ProgramIcons } from '../programIcons';

const SORT_OPTIONS = [
  { value: 'used', text: 'Most used' },
  { value: 'recent', text: 'Recently used' },
];

function renderProgramRow(program: ProgramBreakdown, rank: number, distinct: number, orderUsed: number, orderRecent: number, icons: ProgramIcons): string {
  const topWordsText = program.topWords.map((w) => w.word).join(', ');
  const name = escapeXml(program.process);
  return `
    <li class="program-row" tabindex="0"
        data-order-used="${orderUsed}" data-order-recent="${orderRecent}"
        data-name="${name}" data-count="${program.keyPresses}" data-rank="${rank}" data-distinct="${distinct}"
        data-words="${program.words}" data-top-words="${escapeXml(topWordsText)}">
      ${renderProgramIcon(program.process, icons)}
      <span class="program-name">${name}</span>
      <span class="program-stats">
        <span class="program-stat"><span class="stat-label">Key presses</span><span class="stat-value">${program.keyPresses.toLocaleString()}</span></span>
        <span class="program-stat"><span class="stat-label">Rank</span><span class="stat-value">#${rank} of ${distinct}</span></span>
        <span class="program-stat"><span class="stat-label">Words</span><span class="stat-value">${program.words.toLocaleString()}</span></span>
        <span class="program-stat program-stat-wide"><span class="stat-label">Top words</span><span class="stat-value">${escapeXml(topWordsText) || '&mdash;'}</span></span>
      </span>
    </li>`;
}

export function renderProgramsTab(programs: ProgramBreakdown[], icons: ProgramIcons): string {
  if (programs.length === 0) {
    return renderEmptyMessage('Not enough program data yet. The apps you type in will show up here.');
  }
  const distinct = programs.length;
  const totalKeyPresses = programs.reduce((sum, p) => sum + p.keyPresses, 0);
  // programs is already sorted by keyPresses desc (mergeContributions);
  // recency order is computed here, once, and stamped onto each row as a
  // data attribute, so switching modes on the client is a reseat of
  // existing nodes — never a re-render or refetch.
  const recentOrder = new Map(
    [...programs]
      .sort((a, b) => b.lastUsedMs - a.lastUsedMs)
      .map((p, index) => [p.process, index + 1]),
  );
  const rows = programs
    .map((program, index) =>
      renderProgramRow(
        program,
        index + 1,
        distinct,
        index + 1,
        recentOrder.get(program.process) ?? index + 1,
        icons,
      ),
    )
    .join('');
  return `
    <div class="programs-controls">
      ${renderSegmented('Sort programs', 'data-sort-button', SORT_OPTIONS, 'used')}
    </div>
    <ul class="program-list" data-sort="used" data-total="${totalKeyPresses}" data-distinct="${distinct}">
      ${rows}
    </ul>`;
}
