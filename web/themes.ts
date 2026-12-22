// The dashboard's colour themes, as plain data. Every colour the page uses
// comes from one of these tokens, so adding a theme means adding an entry here
// and nothing else: the stylesheet and the picker are both derived from it.

export interface ThemeTokens {
  bg: string;
  surface: string;
  border: string;
  text: string;
  textMuted: string;
  // Frequency: bars, graph, links and focus rings.
  primary: string;
  // Graph hubs. Has to carry a white label in every theme.
  primaryStrong: string;
  // Struggle bars.
  accent: string;
  // The same hue for small text (key counts, unreadable files), which needs
  // more contrast than a bar does.
  accentText: string;
  // The other bars while one is hovered. Explicit colours rather than an
  // opacity, because fading blueprint's yellow over blue turned it olive, and
  // because see-through bars would show the page's ruled lines.
  primaryDim: string;
  accentDim: string;
  // A CSS background-image drawn behind the whole page, or 'none'.
  pagePattern: string;
}

export interface Theme {
  id: string;
  label: string;
  colorScheme: 'light' | 'dark';
  // The picker's dot.
  swatch: string;
  tokens: ThemeTokens;
}

// Paper's rules are one header-height apart, so the first lands on the header's
// border instead of running just beside it. Blueprint's squares are a third of
// that, for the same reason.
const PAPER_RULE_SPACING = 78;
const BLUEPRINT_GRID_SPACING = PAPER_RULE_SPACING / 3;

function ruledLines(direction: 'to bottom' | 'to right', spacing: number, color: string): string {
  return `repeating-linear-gradient(${direction}, transparent 0 ${spacing - 1}px, ${color} ${spacing - 1}px ${spacing}px)`;
}

// The first entry is the default for anyone who hasn't picked one.
export const THEMES: readonly [Theme, ...Theme[]] = [
  {
    id: 'charcoal',
    label: 'Charcoal',
    colorScheme: 'dark',
    swatch: '#3a3a3a',
    tokens: {
      bg: '#171717',
      surface: '#242424',
      border: 'rgba(255, 255, 255, 0.13)',
      text: '#ececec',
      textMuted: '#a3a3a3',
      primary: '#6e93dd',
      primaryStrong: '#3e63b0',
      accent: '#d98e2b',
      accentText: '#d98e2b',
      primaryDim: '#2f3a4e',
      accentDim: '#4d381d',
      pagePattern: 'none',
    },
  },
  {
    id: 'paper',
    label: 'Lined paper',
    colorScheme: 'light',
    swatch: '#ffffff',
    tokens: {
      bg: '#ffffff',
      surface: '#f0f1f2',
      // Stronger than it needs to be on plain white, so chart gridlines stand
      // apart from the ruled lines behind them.
      border: 'rgba(0, 0, 0, 0.3)',
      text: '#16181a',
      textMuted: '#565b60',
      primary: '#1d4ed0',
      primaryStrong: '#16399a',
      accent: '#e35117',
      accentText: '#b83d0c',
      primaryDim: '#c0cef2',
      accentDim: '#f7cbb9',
      pagePattern: ruledLines('to bottom', PAPER_RULE_SPACING, '#e3e8ef'),
    },
  },
  {
    id: 'blueprint',
    label: 'Blueprint',
    colorScheme: 'dark',
    swatch: '#1c4870',
    tokens: {
      bg: '#1c4870',
      surface: '#235583',
      border: 'rgba(255, 255, 255, 0.24)',
      text: '#ffffff',
      textMuted: '#c6d8e8',
      primary: '#b9d8f2',
      primaryStrong: '#0f2f4d',
      accent: '#f4c542',
      accentText: '#f4c542',
      primaryDim: '#487094',
      accentDim: '#a88a3c',
      // Fine squares with a heavier line every fifth, like drafting paper. The
      // two sets overlap, which is what makes every fifth line brighter.
      pagePattern: [
        ruledLines('to bottom', BLUEPRINT_GRID_SPACING * 5, 'rgba(255, 255, 255, 0.07)'),
        ruledLines('to right', BLUEPRINT_GRID_SPACING * 5, 'rgba(255, 255, 255, 0.07)'),
        ruledLines('to bottom', BLUEPRINT_GRID_SPACING, 'rgba(255, 255, 255, 0.05)'),
        ruledLines('to right', BLUEPRINT_GRID_SPACING, 'rgba(255, 255, 255, 0.05)'),
      ].join(', '),
    },
  },
];

export const DEFAULT_THEME = THEMES[0];

function declarations(theme: Theme): string {
  const t = theme.tokens;
  return `
    color-scheme: ${theme.colorScheme};
    --bg: ${t.bg};
    --surface: ${t.surface};
    --border: ${t.border};
    --text: ${t.text};
    --text-muted: ${t.textMuted};
    --primary: ${t.primary};
    --primary-strong: ${t.primaryStrong};
    --accent: ${t.accent};
    --accent-text: ${t.accentText};
    --primary-dim: ${t.primaryDim};
    --accent-dim: ${t.accentDim};
    --page-pattern: ${t.pagePattern};`;
}

// The default theme sits on bare :root, so the page is fully styled even if
// the script that applies a saved choice never runs.
export function renderThemeStyles(): string {
  return THEMES.map((theme) => {
    const selector = theme === DEFAULT_THEME ? ':root' : `:root[data-theme='${theme.id}']`;
    return `  ${selector} {${declarations(theme)}
  }`;
  }).join('\n');
}
