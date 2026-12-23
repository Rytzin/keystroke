import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadFontFaceCss } from '../web/fonts';
import { buildDashboardHtml } from '../web/server';
import { tempDir } from './helpers';

function withEmptyDir(run: (dir: string) => void): void {
  const dir = tempDir();
  run(dir);
}

test('every bundled font face is embedded as real WOFF2 data', () => {
  const css = loadFontFaceCss();
  const faces = [
    ...css.matchAll(/font-family: '([^']+)'; font-style: normal; font-weight: (\d+);.*?base64,([^)]+)\)/g),
  ];

  assert.deepEqual(
    faces.map(([, family, weight]) => `${family} ${weight}`),
    ['Fira Sans 400', 'Fira Sans 500', 'Fira Sans 600', 'Fira Code 500', 'Fira Code 600'],
  );
  for (const [, , , data] of faces) {
    assert.equal(Buffer.from(data, 'base64').subarray(0, 4).toString('latin1'), 'wOF2');
  }
});

test('missing font files leave the system fonts instead of failing', () => {
  withEmptyDir((dir) => assert.equal(loadFontFaceCss(dir), ''));
});

// The README promises this: a page showing everything the user typed must not
// contact anyone. The only URLs allowed are XML namespaces, which are names
// and are never fetched.
test('the served dashboard embeds its fonts and refers to no outside address', () => {
  withEmptyDir((dir) => {
    const html = buildDashboardHtml(dir);

    assert.ok(html.includes(loadFontFaceCss()));
    const urls = (html.match(/(?:https?:)?\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+[^\s"'<>)]*/gi) ?? []).filter(
      (url) => !url.startsWith('http://www.w3.org/'),
    );
    assert.deepEqual(urls, []);
  });
});
