import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderDashboardPage, SPAN_BUDGET, type DashboardData, type DatasetTotals } from '../web/page';
import { PROGRAM_LIST_SCRIPT, GRAPH_HOVER_SCRIPT } from '../web/pageScript';
import { ACTIVITY_BUCKETS, type ContextSpan, type ReadableSessionFile, type SessionFile } from '../viewer/sessionTimeline';
import type { HubGraph } from '../viewer/wordGraph';

const ZERO_TOTALS: DatasetTotals = { total: 0, distinct: 0 };

// Named so a test that overrides `totals` can spread this and set only the
// dataset it cares about — the nested object isn't covered by the
// Partial<DashboardData> spread below, so it has to be complete every time.
const ZERO_ALL_TOTALS: DashboardData['totals'] = {
  words: ZERO_TOTALS,
  wordsNoStopWords: ZERO_TOTALS,
  wordsNoSingleLetters: ZERO_TOTALS,
  wordsNoStopWordsNoSingleLetters: ZERO_TOTALS,
  characters: ZERO_TOTALS,
  charactersNoSpace: ZERO_TOTALS,
};

// Absorbs the `totals` field (and any future DashboardData additions) so
// individual tests only specify what they actually care about.
function dashboardData(overrides: Partial<DashboardData>): DashboardData {
  return {
    topWords: [],
    topWordsNoStopWords: [],
    topWordsNoSingleLetters: [],
    topWordsNoStopWordsNoSingleLetters: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
    struggleWordsNoSingleLetters: [],
    wordGraph: { hubs: [], links: [] },
    wordGraphNoStopWords: { hubs: [], links: [] },
    wordGraphNoSingleLetters: { hubs: [], links: [] },
    wordGraphNoStopWordsNoSingleLetters: { hubs: [], links: [] },
    byProgram: [],
    totals: ZERO_ALL_TOTALS,
    ...overrides,
  };
}

// Extracts one <g class="chart-scene" data-scene="..."> element from
// rendered HTML. Non-greedy up to the next data-scene= or the closing
// </svg> — NOT up to the first </g>, since bar-groups now nest a </g>
// inside every scene.
function scene(html: string, id: string): string {
  return html.match(new RegExp(`data-scene="${id}"[\\s\\S]*?(?=data-scene=|</svg>)`))?.[0] ?? '';
}

test('renderDashboardPage renders a complete HTML document with the title and one bar per word', () => {
  const html = renderDashboardPage(
    dashboardData({
      topWords: [
        { word: 'the', count: 800 },
        { word: 'or', count: 400 },
        { word: 'and', count: 300 },
      ],
    }),
  );

  assert.match(html, /<!DOCTYPE html>/i);
  assert.match(html, /<svg/);
  assert.match(html, /Keystroke/);
  assert.match(html, />Insights</);

  const words10Scene = scene(html, 'words-10');
  const rectCount = (words10Scene.match(/<rect class="bar"/g) ?? []).length;
  assert.equal(rectCount, 3);

  assert.match(words10Scene, />the</);
  assert.match(words10Scene, />or</);
  assert.match(words10Scene, />and</);
});

test('renderDashboardPage escapes special characters in word labels', () => {
  const html = renderDashboardPage(dashboardData({ topWords: [{ word: '<script>&"', count: 5 }] }));
  assert.match(html, /&lt;script&gt;&amp;&quot;/);
  assert.equal(html.includes('<script>&"'), false);
});

test('renderDashboardPage handles an empty word list without throwing', () => {
  const html = renderDashboardPage(dashboardData({}));
  assert.match(html, /<!DOCTYPE html>/i);
  const rectCount = (html.match(/<rect class="bar"/g) ?? []).length;
  assert.equal(rectCount, 0);
});

test('renderDashboardPage renders separate 10/25/50 scenes per dataset, slicing from the given data', () => {
  const topWords = Array.from({ length: 15 }, (_, i) => ({ word: `word${i}`, count: 100 - i }));
  const html = renderDashboardPage(dashboardData({ topWords }));

  const countBars = (sceneId: string): number => {
    const s = scene(html, sceneId);
    return (s.match(/<rect class="bar"/g) ?? []).length;
  };

  assert.equal(countBars('words-10'), 10);
  assert.equal(countBars('words-25'), 15);
  assert.equal(countBars('words-50'), 15);
});

test('renderDashboardPage shows word labels on the 10-item scene but hides them (not omits them) once a scene has enough bars to narrow the slots', () => {
  const topWords = Array.from({ length: 30 }, (_, i) => ({ word: `word${i}`, count: 100 - i }));
  const html = renderDashboardPage(dashboardData({ topWords }));

  const scene10 = scene(html, 'words-10');
  assert.match(scene10, /class="word-label"[^>]*style="display: block"[^>]*>word0</);

  // At 25/50 bars the label markup is still emitted (so client-side zoom can
  // reveal it again once the visible window narrows) but hidden by default.
  const scene25 = scene(html, 'words-25');
  assert.match(scene25, /class="word-label"[^>]*style="display: none"[^>]*>word0</);
  assert.match(scene25, /data-word="word0"[^>]*data-count="100"/);

  const scene50 = scene(html, 'words-50');
  assert.match(scene50, /class="word-label"[^>]*style="display: none"[^>]*>word0</);
});

test('renderDashboardPage wraps each scene\'s gridlines in their own group so client-side zoom can rebuild them', () => {
  const html = renderDashboardPage(dashboardData({ topWords: [{ word: 'the', count: 10 }] }));
  const words10Scene = scene(html, 'words-10');
  assert.match(words10Scene, /<g class="gridlines">[\s\S]*<line class="gridline"[\s\S]*<\/g>/);
});

test('renderDashboardPage wraps bars in a clipped group, separate from an unclipped labels group', () => {
  const html = renderDashboardPage(
    dashboardData({ topWords: [{ word: 'the', count: 800 }, { word: 'or', count: 400 }] }),
  );
  const words10Scene = scene(html, 'words-10');
  assert.match(words10Scene, /<g class="bars" clip-path="url\(#insights-plot-clip\)">[\s\S]*<g class="bar-group"/);
  assert.match(words10Scene, /<\/g><g class="labels">[\s\S]*class="word-label"/);
  assert.match(html, /<clipPath id="insights-plot-clip">/);
});

test('renderDashboardPage gives the Struggle chart its own clip id, distinct from Insights', () => {
  const html = renderDashboardPage(
    dashboardData({
      struggleWords: [{ word: 'necessary', occurrences: 4, medianDeltaMs: 412, avgBackspaces: 2.5, score: 87 }],
    }),
  );
  assert.match(html, /<clipPath id="struggle-plot-clip">/);
  const struggleScene = html.match(/data-tab="Struggle"[\s\S]*?(?=data-tab="Sessions")/)?.[0] ?? '';
  assert.match(struggleScene, /<g class="bars" clip-path="url\(#struggle-plot-clip\)">/);
  assert.doesNotMatch(struggleScene, /insights-plot-clip/);
});

test('renderDashboardPage renders a zoom-status hint on the Insights chart and, when it has data, the Struggle chart', () => {
  const withStruggle = renderDashboardPage(
    dashboardData({
      topWords: [{ word: 'the', count: 10 }],
      struggleWords: [{ word: 'necessary', occurrences: 4, medianDeltaMs: 412, avgBackspaces: 2.5, score: 87 }],
    }),
  );
  const insightsPanel = withStruggle.match(/data-tab="Insights"[\s\S]*?(?=data-tab="Struggle")/)?.[0] ?? '';
  assert.match(insightsPanel, /<div class="zoom-status">Scroll to zoom/);
  const strugglePanel = withStruggle.match(/data-tab="Struggle"[\s\S]*?(?=data-tab="Sessions")/)?.[0] ?? '';
  assert.match(strugglePanel, /<div class="zoom-status">Scroll to zoom/);

  const emptyStruggle = renderDashboardPage(dashboardData({}));
  const emptyStrugglePanel = emptyStruggle.match(/data-tab="Struggle"[\s\S]*?(?=data-tab="Sessions")/)?.[0] ?? '';
  assert.doesNotMatch(emptyStrugglePanel, /class="zoom-status"/);
});

test('renderDashboardPage gives both chart svgs a tabindex so keyboard zoom controls can focus them', () => {
  const html = renderDashboardPage(
    dashboardData({
      topWords: [{ word: 'the', count: 10 }],
      struggleWords: [{ word: 'necessary', occurrences: 4, medianDeltaMs: 412, avgBackspaces: 2.5, score: 87 }],
    }),
  );
  const chartSvgCount = (html.match(/<svg class="chart-svg" tabindex="0"/g) ?? []).length;
  assert.equal(chartSvgCount, 2);
});

test('renderDashboardPage renders a Top: 10/25/50 segmented control, defaulting to 10', () => {
  const html = renderDashboardPage(dashboardData({ topWords: [{ word: 'the', count: 10 }] }));
  assert.match(html, /data-topn-button="10"/);
  assert.match(html, /data-topn-button="25"/);
  assert.match(html, /data-topn-button="50"/);
  const activeButton = html.match(/<button[^>]*data-topn-button="10"[^>]*>/)?.[0] ?? '';
  assert.match(activeButton, /class="segment active"/);
});

test('renderDashboardPage renders the Words/Characters toggle and a "hide space" option', () => {
  const html = renderDashboardPage(
    dashboardData({
      topWords: [{ word: 'the', count: 10 }],
      topCharacters: [{ word: 'Space', count: 50 }],
    }),
  );
  assert.match(html, /class="chart-controls"/);
  assert.match(html, /data-mode-button="words"/);
  assert.match(html, /data-mode-button="characters"/);
  assert.match(html, /class="hide-space-checkbox"/);
});

test('renderDashboardPage renders a "hide stop words" option that only shows in Words mode', () => {
  const html = renderDashboardPage(dashboardData({ topWords: [{ word: 'the', count: 10 }] }));
  assert.match(html, /class="hide-stopwords-checkbox"/);
  assert.match(html, /chart-controls\[data-mode='characters'\] \.hide-stopwords-toggle/);
});

test('renderDashboardPage renders topWordsNoStopWords as its own chart scene, separate from topWords', () => {
  const html = renderDashboardPage(
    dashboardData({
      topWords: [
        { word: 'the', count: 50 },
        { word: 'hi', count: 10 },
      ],
      topWordsNoStopWords: [{ word: 'hi', count: 10 }],
    }),
  );

  const wordsScene = scene(html, 'words-10');
  const noStopwordsScene = scene(html, 'words-no-stopwords-10');

  assert.match(wordsScene, />the</);
  assert.match(wordsScene, />hi</);
  assert.doesNotMatch(noStopwordsScene, />the</);
  assert.match(noStopwordsScene, />hi</);
});

test('renderDashboardPage renders words, characters, and characters-no-space as separate chart scenes', () => {
  const html = renderDashboardPage(
    dashboardData({
      topWords: [{ word: 'the', count: 10 }],
      topCharacters: [
        { word: 'Space', count: 50 },
        { word: 'E', count: 20 },
      ],
      topCharactersNoSpace: [{ word: 'E', count: 20 }],
    }),
  );

  const wordsScene = scene(html, 'words-10');
  const charactersScene = scene(html, 'characters-10');
  const noSpaceScene = scene(html, 'characters-no-space-10');

  assert.match(wordsScene, />the</);
  assert.match(charactersScene, />Space</);
  assert.match(charactersScene, />E</);
  assert.doesNotMatch(noSpaceScene, />Space</);
  assert.match(noSpaceScene, />E</);
});

test('renderDashboardPage includes a "Struggle" wheel tab', () => {
  const html = renderDashboardPage(dashboardData({}));
  assert.match(html, /data-angle="72"[^>]*>(?:<title>Struggle<\/title>)?<textPath[^>]*>Struggle</);
});

test('renderDashboardPage includes a "Programs" wheel tab and panel', () => {
  const html = renderDashboardPage(dashboardData({}));
  assert.match(html, /data-angle="144"[^>]*>(?:<title>Programs<\/title>)?<textPath[^>]*>Programs</);
  assert.match(html, /data-tab="Programs"/);
});

test('renderDashboardPage shows an empty-state message on the Programs tab when there are no programs', () => {
  const html = renderDashboardPage(dashboardData({}));
  const programsPanel = html.match(/data-tab="Programs"[\s\S]*?(?=data-tab="Sessions")/)?.[0] ?? '';
  assert.match(programsPanel, /Not enough program data yet/);
  assert.doesNotMatch(programsPanel, /class="program-list"/);
});

test('renderDashboardPage renders the Programs tab as a scrollable list, one row per program, with no leftover bar-chart scene', () => {
  const html = renderDashboardPage(
    dashboardData({
      byProgram: [
        { process: 'chrome', keyPresses: 500, words: 80, topWords: [{ word: 'the', count: 5 }], lastUsedMs: 3000 },
        { process: 'code', keyPresses: 300, words: 40, topWords: [{ word: 'const', count: 4 }], lastUsedMs: 5000 },
        { process: 'discord', keyPresses: 100, words: 10, topWords: [{ word: 'hi', count: 2 }], lastUsedMs: 1000 },
      ],
    }),
  );
  const programsPanel = html.match(/data-tab="Programs"[\s\S]*?(?=data-tab="Sessions")/)?.[0] ?? '';

  assert.match(programsPanel, /<ul class="program-list"/);
  assert.doesNotMatch(html, /data-scene="programs"/);

  const rowCount = (programsPanel.match(/<li class="program-row"/g) ?? []).length;
  assert.equal(rowCount, 3);
  assert.match(programsPanel, />chrome</);
  assert.match(programsPanel, />code</);
  assert.match(programsPanel, />discord</);
});

test('renderDashboardPage carries both a most-used and a recently-used order on every program row via data attributes', () => {
  const html = renderDashboardPage(
    dashboardData({
      byProgram: [
        // Most used: chrome (500), code (300), discord (100).
        // Recently used: discord (5000), code (3000), chrome (1000).
        { process: 'chrome', keyPresses: 500, words: 80, topWords: [], lastUsedMs: 1000 },
        { process: 'code', keyPresses: 300, words: 40, topWords: [], lastUsedMs: 3000 },
        { process: 'discord', keyPresses: 100, words: 10, topWords: [], lastUsedMs: 5000 },
      ],
    }),
  );
  const programsPanel = html.match(/data-tab="Programs"[\s\S]*?(?=data-tab="Sessions")/)?.[0] ?? '';

  const rowFor = (name: string): string =>
    programsPanel.match(new RegExp(`<li class="program-row"[^>]*data-name="${name}"[^>]*>`))?.[0] ?? '';

  assert.match(rowFor('chrome'), /data-order-used="1"/);
  assert.match(rowFor('chrome'), /data-order-recent="3"/);
  assert.match(rowFor('code'), /data-order-used="2"/);
  assert.match(rowFor('code'), /data-order-recent="2"/);
  assert.match(rowFor('discord'), /data-order-used="3"/);
  assert.match(rowFor('discord'), /data-order-recent="1"/);
});

test('the Programs sort toggle script reorders by the same data attributes the rows carry, not CSS order', () => {
  // Regression guard: --order-used/--order-recent custom properties used to
  // be stamped on each row for a CSS `order` rule that silently did nothing
  // because .program-list was never a flex container, so "Recently used"
  // never actually reordered anything. The markup and its consumer must
  // agree on the same data-order-* attribute names, and no rule should be
  // relying on CSS `order` again.
  const html = renderDashboardPage(
    dashboardData({
      byProgram: [{ process: 'chrome', keyPresses: 500, words: 80, topWords: [], lastUsedMs: 1000 }],
    }),
  );
  const programsPanel = html.match(/data-tab="Programs"[\s\S]*?(?=data-tab="Sessions")/)?.[0] ?? '';

  assert.match(programsPanel, /data-order-used="/);
  assert.match(programsPanel, /data-order-recent="/);
  assert.doesNotMatch(html, /var\(--order-/);

  assert.match(PROGRAM_LIST_SCRIPT, /data-order-recent/);
  assert.match(PROGRAM_LIST_SCRIPT, /data-order-used/);
});

test('renderDashboardPage renders a Most used / Recently used sort toggle on the Programs tab, defaulting to Most used', () => {
  const html = renderDashboardPage(
    dashboardData({
      byProgram: [{ process: 'chrome', keyPresses: 500, words: 80, topWords: [], lastUsedMs: 1000 }],
    }),
  );
  const programsPanel = html.match(/data-tab="Programs"[\s\S]*?(?=data-tab="Sessions")/)?.[0] ?? '';
  assert.match(programsPanel, /data-sort-button="used"/);
  assert.match(programsPanel, /data-sort-button="recent"/);
  const activeButton = programsPanel.match(/<button[^>]*data-sort-button="used"[^>]*>/)?.[0] ?? '';
  assert.match(activeButton, /class="segment active"/);
  assert.match(programsPanel, /<ul class="program-list" data-sort="used"/);
});

test('renderDashboardPage strips a trailing .exe from program names shown on the Programs tab', () => {
  // byProgram entries are already display names by the time they reach
  // page.ts (aggregateViewer strips ".exe"), but this guards against any
  // future regression that starts passing raw process names straight
  // through to rendering.
  const html = renderDashboardPage(
    dashboardData({
      byProgram: [{ process: 'chrome', keyPresses: 500, words: 80, topWords: [], lastUsedMs: 1000 }],
    }),
  );
  const programsPanel = html.match(/data-tab="Programs"[\s\S]*?(?=data-tab="Sessions")/)?.[0] ?? '';
  assert.doesNotMatch(programsPanel, /\.exe/i);
});

test('renderDashboardPage renders struggle words as bars carrying their raw timing/backspace numbers as data attributes', () => {
  const html = renderDashboardPage(
    dashboardData({
      struggleWords: [
        { word: 'necessary', occurrences: 4, medianDeltaMs: 412, avgBackspaces: 2.5, score: 87 },
        { word: 'the', occurrences: 50, medianDeltaMs: 90, avgBackspaces: 0, score: 5 },
      ],
    }),
  );

  const struggleScene = html.match(/data-tab="Struggle"[\s\S]*?(?=data-tab="Sessions")/)?.[0] ?? '';
  assert.match(struggleScene, />necessary</);
  assert.match(struggleScene, />the</);
  assert.match(struggleScene, /data-median-ms="412"/);
  assert.match(struggleScene, /data-backspaces="2.5"/);

  const rectCount = (struggleScene.match(/<rect class="bar-struggle"/g) ?? []).length;
  assert.equal(rectCount, 2);
});

// Regression guard: bar fills are plain CSS custom properties (--primary,
// --accent), not per-scene <linearGradient> ids — so the Insights and
// Struggle tabs can never collide the way duplicate gradient ids once did.
test('renderDashboardPage colors word bars and struggle bars with distinct, non-gradient fills', () => {
  const html = renderDashboardPage(
    dashboardData({
      topWords: [{ word: 'the', count: 10 }],
      struggleWords: [{ word: 'necessary', occurrences: 4, medianDeltaMs: 412, avgBackspaces: 2.5, score: 87 }],
    }),
  );
  assert.match(html, /\.bar\s*\{[^}]*fill:\s*var\(--primary\)/);
  assert.match(html, /\.bar-struggle\s*\{[^}]*fill:\s*var\(--accent\)/);
  assert.equal(html.includes('<linearGradient'), false);
});

test('renderDashboardPage shows an empty-state message when there are no eligible struggle words', () => {
  const html = renderDashboardPage(dashboardData({}));
  assert.match(html, /Not enough repeated words yet/);
});

test('renderDashboardPage includes a "Graph" wheel tab', () => {
  const html = renderDashboardPage(dashboardData({}));
  assert.match(html, />Graph</);
});

// A hub graph fixture: [hub, count, satellites as [word, count, weight]].
function hubs(...spec: Array<[string, number, Array<[string, number, number]>]>): HubGraph['hubs'] {
  return spec.map(([word, count, sats]) => ({
    word,
    count,
    satellites: sats.map(([w, c, weight]) => ({ word: w, count: c, weight })),
  }));
}

test('renderDashboardPage renders one hub per hub, one dot and spoke per satellite, and one line per hub link', () => {
  const html = renderDashboardPage(
    dashboardData({
      wordGraph: {
        hubs: hubs(['the', 50, [['fox', 10, 5], ['dog', 8, 3]]], ['const', 40, [['width', 9, 4]]]),
        links: [{ a: 'const', b: 'the', weight: 2 }],
      },
    }),
  );
  const graphScene = html.match(/data-graph-scene="graph"[\s\S]*?<\/svg>/)?.[0] ?? '';
  const count = (re: RegExp) => (graphScene.match(re) ?? []).length;
  assert.equal(count(/<circle class="graph-hub"/g), 2);
  assert.equal(count(/<circle class="graph-dot"/g), 3);
  assert.equal(count(/<line class="graph-spoke"/g), 3);
  assert.equal(count(/<line class="graph-link"/g), 1);
});

test('renderDashboardPage always labels each hub inside its circle, with no stats tooltip', () => {
  const html = renderDashboardPage(dashboardData({ wordGraph: { hubs: hubs(['the', 50, []]), links: [] } }));
  const graphScene = html.match(/data-graph-scene="graph"[\s\S]*?<\/svg>/)?.[0] ?? '';
  assert.match(graphScene, /<g class="graph-cluster" data-hub="the">/);
  assert.match(graphScene, /<text class="graph-hub-label"[^>]*>the<\/text>/);
  assert.doesNotMatch(graphScene, /<title>/);
});

test('renderDashboardPage names every satellite for the hover overlay, but only draws a label for the strongest 8', () => {
  const sats: Array<[string, number, number]> = Array.from({ length: 10 }, (_, i) => [`w${i}`, 6, 20 - i]);
  const html = renderDashboardPage(dashboardData({ wordGraph: { hubs: hubs(['the', 50, sats]), links: [] } }));
  const graphScene = html.match(/data-graph-scene="graph"[\s\S]*?<\/svg>/)?.[0] ?? '';
  for (let i = 0; i < 10; i++) assert.match(graphScene, new RegExp(`<g class="graph-satellite" data-word="w${i}">`));
  assert.equal((graphScene.match(/<text class="graph-satellite-label"/g) ?? []).length, 8);
  assert.doesNotMatch(graphScene, />w8<\/text>/);
});

test('renderDashboardPage escapes words in hub and satellite markup', () => {
  const html = renderDashboardPage(
    dashboardData({ wordGraph: { hubs: hubs(['a<b', 50, [['x"y', 9, 3]]]), links: [] } }),
  );
  const graphScene = html.match(/data-graph-scene="graph"[\s\S]*?<\/svg>/)?.[0] ?? '';
  assert.match(graphScene, /data-hub="a&lt;b"/);
  assert.match(graphScene, /data-word="x&quot;y"/);
});

test('renderDashboardPage ships the graph hover script, which names a satellite from its data-word and nothing else', () => {
  const html = renderDashboardPage(dashboardData({ wordGraph: { hubs: hubs(['the', 50, [['fox', 9, 3]]]), links: [] } }));
  assert.ok(html.includes(GRAPH_HOVER_SCRIPT), 'expected GRAPH_HOVER_SCRIPT inlined in the page');
  assert.match(GRAPH_HOVER_SCRIPT, /closest\('\.graph-satellite'\)/);
  assert.match(GRAPH_HOVER_SCRIPT, /getAttribute\('data-word'\)/);
  // The overlay is word-only: no counts or link weights are rendered for it to show.
  assert.doesNotMatch(html.match(/data-graph-scene="graph"[\s\S]*?<\/svg>/)?.[0] ?? '', /data-(count|weight|info)=/);
  assert.match(html, /\.graph-tip\b/);
});

test('renderDashboardPage wraps the graph in a transformable viewport group', () => {
  const html = renderDashboardPage(dashboardData({ wordGraph: { hubs: hubs(['the', 50, []]), links: [] } }));
  const graphScene = html.match(/data-tab="Graph"[\s\S]*$/)?.[0] ?? '';
  assert.match(graphScene, /<svg class="graph-svg"[^>]*>[\s\S]*<g class="graph-viewport">[\s\S]*<circle class="graph-hub"/);
});

test('renderDashboardPage shrinks a long hub word\'s font so it fits inside its circle', () => {
  const html = renderDashboardPage(
    dashboardData({ wordGraph: { hubs: hubs(['the', 50, []], ['extraordinarily', 50, []]), links: [] } }),
  );
  const fontOf = (word: string) =>
    Number.parseFloat(html.match(new RegExp(`font-size: ([0-9.]+)px">${word}</text>`))?.[1] ?? 'NaN');
  assert.ok(fontOf('extraordinarily') < fontOf('the'), 'the long word should get a smaller font');
});

test('renderDashboardPage shows an empty-state message on the Graph tab when there are no nodes', () => {
  const html = renderDashboardPage(dashboardData({}));
  const graphScene = html.match(/data-tab="Graph"[\s\S]*$/)?.[0] ?? '';
  assert.match(graphScene, /Not enough word data yet/);
});

test('renderDashboardPage renders a "hide stop words" toggle on the Graph tab, defaulting to the with-stop-words scene visible', () => {
  const html = renderDashboardPage(
    dashboardData({
      wordGraph: { hubs: hubs(['the', 10, [['fox', 5, 3]]]), links: [] },
      wordGraphNoStopWords: { hubs: hubs(['fox', 5, [['dog', 4, 2]]]), links: [] },
    }),
  );
  const graphScene = html.match(/data-tab="Graph"[\s\S]*$/)?.[0] ?? '';
  assert.match(graphScene, /class="hide-graph-stopwords-checkbox"/);

  const withStopWordsScene = graphScene.match(/data-graph-scene="graph"[\s\S]*?<\/svg>/)?.[0] ?? '';
  const noStopWordsScene = graphScene.match(/data-graph-scene="graph-no-stopwords"[\s\S]*?<\/svg>/)?.[0] ?? '';
  assert.match(withStopWordsScene, /style="display: block"/);
  assert.match(noStopWordsScene, /style="display: none"/);
});

test('renderDashboardPage renders the with-stop-words and no-stop-words graphs as distinct scenes with their own node sets', () => {
  const html = renderDashboardPage(
    dashboardData({
      wordGraph: { hubs: hubs(['the', 10, [['fox', 5, 3]]]), links: [] },
      wordGraphNoStopWords: { hubs: hubs(['fox', 5, [['dog', 4, 2]]]), links: [] },
    }),
  );
  const withStopWordsScene = html.match(/data-graph-scene="graph"[\s\S]*?<\/svg>/)?.[0] ?? '';
  const noStopWordsScene = html.match(/data-graph-scene="graph-no-stopwords"[\s\S]*?<\/svg>/)?.[0] ?? '';

  assert.match(withStopWordsScene, /data-hub="the"/);
  assert.doesNotMatch(noStopWordsScene, /data-hub="the"/);
  assert.match(noStopWordsScene, /data-word="dog"/);
  assert.doesNotMatch(withStopWordsScene, /data-word="dog"/);
});

test('renderDashboardPage shows its own empty-state message on the no-stop-words graph scene when it alone has no nodes', () => {
  const html = renderDashboardPage(
    dashboardData({
      wordGraph: { hubs: hubs(['the', 10, [['it', 5, 3]]]), links: [] },
    }),
  );
  const noStopWordsScene = html.match(/data-graph-scene="graph-no-stopwords"[\s\S]*/)?.[0] ?? '';
  assert.match(noStopWordsScene, /Not enough word data yet/);
});

test('renderDashboardPage gives each insight bar a hit target and rank/word/count data attributes, without inflating the visible bar count', () => {
  const html = renderDashboardPage(
    dashboardData({
      topWords: [
        { word: 'the', count: 800 },
        { word: 'or', count: 400 },
      ],
    }),
  );
  const words10Scene = scene(html, 'words-10');
  assert.match(words10Scene, /<g class="bar-group" data-word="the" data-count="800" data-rank="1">/);
  assert.match(words10Scene, /<g class="bar-group" data-word="or" data-count="400" data-rank="2">/);

  const barRectCount = (words10Scene.match(/<rect class="bar"/g) ?? []).length;
  const hitRectCount = (words10Scene.match(/<rect class="bar-hit"/g) ?? []).length;
  assert.equal(barRectCount, 2);
  assert.equal(hitRectCount, 2);
});

test('renderDashboardPage annotates each chart scene with its dataset totals and unit', () => {
  const html = renderDashboardPage(
    dashboardData({
      topWords: [
        { word: 'the', count: 800 },
        { word: 'or', count: 400 },
      ],
      topCharacters: [{ word: 'E', count: 50 }],
      totals: {
        ...ZERO_ALL_TOTALS,
        words: { total: 1200, distinct: 2 },
        characters: { total: 50, distinct: 1 },
      },
    }),
  );
  const wordsScene = scene(html, 'words-10');
  assert.match(wordsScene, /data-total="1200"/);
  assert.match(wordsScene, /data-distinct="2"/);
  assert.match(wordsScene, /data-top-count="800"/);
  assert.match(wordsScene, /data-unit="words"/);

  const charactersScene = scene(html, 'characters-10');
  assert.match(charactersScene, /data-unit="keys"/);
});

test('renderDashboardPage renders a hover readout strip below the Insights chart', () => {
  const html = renderDashboardPage(dashboardData({ topWords: [{ word: 'the', count: 10 }] }));
  const insightsPanel = html.match(/data-tab="Insights"[\s\S]*?(?=data-tab="Struggle")/)?.[0] ?? '';
  assert.match(insightsPanel, /<div class="bar-readout" data-readout="insights" role="status">/);
});

test('renderDashboardPage renders a hover readout strip below the Struggle chart when struggle words exist, but not in the empty state', () => {
  const withWords = renderDashboardPage(
    dashboardData({
      struggleWords: [{ word: 'necessary', occurrences: 4, medianDeltaMs: 412, avgBackspaces: 2.5, score: 87 }],
    }),
  );
  const struggleWithWords = withWords.match(/data-tab="Struggle"[\s\S]*?(?=data-tab="Sessions")/)?.[0] ?? '';
  assert.match(struggleWithWords, /<div class="bar-readout" data-readout="struggle" role="status">/);

  const empty = renderDashboardPage(dashboardData({}));
  const struggleEmpty = empty.match(/data-tab="Struggle"[\s\S]*?(?=data-tab="Sessions")/)?.[0] ?? '';
  assert.doesNotMatch(struggleEmpty, /class="bar-readout"/);
});

test('renderDashboardPage carries struggle score/occurrences alongside the timing data on each struggle bar-group', () => {
  const html = renderDashboardPage(
    dashboardData({
      struggleWords: [{ word: 'necessary', occurrences: 4, medianDeltaMs: 412, avgBackspaces: 2.5, score: 87 }],
    }),
  );
  const struggleScene = html.match(/data-tab="Struggle"[\s\S]*?(?=data-tab="Sessions")/)?.[0] ?? '';
  assert.match(
    struggleScene,
    /<g class="bar-group" data-word="necessary" data-count="87" data-rank="1"\s*\n\s*data-score="87" data-occurrences="4" data-median-ms="412" data-backspaces="2.5">/,
  );
});

test('renderDashboardPage renders a program with a known icon as an img in its row', () => {
  const html = renderDashboardPage(
    dashboardData({
      byProgram: [{ process: 'Opera', keyPresses: 500, words: 80, topWords: [], lastUsedMs: 3000 }],
      programIcons: new Map([['opera', 'data:image/png;base64,AAAA']]),
    }),
  );
  const programsPanel = html.match(/data-tab="Programs"[\s\S]*?(?=data-tab="Sessions")/)?.[0] ?? '';

  assert.match(programsPanel, /<img class="program-icon" src="data:image\/png;base64,AAAA"/);
  // Decorative — the program name right beside it is the accessible label.
  assert.match(programsPanel, /<img class="program-icon"[^>]*alt=""/);
  assert.doesNotMatch(programsPanel, /program-icon-fallback/);
});

test('renderDashboardPage falls back to a tinted letter tile for a program with no icon', () => {
  const html = renderDashboardPage(
    dashboardData({
      byProgram: [{ process: 'Discord.exe', keyPresses: 500, words: 80, topWords: [], lastUsedMs: 3000 }],
    }),
  );
  const programsPanel = html.match(/data-tab="Programs"[\s\S]*?(?=data-tab="Sessions")/)?.[0] ?? '';

  assert.doesNotMatch(programsPanel, /<img class="program-icon"/);
  const tile = programsPanel.match(/<span class="program-icon program-icon-fallback"[^>]*>.<\/span>/)?.[0] ?? '';
  assert.match(tile, /--tint: hsl\(\d+ /);
  assert.match(tile, />D<\/span>/);
});

test('the fallback tile tint is stable for a given program name across renders', () => {
  const render = () =>
    renderDashboardPage(
      dashboardData({
        byProgram: [{ process: 'Discord.exe', keyPresses: 1, words: 0, topWords: [], lastUsedMs: 0 }],
      }),
    ).match(/--tint: hsl\(\d+ [^)]*\)/)?.[0];

  const tint = render();
  assert.ok(tint, 'expected a tint to be rendered');
  assert.equal(tint, render());
});

test('a program icon data URI is escaped, so a crafted value cannot break out of the src attribute', () => {
  const html = renderDashboardPage(
    dashboardData({
      byProgram: [{ process: 'evil', keyPresses: 1, words: 0, topWords: [], lastUsedMs: 0 }],
      programIcons: new Map([['evil', 'data:image/png;base64,A" onerror="alert(1)']]),
    }),
  );

  assert.doesNotMatch(html, /onerror="alert\(1\)"/);
  assert.match(html, /&quot; onerror=&quot;alert\(1\)/);
});

test('program icons are matched on the folded name, since rows carry display labels', () => {
  // byProgram labels come out of aggregateViewer already stripped of ".exe"
  // and may differ in case; the icon cache is keyed on the raw captured name.
  const html = renderDashboardPage(
    dashboardData({
      byProgram: [{ process: 'Discord', keyPresses: 1, words: 0, topWords: [], lastUsedMs: 0 }],
      programIcons: new Map([['discord', 'data:image/png;base64,BBBB']]),
    }),
  );

  assert.match(html, /<img class="program-icon" src="data:image\/png;base64,BBBB"/);
});

test('the page ships styling for both icon forms, so neither renders unstyled', () => {
  const html = renderDashboardPage(
    dashboardData({
      byProgram: [{ process: 'opera', keyPresses: 1, words: 0, topWords: [], lastUsedMs: 0 }],
    }),
  );
  const styles = html.match(/<style>[\s\S]*?<\/style>/)?.[0] ?? '';

  assert.match(styles, /\.program-icon\s*\{/);
  assert.match(styles, /\.program-icon-fallback\s*\{/);
  // The row is align-items: baseline, so without this the icon hangs below
  // the program name.
  assert.match(styles, /\.program-icon\s*\{[^}]*align-self:\s*center/);
});

test('hovering the list dims the icons of non-hovered rows, matching how their names dim', () => {
  const html = renderDashboardPage(
    dashboardData({
      byProgram: [{ process: 'opera', keyPresses: 1, words: 0, topWords: [], lastUsedMs: 0 }],
    }),
  );
  const styles = html.match(/<style>[\s\S]*?<\/style>/)?.[0] ?? '';

  assert.match(
    styles,
    /\.program-list\.is-hovering \.program-row:not\(\.is-active\) \.program-icon\s*\{[^}]*opacity/,
  );
});

test('renderDashboardPage renders a scene for every combination of the two word filters', () => {
  const html = renderDashboardPage(
    dashboardData({
      topWords: [{ word: 'd', count: 9 }],
      topWordsNoStopWords: [{ word: 'fox', count: 4 }],
      topWordsNoSingleLetters: [{ word: 'fox', count: 4 }],
      topWordsNoStopWordsNoSingleLetters: [{ word: 'fox', count: 4 }],
    }),
  );

  for (const dataset of ['words', 'words-no-stopwords', 'words-no-singles', 'words-no-stopwords-no-singles']) {
    for (const n of [10, 25, 50]) {
      assert.notEqual(scene(html, `${dataset}-${n}`), '', `missing scene ${dataset}-${n}`);
    }
  }

  // Only the unfiltered Top-10 scene starts visible.
  assert.match(scene(html, 'words-10'), /style="display: block"/);
  assert.match(scene(html, 'words-no-singles-10'), /style="display: none"/);

  assert.match(html, /class="hide-singles-checkbox"/);
  assert.match(html, /Hide single-letter words/);
});

test('renderDashboardPage renders all four graph scenes with only the unfiltered one visible', () => {
  const graph = { hubs: hubs(['fox', 4, []]), links: [] };
  const html = renderDashboardPage(
    dashboardData({
      wordGraph: graph,
      wordGraphNoStopWords: graph,
      wordGraphNoSingleLetters: graph,
      wordGraphNoStopWordsNoSingleLetters: graph,
    }),
  );

  const graphScene = (id: string) => html.match(new RegExp(`data-graph-scene="${id}"[^>]*>`))?.[0] ?? '';
  assert.match(graphScene('graph'), /display: block/);
  for (const id of ['graph-no-stopwords', 'graph-no-singles', 'graph-no-stopwords-no-singles']) {
    assert.match(graphScene(id), /display: none/, `${id} should start hidden`);
  }
  assert.match(html, /class="hide-graph-singles-checkbox"/);
});

test('renderDashboardPage gives the Struggle panel two scenes, each with an explicit display', () => {
  const struggled = { word: 'necessary', occurrences: 4, medianDeltaMs: 412, avgBackspaces: 2.5, score: 87 };
  const html = renderDashboardPage(
    dashboardData({
      struggleWords: [{ word: 'd', occurrences: 6, medianDeltaMs: 900, avgBackspaces: 3, score: 100 }, struggled],
      struggleWordsNoSingleLetters: [struggled],
    }),
  );

  // The zoom script locates the scene to operate on via
  // `.chart-scene[style*="display: block"]`, so neither scene may omit it.
  assert.match(scene(html, 'struggle'), /style="display: block"/);
  assert.match(scene(html, 'struggle-no-singles'), /style="display: none"/);

  assert.match(scene(html, 'struggle'), /data-word="d"/);
  assert.doesNotMatch(scene(html, 'struggle-no-singles'), /data-word="d"/);
  assert.match(html, /class="hide-struggle-singles-checkbox"/);
});

test('renderDashboardPage keeps the Struggle empty state when nothing can be ranked', () => {
  const html = renderDashboardPage(dashboardData({ struggleWords: [], struggleWordsNoSingleLetters: [] }));
  const panel = html.match(/data-tab="Struggle"[\s\S]*?(?=data-tab="Sessions")/)?.[0] ?? '';
  assert.match(panel, /Not enough repeated words yet/);
  assert.doesNotMatch(panel, /hide-struggle-singles-checkbox/);
});

// INVARIANT. The chart controls pick a scene by assembling its id from the
// checkbox states; page.ts renders scenes from a separate list. A mismatch
// between the two isn't a crash — it's a blank chart with nothing in the
// console, the same failure mode the TabDescriptor list was introduced to
// prevent. These two tests tie the halves together.
test('INVARIANT: the insights datasets the controls can select are exactly the ones rendered', () => {
  const html = renderDashboardPage(dashboardData({}));

  const scriptDatasets = [...(html.match(/var datasets = \[([\s\S]*?)\];/)?.[1] ?? '').matchAll(/'([^']+)'/g)]
    .map((m) => m[1])
    .sort();
  assert.notEqual(scriptDatasets.length, 0, 'could not find the datasets list in the page script');

  const renderedDatasets = [...html.matchAll(/data-scene="([^"]+)-10"/g)]
    .map((m) => m[1])
    .filter((id) => !id.startsWith('struggle'))
    .sort();

  assert.deepEqual(scriptDatasets, renderedDatasets);
});

test('INVARIANT: every graph filter combination resolves to a rendered scene', () => {
  const graph = { hubs: hubs(['fox', 4, []]), links: [] };
  const html = renderDashboardPage(
    dashboardData({
      wordGraph: graph,
      wordGraphNoStopWords: graph,
      wordGraphNoSingleLetters: graph,
      wordGraphNoStopWordsNoSingleLetters: graph,
    }),
  );

  const rendered = new Set([...html.matchAll(/data-graph-scene="([^"]+)"/g)].map((m) => m[1]));

  // Mirrors GRAPH_FILTERS_SCRIPT's id assembly.
  for (const hideStopWords of [false, true]) {
    for (const hideSingles of [false, true]) {
      const id = 'graph' + (hideStopWords ? '-no-stopwords' : '') + (hideSingles ? '-no-singles' : '');
      assert.ok(rendered.has(id), `no scene rendered for ${id}`);
    }
  }
  // ...and nothing rendered that no combination can reach.
  assert.equal(rendered.size, 4);
});

// --- Sessions tab ----------------------------------------------------------

const HOUR = 60 * 60 * 1000;
const SESSION_START = Date.UTC(2026, 7, 30, 9, 0, 0);

function span(overrides: Partial<ContextSpan> = {}): ContextSpan {
  return { startMs: SESSION_START, endMs: SESSION_START, process: 'Code', title: 'page.ts', keyPresses: 10, repeats: 0, ...overrides };
}

function sessionFile(overrides: Partial<ReadableSessionFile> = {}): ReadableSessionFile {
  const spans = overrides.spans ?? [span()];
  return {
    kind: 'ok',
    fileName: '2026-08-30T090000000.klog',
    fileBytes: 2048,
    formatVersion: 2,
    startEpochMs: SESSION_START,
    endEpochMs: SESSION_START + HOUR,
    totalRecords: 100,
    keyPresses: spans.reduce((sum, s) => sum + s.keyPresses, 0),
    repeats: 0,
    keyUps: 0,
    contextSwitches: spans.length,
    distinctPrograms: new Set(spans.map((s) => s.process.toLowerCase())).size,
    foldKeys: [...new Set(spans.map((s) => s.process.toLowerCase()))],
    spans,
    emptySpans: spans.filter((s) => s.keyPresses === 0).length,
    activity: new Array(ACTIVITY_BUCKETS).fill(0).map((_, i) => (i === 0 ? 5 : 0)),
    ...overrides,
  };
}

function sessionsPanel(sessions: SessionFile[], programIcons?: Map<string, string>): string {
  const html = renderDashboardPage(dashboardData({ sessions, programIcons }));
  return html.match(/data-tab="Sessions"[\s\S]*?(?=data-tab="Graph")/)?.[0] ?? '';
}

test('the Sessions tab lists one row per capture file, with its name and figures', () => {
  const panel = sessionsPanel([sessionFile()]);
  assert.match(panel, /2026-08-30T090000000\.klog/);
  assert.match(panel, /class="session-file/);
  assert.match(panel, /2 KB/);
  assert.doesNotMatch(panel, /coming soon/);
});

test('the Sessions tab renders a row for every window, including those with no keystrokes', () => {
  const panel = sessionsPanel([
    sessionFile({
      spans: [span({ keyPresses: 10 }), span({ process: 'SearchHost', title: 'Search', keyPresses: 0 }), span({ keyPresses: 4 })],
    }),
  ]);
  // Nothing is dropped server-side — the toggle only hides rows with CSS, so
  // unchecking it can reveal them without a round trip.
  assert.equal((panel.match(/class="session-span"/g) ?? []).length, 3);
  assert.match(panel, /data-keys="0"/);
  assert.match(panel, /session-spans hide-empty/);
  assert.match(panel, /Hide windows with no keystrokes/);
});

test('the Sessions tab shows window titles captured in the .klog', () => {
  const panel = sessionsPanel([sessionFile({ spans: [span({ title: 'quarterly-review.docx' })] })]);
  assert.match(panel, /quarterly-review\.docx/);
});

test('the Sessions tab escapes window titles rather than letting them inject markup', () => {
  const panel = sessionsPanel([sessionFile({ spans: [span({ title: '<img src=x onerror=alert(1)>' })] })]);
  assert.doesNotMatch(panel, /<img src=x/);
  assert.match(panel, /&lt;img src=x/);
});

test('the Sessions tab marks an idle stretch between two windows', () => {
  const panel = sessionsPanel([
    sessionFile({
      spans: [
        span({ startMs: SESSION_START, endMs: SESSION_START }),
        span({ startMs: SESSION_START + 3 * HOUR, endMs: SESSION_START + 3 * HOUR }),
      ],
    }),
  ]);
  assert.match(panel, /class="session-idle">idle 3h 0m/);
});

test('the Sessions tab sends each program icon once, not once per window row', () => {
  const icon = 'data:image/png;base64,AAAABBBBCCCC';
  const panel = sessionsPanel(
    [sessionFile({ spans: [span(), span(), span(), span()] })],
    new Map([['code', icon]]),
  );
  // Four rows, one data URI: repeating it per row is what took the panel to
  // 3.8MB against a real capture.
  assert.equal((panel.match(/class="session-span"/g) ?? []).length, 4);
  assert.equal((panel.match(new RegExp(icon, 'g')) ?? []).length, 1);
  assert.match(panel, /\.span-icon-0\{background-image/);
});

test('the Sessions tab falls back to a tinted initial for a program with no icon', () => {
  const panel = sessionsPanel([sessionFile({ spans: [span({ process: 'javaw' })] })]);
  assert.match(panel, /program-icon-fallback/);
  assert.match(panel, />j<\/span>/);
});

test('the Sessions tab renders an unreadable file as a row explaining why', () => {
  const panel = sessionsPanel([
    { kind: 'unreadable', fileName: 'broken.klog', fileBytes: 12, reason: 'Invalid session file: bad magic bytes' },
  ]);
  assert.match(panel, /broken\.klog/);
  assert.match(panel, /bad magic bytes/);
  assert.match(panel, /session-file-unreadable/);
});

test('the Sessions tab describes a file that captured nothing instead of drawing an empty chart', () => {
  const panel = sessionsPanel([sessionFile({ spans: [], activity: new Array(ACTIVITY_BUCKETS).fill(0), keyPresses: 0 })]);
  assert.match(panel, /no keystrokes captured/);
  assert.match(panel, /nothing but a header/);
  assert.doesNotMatch(panel, /<rect/);
});

test('the Sessions tab drops the oldest files’ window logs once the span budget runs out', () => {
  // Files arrive newest first; the budget is spent in that order.
  // Titled by position so the assertions below can tell which end was kept.
  const big = sessionFile({
    fileName: 'newest.klog',
    spans: new Array(SPAN_BUDGET + 10).fill(null).map((_, i) => span({ title: 'window-' + i })),
  });
  const old = sessionFile({ fileName: 'oldest.klog', spans: [span(), span()] });
  const panel = sessionsPanel([big, old]);

  // Both files still get their header row, activity strip and figures.
  assert.match(panel, /newest\.klog/);
  assert.match(panel, /oldest\.klog/);
  // The newest file is truncated at the budget, and says so.
  assert.equal((panel.match(/class="session-span"/g) ?? []).length, SPAN_BUDGET);
  assert.match(panel, /10 earlier windows not shown/);
  // Spans run oldest-first inside a file, so it is the *start* of the file
  // that is dropped and the most recent activity that survives.
  assert.doesNotMatch(panel, /window-0</);
  assert.doesNotMatch(panel, /window-9</);
  assert.match(panel, /window-10</);
  assert.match(panel, new RegExp('window-' + (SPAN_BUDGET + 9) + '<'));
  // The older file's log is omitted entirely rather than half-rendered.
  assert.match(panel, /log is omitted here to keep the page small/);
});

test('the Sessions tab invites a first capture when there are no files at all', () => {
  const panel = sessionsPanel([]);
  assert.match(panel, /No capture files yet/);
});

test('the Sessions tab marks a capture whose end time falls on a later day', () => {
  const panel = sessionsPanel([
    sessionFile({ startEpochMs: SESSION_START, endEpochMs: SESSION_START + 22 * HOUR }),
  ]);
  // Without this a 22-hour file reads "22:51 -> 13:12", as though it ended
  // before it began.
  assert.match(panel, /\+1d/);
});

test('the Sessions tab keeps the file name in the header, not below the expanded log', () => {
  const panel = sessionsPanel([sessionFile({ spans: [span(), span()] })]);
  const head = panel.match(/<summary class="session-head">[\s\S]*?<\/summary>/)?.[0] ?? '';
  assert.match(head, /2026-08-30T090000000\.klog/);
});

// ---------------------------------------------------------------------------
// Date-range control
// ---------------------------------------------------------------------------

test('renderDashboardPage renders no range control when range is absent (existing tests/callers)', () => {
  const html = renderDashboardPage(dashboardData({}));
  // RANGE_CONTROL_SCRIPT (its selector text, not markup) is always emitted,
  // so the assertion is on the markup element specifically, not the bare
  // string "data-range-control".
  assert.doesNotMatch(html, /<div class="range-control"/);
});

test('renderDashboardPage renders the range presets and date inputs inside the Insights panel, with no preset carrying .active', () => {
  const html = renderDashboardPage(
    dashboardData({
      range: { fromMs: null, toMs: null, corpusFromMs: 1000, corpusToMs: 2000, sessionsInRange: 2 },
    }),
  );
  // The header row carries only the title and theme dots — the control moved into the
  // Insights panel, so it's scoped to the one tab it actually affects.
  const header = html.match(/<header class="header-row">[\s\S]*?<\/header>/)?.[0] ?? '';
  assert.notEqual(header, '');
  assert.doesNotMatch(header, /data-range-control/);

  const insightsStart = html.indexOf('data-tab="Insights"');
  const insightsEnd = html.indexOf('data-tab="Struggle"');
  const insightsPanel = html.slice(insightsStart, insightsEnd);
  assert.match(insightsPanel, /data-preset="all">All time</);
  assert.match(insightsPanel, /data-preset="today">Today</);
  assert.match(insightsPanel, /data-preset="7d">Last 7 days</);
  assert.match(insightsPanel, /data-preset="30d">Last 30 days</);
  assert.match(insightsPanel, /data-preset="month">This month</);
  assert.match(insightsPanel, /class="range-from-input"/);
  assert.match(insightsPanel, /class="range-to-input"/);
  // Only the client (which knows the viewer's current date) can tell which
  // preset, if any, matches — the server never marks one active.
  assert.doesNotMatch(insightsPanel, /class="segment active" data-preset/);
});

test('renderDashboardPage fills the date inputs from the selected range and bounds them by the full corpus', () => {
  const fromMs = new Date(2026, 7, 30).getTime();
  const toMs = new Date(2026, 8, 1).getTime();
  const corpusFromMs = new Date(2026, 0, 1).getTime();
  const corpusToMs = new Date(2026, 11, 31).getTime();
  const html = renderDashboardPage(
    dashboardData({
      range: { fromMs, toMs, corpusFromMs, corpusToMs, sessionsInRange: 1 },
    }),
  );
  assert.match(html, /class="range-from-input" value="2026-08-30" min="2026-01-01" max="2026-12-31"/);
  assert.match(html, /class="range-to-input" value="2026-09-01" min="2026-01-01" max="2026-12-31"/);
});

test('renderDashboardPage shows an empty-range notice with a reset button only when a real range matched nothing', () => {
  const empty = renderDashboardPage(
    dashboardData({
      range: { fromMs: 1000, toMs: 2000, corpusFromMs: 1000, corpusToMs: 2000, sessionsInRange: 0 },
    }),
  );
  assert.match(empty, /class="range-empty-notice"/);
  assert.match(empty, /class="range-reset">View all time<\/button>/);

  // All time (both bounds open) is never "empty" in this sense, even with
  // zero sessions in a fresh install — there's no narrower range to widen
  // back out of.
  const allTimeEmpty = renderDashboardPage(
    dashboardData({
      range: { fromMs: null, toMs: null, corpusFromMs: null, corpusToMs: null, sessionsInRange: 0 },
    }),
  );
  assert.doesNotMatch(allTimeEmpty, /class="range-empty-notice"/);

  const nonEmpty = renderDashboardPage(
    dashboardData({
      range: { fromMs: 1000, toMs: 2000, corpusFromMs: 1000, corpusToMs: 2000, sessionsInRange: 3 },
    }),
  );
  assert.doesNotMatch(nonEmpty, /class="range-empty-notice"/);
});

test('renderDashboardPage wraps the Insights scenes and range notice in the containers the client-side range swap targets', () => {
  const html = renderDashboardPage(
    dashboardData({
      range: { fromMs: 1000, toMs: 2000, corpusFromMs: 1000, corpusToMs: 2000, sessionsInRange: 0 },
    }),
  );
  // The swap replaces innerHTML of these two containers with a fresh
  // /insights response — if either stops existing or stops wrapping what it
  // should, the swap has nothing stable to target.
  assert.match(html, /<div data-range-notice>[\s\S]*?class="range-empty-notice"[\s\S]*?<\/div>/);
  assert.match(html, /<g class="chart-scenes">[\s\S]*?data-scene="words-10"[\s\S]*?<\/g>/);
});

test('the Graph tab only fades clusters while one of them is hovered, not whenever the pointer is over the svg', () => {
  const html = renderDashboardPage(dashboardData({}));
  assert.doesNotMatch(html, /\.graph-svg:hover \.graph-cluster/);
  assert.match(html, /\.graph-svg:has\(\.graph-cluster:hover\) \.graph-cluster:not\(:hover\)\s*\{[^}]*opacity: 0\.35/);
});

test('the Programs tab shows every row\'s stats without needing a hover', () => {
  const html = renderDashboardPage(dashboardData({}));
  const statsRules = html.match(/[^{}]*\.program-stats\s*\{[^}]*\}/g) ?? [];
  assert.ok(statsRules.length > 0);
  for (const rule of statsRules) {
    assert.doesNotMatch(rule, /opacity/);
  }
});

test('hints, summaries and empty messages are plain sentences, with no middle dots or em dashes', () => {
  const empty = renderDashboardPage(dashboardData({}));
  const withSessions = sessionsPanel([
    sessionFile({}),
    sessionFile({ spans: [], activity: new Array(ACTIVITY_BUCKETS).fill(0), keyPresses: 0 }),
  ]);
  for (const html of [empty, withSessions]) {
    assert.doesNotMatch(html, /&middot;/);
    // A lone dash standing in for a missing value is allowed: it fills its element.
    assert.doesNotMatch(html.replace(/>&mdash;</g, '><'), /&mdash;/);
  }
});

test('the page head carries a viewport tag and an inline favicon', () => {
  const head = renderDashboardPage(dashboardData({})).match(/<head>[\s\S]*?<\/head>/)?.[0] ?? '';
  assert.match(head, /<meta name="viewport" content="width=device-width, initial-scale=1" \/>/);
  // Quotes and # must be encoded, or the attribute or the URI ends early.
  assert.match(head, /<link rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml,[^"#<>]+" \/>/);
});

test('the page has landmarks, one h1 and a heading per tab', () => {
  const html = renderDashboardPage(dashboardData({}));
  assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
  const main = html.match(/<main>[\s\S]*?<\/main>/)?.[0] ?? '';
  const headings = [...main.matchAll(/<h2\b[^>]*>([^<]*)<\/h2>/g)].map((m) => m[1]);
  assert.deepEqual(headings, ['Insights', 'Struggle', 'Programs', 'Sessions', 'Graph']);
  assert.match(html, /<nav aria-label="[^"]+">\s*<div class="wheel"/);
});

test('the header offers one labelled dot per theme, with the default marked as chosen', () => {
  const html = renderDashboardPage(dashboardData({}));
  const header = html.match(/<header class="header-row">[\s\S]*?<\/header>/)?.[0] ?? '';
  const dots = [...header.matchAll(/data-theme-button="([^"]+)"[^>]*aria-pressed="([^"]+)"[^>]*aria-label="([^"]+)"/g)];
  assert.deepEqual(
    dots.map((m) => m.slice(1)),
    [
      ['charcoal', 'true', 'Charcoal'],
      ['paper', 'false', 'Lined paper'],
      ['blueprint', 'false', 'Blueprint'],
    ],
  );
  // The saved choice has to apply before the body paints, or a reload flashes
  // charcoal first.
  const head = html.match(/<head>[\s\S]*?<\/head>/)?.[0] ?? '';
  assert.match(head, /localStorage\.getItem\('keystroke-theme'\)/);
});
