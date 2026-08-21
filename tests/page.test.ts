import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderDashboardPage } from '../web/page';

test('renderDashboardPage renders a complete HTML document with the title and one bar per word', () => {
  const html = renderDashboardPage({
    topWords: [
      { word: 'the', count: 800 },
      { word: 'or', count: 400 },
      { word: 'and', count: 300 },
    ],
    topWordsNoStopWords: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
    wordGraph: { nodes: [], edges: [] },
    wordGraphNoStopWords: { nodes: [], edges: [] },
  });

  assert.match(html, /<!DOCTYPE html>/i);
  assert.match(html, /<svg/);
  assert.match(html, /Keystroke/);
  assert.match(html, />Insights</);

  const words10Scene = html.match(/data-scene="words-10"[\s\S]*?<\/g>/)?.[0] ?? '';
  const rectCount = (words10Scene.match(/<rect class="bar"/g) ?? []).length;
  assert.equal(rectCount, 3);

  assert.match(words10Scene, />the</);
  assert.match(words10Scene, />or</);
  assert.match(words10Scene, />and</);
});

test('renderDashboardPage renders the "All time" header metadata', () => {
  const html = renderDashboardPage({
    topWords: [{ word: 'the', count: 10 }],
    topWordsNoStopWords: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
    wordGraph: { nodes: [], edges: [] },
    wordGraphNoStopWords: { nodes: [], edges: [] },
  });
  assert.match(html, /All time/);
  assert.match(html, /class="header-meta"/);
});

test('renderDashboardPage escapes special characters in word labels', () => {
  const html = renderDashboardPage({
    topWords: [{ word: '<script>&"', count: 5 }],
    topWordsNoStopWords: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
    wordGraph: { nodes: [], edges: [] },
    wordGraphNoStopWords: { nodes: [], edges: [] },
  });
  assert.match(html, /&lt;script&gt;&amp;&quot;/);
  assert.equal(html.includes('<script>&"'), false);
});

test('renderDashboardPage handles an empty word list without throwing', () => {
  const html = renderDashboardPage({ topWords: [], topWordsNoStopWords: [], topCharacters: [], topCharactersNoSpace: [], struggleWords: [], wordGraph: { nodes: [], edges: [] },
    wordGraphNoStopWords: { nodes: [], edges: [] }, });
  assert.match(html, /<!DOCTYPE html>/i);
  const rectCount = (html.match(/<rect class="bar"/g) ?? []).length;
  assert.equal(rectCount, 0);
});

test('renderDashboardPage renders separate 10/25/50 scenes per dataset, slicing from the given data', () => {
  const topWords = Array.from({ length: 15 }, (_, i) => ({ word: `word${i}`, count: 100 - i }));
  const html = renderDashboardPage({ topWords, topWordsNoStopWords: [], topCharacters: [], topCharactersNoSpace: [], struggleWords: [], wordGraph: { nodes: [], edges: [] },
    wordGraphNoStopWords: { nodes: [], edges: [] }, });

  const countBars = (sceneId: string): number => {
    const scene = html.match(new RegExp(`data-scene="${sceneId}"[\\s\\S]*?</g>`))?.[0] ?? '';
    return (scene.match(/<rect class="bar"/g) ?? []).length;
  };

  assert.equal(countBars('words-10'), 10);
  assert.equal(countBars('words-25'), 15);
  assert.equal(countBars('words-50'), 15);
});

test('renderDashboardPage shows word labels only on the 10-item scene; 25/50 scenes drop labels and add hover tooltips', () => {
  const topWords = Array.from({ length: 12 }, (_, i) => ({ word: `word${i}`, count: 100 - i }));
  const html = renderDashboardPage({ topWords, topWordsNoStopWords: [], topCharacters: [], topCharactersNoSpace: [], struggleWords: [], wordGraph: { nodes: [], edges: [] },
    wordGraphNoStopWords: { nodes: [], edges: [] }, });

  const scene = (sceneId: string): string => html.match(new RegExp(`data-scene="${sceneId}"[\\s\\S]*?</g>`))?.[0] ?? '';

  assert.match(scene('words-10'), /class="word-label"[\s\S]*?>word0</);

  const scene25 = scene('words-25');
  assert.doesNotMatch(scene25, /class="word-label"/);
  assert.match(scene25, /<title>word0: 100<\/title>/);
});

test('renderDashboardPage renders a Top: 10/25/50 segmented control, defaulting to 10', () => {
  const html = renderDashboardPage({
    topWords: [{ word: 'the', count: 10 }],
    topWordsNoStopWords: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
    wordGraph: { nodes: [], edges: [] },
    wordGraphNoStopWords: { nodes: [], edges: [] },
  });
  assert.match(html, /data-topn-button="10"/);
  assert.match(html, /data-topn-button="25"/);
  assert.match(html, /data-topn-button="50"/);
  const activeButton = html.match(/<button[^>]*data-topn-button="10"[^>]*>/)?.[0] ?? '';
  assert.match(activeButton, /class="segment active"/);
});

test('renderDashboardPage renders the Words/Characters toggle and a "hide space" option', () => {
  const html = renderDashboardPage({
    topWords: [{ word: 'the', count: 10 }],
    topWordsNoStopWords: [],
    topCharacters: [{ word: 'Space', count: 50 }],
    topCharactersNoSpace: [],
    struggleWords: [],
    wordGraph: { nodes: [], edges: [] },
    wordGraphNoStopWords: { nodes: [], edges: [] },
  });
  assert.match(html, /class="chart-controls"/);
  assert.match(html, /data-mode-button="words"/);
  assert.match(html, /data-mode-button="characters"/);
  assert.match(html, /class="hide-space-checkbox"/);
});

test('renderDashboardPage renders a "hide stop words" option that only shows in Words mode', () => {
  const html = renderDashboardPage({
    topWords: [{ word: 'the', count: 10 }],
    topWordsNoStopWords: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
    wordGraph: { nodes: [], edges: [] },
    wordGraphNoStopWords: { nodes: [], edges: [] },
  });
  assert.match(html, /class="hide-stopwords-checkbox"/);
  assert.match(html, /chart-controls\[data-mode='characters'\] \.hide-stopwords-toggle/);
});

test('renderDashboardPage renders topWordsNoStopWords as its own chart scene, separate from topWords', () => {
  const html = renderDashboardPage({
    topWords: [
      { word: 'the', count: 50 },
      { word: 'hi', count: 10 },
    ],
    topWordsNoStopWords: [{ word: 'hi', count: 10 }],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
    wordGraph: { nodes: [], edges: [] },
    wordGraphNoStopWords: { nodes: [], edges: [] },
  });

  const wordsScene = html.match(/data-scene="words-10"[\s\S]*?<\/g>/)?.[0] ?? '';
  const noStopwordsScene = html.match(/data-scene="words-no-stopwords-10"[\s\S]*?<\/g>/)?.[0] ?? '';

  assert.match(wordsScene, />the</);
  assert.match(wordsScene, />hi</);
  assert.doesNotMatch(noStopwordsScene, />the</);
  assert.match(noStopwordsScene, />hi</);
});

test('renderDashboardPage renders words, characters, and characters-no-space as separate chart scenes', () => {
  const html = renderDashboardPage({
    topWords: [{ word: 'the', count: 10 }],
    topWordsNoStopWords: [],
    topCharacters: [
      { word: 'Space', count: 50 },
      { word: 'E', count: 20 },
    ],
    topCharactersNoSpace: [{ word: 'E', count: 20 }],
    struggleWords: [],
    wordGraph: { nodes: [], edges: [] },
    wordGraphNoStopWords: { nodes: [], edges: [] },
  });

  const wordsScene = html.match(/data-scene="words-10"[\s\S]*?<\/g>/)?.[0] ?? '';
  const charactersScene = html.match(/data-scene="characters-10"[\s\S]*?<\/g>/)?.[0] ?? '';
  const noSpaceScene = html.match(/data-scene="characters-no-space-10"[\s\S]*?<\/g>/)?.[0] ?? '';

  assert.match(wordsScene, />the</);
  assert.match(charactersScene, />Space</);
  assert.match(charactersScene, />E</);
  assert.doesNotMatch(noSpaceScene, />Space</);
  assert.match(noSpaceScene, />E</);
});

test('renderDashboardPage includes a "Struggle" wheel tab', () => {
  const html = renderDashboardPage({ topWords: [], topWordsNoStopWords: [], topCharacters: [], topCharactersNoSpace: [], struggleWords: [], wordGraph: { nodes: [], edges: [] },
    wordGraphNoStopWords: { nodes: [], edges: [] }, });
  assert.match(html, /data-angle="72">Struggle</);
});

test('renderDashboardPage renders struggle words as bars with a tooltip of the raw timing/backspace numbers', () => {
  const html = renderDashboardPage({
    topWords: [],
    topWordsNoStopWords: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [
      { word: 'necessary', occurrences: 4, medianDeltaMs: 412, avgBackspaces: 2.5, score: 87 },
      { word: 'the', occurrences: 50, medianDeltaMs: 90, avgBackspaces: 0, score: 5 },
    ],
    wordGraph: { nodes: [], edges: [] },
    wordGraphNoStopWords: { nodes: [], edges: [] },
  });

  const struggleScene = html.match(/data-tab="Struggle"[\s\S]*?(?=data-tab="Sessions")/)?.[0] ?? '';
  assert.match(struggleScene, />necessary</);
  assert.match(struggleScene, />the</);
  assert.match(struggleScene, /412ms median gap/);
  assert.match(struggleScene, /2\.5 backspaces per attempt/);

  const rectCount = (struggleScene.match(/<rect class="bar-struggle"/g) ?? []).length;
  assert.equal(rectCount, 2);
});

// Regression guard: bar fills are plain CSS custom properties (--primary,
// --accent), not per-scene <linearGradient> ids — so the Insights and
// Struggle tabs can never collide the way duplicate gradient ids once did.
test('renderDashboardPage colors word bars and struggle bars with distinct, non-gradient fills', () => {
  const html = renderDashboardPage({
    topWords: [{ word: 'the', count: 10 }],
    topWordsNoStopWords: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [{ word: 'necessary', occurrences: 4, medianDeltaMs: 412, avgBackspaces: 2.5, score: 87 }],
    wordGraph: { nodes: [], edges: [] },
    wordGraphNoStopWords: { nodes: [], edges: [] },
  });
  assert.match(html, /\.bar\s*\{[^}]*fill:\s*var\(--primary\)/);
  assert.match(html, /\.bar-struggle\s*\{[^}]*fill:\s*var\(--accent\)/);
  assert.equal(html.includes('<linearGradient'), false);
});

test('renderDashboardPage shows an empty-state message when there are no eligible struggle words', () => {
  const html = renderDashboardPage({ topWords: [], topWordsNoStopWords: [], topCharacters: [], topCharactersNoSpace: [], struggleWords: [], wordGraph: { nodes: [], edges: [] },
    wordGraphNoStopWords: { nodes: [], edges: [] }, });
  assert.match(html, /Not enough repeated words yet/);
});

test('renderDashboardPage includes a "Graph" wheel tab', () => {
  const html = renderDashboardPage({
    topWords: [],
    topWordsNoStopWords: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
    wordGraph: { nodes: [], edges: [] },
    wordGraphNoStopWords: { nodes: [], edges: [] },
  });
  assert.match(html, />Graph</);
});

test('renderDashboardPage renders one circle per graph node and one line per graph edge', () => {
  const html = renderDashboardPage({
    topWords: [],
    topWordsNoStopWords: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
    wordGraph: {
      nodes: [
        { word: 'the', count: 50 },
        { word: 'fox', count: 10 },
        { word: 'dog', count: 8 },
      ],
      edges: [
        { a: 'the', b: 'fox', weight: 5 },
        { a: 'fox', b: 'dog', weight: 3 },
      ],
    },
    wordGraphNoStopWords: { nodes: [], edges: [] },
  });

  const graphScene = html.match(/data-tab="Graph"[\s\S]*$/)?.[0] ?? '';
  const circleCount = (graphScene.match(/<circle class="graph-node"/g) ?? []).length;
  const lineCount = (graphScene.match(/<line class="graph-edge"/g) ?? []).length;
  assert.equal(circleCount, 3);
  assert.equal(lineCount, 2);
});

test('renderDashboardPage gives each graph node a hover tooltip with its word and count, no always-visible text label', () => {
  const html = renderDashboardPage({
    topWords: [],
    topWordsNoStopWords: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
    wordGraph: {
      nodes: [{ word: 'the', count: 50 }],
      edges: [],
    },
    wordGraphNoStopWords: { nodes: [], edges: [] },
  });
  const graphScene = html.match(/data-tab="Graph"[\s\S]*$/)?.[0] ?? '';
  assert.match(graphScene, /<title>the: 50<\/title>/);
});

test('renderDashboardPage wraps the graph nodes/edges in a transformable viewport group', () => {
  const html = renderDashboardPage({
    topWords: [],
    topWordsNoStopWords: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
    wordGraph: {
      nodes: [{ word: 'the', count: 50 }],
      edges: [],
    },
    wordGraphNoStopWords: { nodes: [], edges: [] },
  });
  const graphScene = html.match(/data-tab="Graph"[\s\S]*$/)?.[0] ?? '';
  assert.match(
    graphScene,
    /<svg class="graph-svg"[^>]*>[\s\S]*<g class="graph-viewport">[\s\S]*<circle class="graph-node"/,
  );
});

test('renderDashboardPage gives each graph node a hidden label carrying its word and radius', () => {
  const html = renderDashboardPage({
    topWords: [],
    topWordsNoStopWords: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
    wordGraph: {
      nodes: [{ word: 'the', count: 50 }],
      edges: [],
    },
    wordGraphNoStopWords: { nodes: [], edges: [] },
  });
  const graphScene = html.match(/data-tab="Graph"[\s\S]*$/)?.[0] ?? '';
  assert.match(graphScene, /<g class="graph-node-group" data-radius="[0-9.]+" data-word="the"[^>]*>/);
  assert.match(graphScene, /<text class="graph-label"[^>]*style="display: none[^"]*"[^>]*>the<\/text>/);
});

test('renderDashboardPage scales each graph label\'s font size with its node radius, not a flat constant', () => {
  const html = renderDashboardPage({
    topWords: [],
    topWordsNoStopWords: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
    wordGraph: {
      nodes: [
        { word: 'the', count: 100 },
        { word: 'rare', count: 1 },
      ],
      edges: [{ a: 'the', b: 'rare', weight: 5 }],
    },
    wordGraphNoStopWords: { nodes: [], edges: [] },
  });
  const graphScene = html.match(/data-tab="Graph"[\s\S]*$/)?.[0] ?? '';
  const bigGroup = graphScene.match(/<g class="graph-node-group" data-radius="([0-9.]+)" data-word="the" data-font-size="([0-9.]+)">/);
  const smallGroup = graphScene.match(/<g class="graph-node-group" data-radius="([0-9.]+)" data-word="rare" data-font-size="([0-9.]+)">/);
  assert.ok(bigGroup, 'expected a graph-node-group for "the"');
  assert.ok(smallGroup, 'expected a graph-node-group for "rare"');
  const bigFontSize = Number.parseFloat(bigGroup![2]);
  const smallFontSize = Number.parseFloat(smallGroup![2]);
  assert.ok(bigFontSize > smallFontSize, `expected the bigger node's font (${bigFontSize}) to exceed the smaller node's (${smallFontSize})`);
  assert.match(graphScene, new RegExp(`<text class="graph-label"[^>]*font-size: ${bigGroup![2]}px[^"]*"[^>]*>the</text>`));
});

test('renderDashboardPage shows an empty-state message on the Graph tab when there are no nodes', () => {
  const html = renderDashboardPage({
    topWords: [],
    topWordsNoStopWords: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
    wordGraph: { nodes: [], edges: [] },
    wordGraphNoStopWords: { nodes: [], edges: [] },
  });
  const graphScene = html.match(/data-tab="Graph"[\s\S]*$/)?.[0] ?? '';
  assert.match(graphScene, /Not enough word data yet/);
});

test('renderDashboardPage renders a "hide stop words" toggle on the Graph tab, defaulting to the with-stop-words scene visible', () => {
  const html = renderDashboardPage({
    topWords: [],
    topWordsNoStopWords: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
    wordGraph: { nodes: [{ word: 'the', count: 10 }, { word: 'fox', count: 5 }], edges: [{ a: 'the', b: 'fox', weight: 3 }] },
    wordGraphNoStopWords: { nodes: [{ word: 'fox', count: 5 }, { word: 'dog', count: 4 }], edges: [{ a: 'fox', b: 'dog', weight: 2 }] },
  });
  const graphScene = html.match(/data-tab="Graph"[\s\S]*$/)?.[0] ?? '';
  assert.match(graphScene, /class="hide-graph-stopwords-checkbox"/);

  const withStopWordsScene = graphScene.match(/data-graph-scene="graph"[\s\S]*?<\/svg>/)?.[0] ?? '';
  const noStopWordsScene = graphScene.match(/data-graph-scene="graph-no-stopwords"[\s\S]*?<\/svg>/)?.[0] ?? '';
  assert.match(withStopWordsScene, /style="display: block"/);
  assert.match(noStopWordsScene, /style="display: none"/);
});

test('renderDashboardPage renders the with-stop-words and no-stop-words graphs as distinct scenes with their own node sets', () => {
  const html = renderDashboardPage({
    topWords: [],
    topWordsNoStopWords: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
    wordGraph: {
      nodes: [{ word: 'the', count: 10 }, { word: 'fox', count: 5 }],
      edges: [{ a: 'the', b: 'fox', weight: 3 }],
    },
    wordGraphNoStopWords: {
      nodes: [{ word: 'fox', count: 5 }, { word: 'dog', count: 4 }],
      edges: [{ a: 'fox', b: 'dog', weight: 2 }],
    },
  });
  const withStopWordsScene = html.match(/data-graph-scene="graph"[\s\S]*?<\/svg>/)?.[0] ?? '';
  const noStopWordsScene = html.match(/data-graph-scene="graph-no-stopwords"[\s\S]*?<\/svg>/)?.[0] ?? '';

  assert.match(withStopWordsScene, /data-word="the"/);
  assert.doesNotMatch(noStopWordsScene, /data-word="the"/);
  assert.match(noStopWordsScene, /data-word="dog"/);
  assert.doesNotMatch(withStopWordsScene, /data-word="dog"/);
});

test('renderDashboardPage shows its own empty-state message on the no-stop-words graph scene when it alone has no nodes', () => {
  const html = renderDashboardPage({
    topWords: [],
    topWordsNoStopWords: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
    wordGraph: { nodes: [{ word: 'the', count: 10 }, { word: 'it', count: 5 }], edges: [{ a: 'the', b: 'it', weight: 3 }] },
    wordGraphNoStopWords: { nodes: [], edges: [] },
  });
  const noStopWordsScene = html.match(/data-graph-scene="graph-no-stopwords"[\s\S]*/)?.[0] ?? '';
  assert.match(noStopWordsScene, /Not enough word data yet/);
});
