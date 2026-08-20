import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderDashboardPage } from '../web/page';

test('renderDashboardPage renders a complete HTML document with the title and one bar per word', () => {
  const html = renderDashboardPage([
    { word: 'the', count: 800 },
    { word: 'or', count: 400 },
    { word: 'and', count: 300 },
  ]);

  assert.match(html, /<!DOCTYPE html>/i);
  assert.match(html, /<svg/);
  assert.match(html, /Keystroke/);
  assert.match(html, />Words</);

  const rectCount = (html.match(/<rect class="bar"/g) ?? []).length;
  assert.equal(rectCount, 3);

  assert.match(html, />the</);
  assert.match(html, />or</);
  assert.match(html, />and</);
});

test('renderDashboardPage renders the inert "All time" and chart-toggle placeholders', () => {
  const html = renderDashboardPage([{ word: 'the', count: 10 }]);
  assert.match(html, /All time/);
  assert.match(html, /class="icon-chip"/);
});

test('renderDashboardPage escapes special characters in word labels', () => {
  const html = renderDashboardPage([{ word: '<script>&"', count: 5 }]);
  assert.match(html, /&lt;script&gt;&amp;&quot;/);
  assert.equal(html.includes('<script>&"'), false);
});

test('renderDashboardPage handles an empty word list without throwing', () => {
  const html = renderDashboardPage([]);
  assert.match(html, /<!DOCTYPE html>/i);
  const rectCount = (html.match(/<rect class="bar"/g) ?? []).length;
  assert.equal(rectCount, 0);
});
