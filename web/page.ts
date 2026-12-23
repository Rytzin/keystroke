import type { AggregateSummary } from '../viewer/aggregateViewer';
import type { SessionFile } from '../viewer/sessionTimeline';
import type { PageAssets } from './assets';
import { escapeXml } from './html';
import type { ProgramIcons } from './programIcons';
import { renderGraphTab } from './tabs/graph';
import { type InsightsData, type RangeInfo, renderInsightsTab } from './tabs/insights';
import { renderProgramsTab } from './tabs/programs';
import { renderSessionsTab } from './tabs/sessions';
import { renderStruggleTab } from './tabs/struggle';
import { DEFAULT_THEME, renderThemeStyles, THEMES } from './themes';
import { renderWheel } from './wheel';

export interface DashboardData extends Pick<AggregateSummary, 'struggleWords' | 'wordGraphs' | 'byProgram'> {
  // The only tab the date range applies to.
  insights: InsightsData;
  range: RangeInfo;
  // Newest first.
  sessions: SessionFile[];
  programIcons: ProgramIcons;
}

interface Tab {
  name: string;
  render(data: DashboardData): string;
}

// In wheel order. The first is the one shown on load.
const TABS: Tab[] = [
  { name: 'Insights', render: (data) => renderInsightsTab(data.insights, data.range) },
  { name: 'Struggle', render: (data) => renderStruggleTab(data.struggleWords) },
  { name: 'Programs', render: (data) => renderProgramsTab(data.byProgram, data.programIcons) },
  { name: 'Sessions', render: (data) => renderSessionsTab(data.sessions, data.programIcons) },
  { name: 'Graph', render: (data) => renderGraphTab(data.wordGraphs) },
];

// Always marks the default as chosen: a choice saved in the browser is only
// known there, and client/theme.ts corrects the marks.
function renderThemePicker(): string {
  const dots = THEMES.map(
    (theme) =>
      `<button type="button" class="theme-dot" data-theme-button="${theme.id}" aria-pressed="${theme === DEFAULT_THEME}" aria-label="${theme.label}" title="${theme.label}" style="--swatch: ${theme.swatch}"></button>`,
  );
  return `<div class="theme-picker" role="group" aria-label="Colour theme">${dots.join('')}</div>`;
}

const { surface, primary } = DEFAULT_THEME.tokens;
const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="${surface}"/><rect x="11" y="6" width="10" height="20" fill="${primary}"/></svg>`;

export function renderDashboardPage(data: DashboardData, assets: PageAssets): string {
  const panels = TABS.map(
    (
      tab,
      index,
    ) => `<div class="tab-panel" data-tab="${escapeXml(tab.name)}"${index === 0 ? '' : ' style="display: none"'}>
    <h2 class="visually-hidden">${escapeXml(tab.name)}</h2>
    ${tab.render(data)}
  </div>`,
  );
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Keystroke Dashboard</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(FAVICON_SVG)}" />
<script>${assets.headScript}</script>
<style>
${renderThemeStyles()}
${assets.css}
</style>
</head>
<body>
  <header class="header-row">
    <h1 class="title">Keystroke</h1>
    ${renderThemePicker()}
  </header>
  <main>
  ${panels.join('\n  ')}
  </main>
  ${renderWheel(TABS.map((tab) => tab.name))}
  <script>${assets.script}</script>
</body>
</html>`;
}
