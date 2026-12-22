import { test } from 'node:test';
import assert from 'node:assert/strict';
import { THEMES, DEFAULT_THEME, renderThemeStyles } from '../web/themes';

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('charcoal is the default theme and is styled without any data-theme attribute', () => {
  assert.equal(DEFAULT_THEME.id, 'charcoal');
  assert.match(renderThemeStyles(), /^\s*:root \{[^}]*--bg: #171717;/);
});

// 4.5:1 is WCAG AA for normal text. primary counts as text because links
// and day dividers are set in it. Struggle bars are graphics, which need 3:1.
test('every theme keeps its text readable on both the page and raised surfaces', () => {
  for (const theme of THEMES) {
    const t = theme.tokens;
    for (const key of ['text', 'textMuted', 'primary', 'accentText'] as const) {
      for (const ground of ['bg', 'surface'] as const) {
        const ratio = contrast(t[key], t[ground]);
        assert.ok(ratio >= 4.5, `${theme.id}: ${key} on ${ground} is ${ratio.toFixed(2)}:1`);
      }
    }
    assert.ok(contrast(t.accent, t.bg) >= 3, `${theme.id}: struggle bars`);
    assert.ok(contrast('#ffffff', t.primaryStrong) >= 4.5, `${theme.id}: white hub label`);
  }
});
