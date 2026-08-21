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
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
  });

  assert.match(html, /<!DOCTYPE html>/i);
  assert.match(html, /<svg/);
  assert.match(html, /Keystroke/);
  assert.match(html, />Insights</);

  const rectCount = (html.match(/<rect class="bar"/g) ?? []).length;
  assert.equal(rectCount, 3);

  assert.match(html, />the</);
  assert.match(html, />or</);
  assert.match(html, />and</);
});

test('renderDashboardPage renders the inert "All time" and chart-toggle placeholders', () => {
  const html = renderDashboardPage({
    topWords: [{ word: 'the', count: 10 }],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
  });
  assert.match(html, /All time/);
  assert.match(html, /class="icon-chip"/);
});

test('renderDashboardPage escapes special characters in word labels', () => {
  const html = renderDashboardPage({
    topWords: [{ word: '<script>&"', count: 5 }],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [],
  });
  assert.match(html, /&lt;script&gt;&amp;&quot;/);
  assert.equal(html.includes('<script>&"'), false);
});

test('renderDashboardPage handles an empty word list without throwing', () => {
  const html = renderDashboardPage({ topWords: [], topCharacters: [], topCharactersNoSpace: [], struggleWords: [] });
  assert.match(html, /<!DOCTYPE html>/i);
  const rectCount = (html.match(/<rect class="bar"/g) ?? []).length;
  assert.equal(rectCount, 0);
});

test('renderDashboardPage renders the Words/Characters toggle and a "hide space" option', () => {
  const html = renderDashboardPage({
    topWords: [{ word: 'the', count: 10 }],
    topCharacters: [{ word: 'Space', count: 50 }],
    topCharactersNoSpace: [],
    struggleWords: [],
  });
  assert.match(html, /class="chart-controls"/);
  assert.match(html, /data-mode-button="words"/);
  assert.match(html, /data-mode-button="characters"/);
  assert.match(html, /class="hide-space-checkbox"/);
});

test('renderDashboardPage renders words, characters, and characters-no-space as separate chart scenes', () => {
  const html = renderDashboardPage({
    topWords: [{ word: 'the', count: 10 }],
    topCharacters: [
      { word: 'Space', count: 50 },
      { word: 'E', count: 20 },
    ],
    topCharactersNoSpace: [{ word: 'E', count: 20 }],
    struggleWords: [],
  });

  const wordsScene = html.match(/data-scene="words"[\s\S]*?<\/g>/)?.[0] ?? '';
  const charactersScene = html.match(/data-scene="characters"[\s\S]*?<\/g>/)?.[0] ?? '';
  const noSpaceScene = html.match(/data-scene="characters-no-space"[\s\S]*?<\/g>/)?.[0] ?? '';

  assert.match(wordsScene, />the</);
  assert.match(charactersScene, />Space</);
  assert.match(charactersScene, />E</);
  assert.doesNotMatch(noSpaceScene, />Space</);
  assert.match(noSpaceScene, />E</);
});

test('renderDashboardPage includes a "Struggle" wheel tab', () => {
  const html = renderDashboardPage({ topWords: [], topCharacters: [], topCharactersNoSpace: [], struggleWords: [] });
  assert.match(html, /data-angle="90">Struggle</);
});

test('renderDashboardPage renders struggle words as bars with a tooltip of the raw timing/backspace numbers', () => {
  const html = renderDashboardPage({
    topWords: [],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [
      { word: 'necessary', occurrences: 4, medianDeltaMs: 412, avgBackspaces: 2.5, score: 87 },
      { word: 'the', occurrences: 50, medianDeltaMs: 90, avgBackspaces: 0, score: 5 },
    ],
  });

  const struggleScene = html.match(/data-tab="Struggle"[\s\S]*?(?=data-tab="Sessions")/)?.[0] ?? '';
  assert.match(struggleScene, />necessary</);
  assert.match(struggleScene, />the</);
  assert.match(struggleScene, /412ms median gap/);
  assert.match(struggleScene, /2\.5 backspaces per attempt/);

  const rectCount = (struggleScene.match(/<rect class="bar-struggle"/g) ?? []).length;
  assert.equal(rectCount, 2);
});

// Regression guard: the Insights and Struggle tabs each render their own
// <svg><defs><linearGradient>, and a duplicate id across the two left the
// Struggle bars' fill unresolvable (and invisible) even though the markup
// and geometry were otherwise correct — HTML ids must be document-unique.
test('renderDashboardPage never reuses a <linearGradient> id across the page', () => {
  const html = renderDashboardPage({
    topWords: [{ word: 'the', count: 10 }],
    topCharacters: [],
    topCharactersNoSpace: [],
    struggleWords: [{ word: 'necessary', occurrences: 4, medianDeltaMs: 412, avgBackspaces: 2.5, score: 87 }],
  });
  const gradientIds = [...html.matchAll(/<linearGradient id="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(gradientIds.length >= 2);
  assert.equal(new Set(gradientIds).size, gradientIds.length, 'gradient ids must be unique across the whole page');
});

test('renderDashboardPage shows an empty-state message when there are no eligible struggle words', () => {
  const html = renderDashboardPage({ topWords: [], topCharacters: [], topCharactersNoSpace: [], struggleWords: [] });
  assert.match(html, /Not enough repeated words yet/);
});
