import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildSync } from 'esbuild';
import { loadFontFaceCss } from './fonts';

// The parts of the page that don't depend on the recordings. They are inlined
// so the page stays one self-contained response.
export interface PageAssets {
  css: string;
  // Runs before the body is drawn.
  headScript: string;
  script: string;
}

// The browser code is TypeScript like the rest and is bundled here, when the
// server starts, so there is still no build step to run or output to keep.
function bundle(entryPoint: string): string {
  const { outputFiles } = buildSync({
    entryPoints: [join(import.meta.dirname, 'client', entryPoint)],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    charset: 'utf8',
    write: false,
  });
  return outputFiles[0].text;
}

let assets: PageAssets | undefined;

export function loadPageAssets(): PageAssets {
  assets ??= {
    css: `${loadFontFaceCss()}\n${readFileSync(join(import.meta.dirname, 'styles.css'), 'utf8')}`,
    headScript: bundle('restoreTheme.ts'),
    script: bundle('main.ts'),
  };
  return assets;
}
