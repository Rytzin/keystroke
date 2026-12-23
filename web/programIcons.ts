import { programFoldKey } from '../viewer/programName';
import { escapeXml } from './html';

// Program fold key -> PNG data URI.
export type ProgramIcons = ReadonlyMap<string, string>;

// Deterministic hue from the program name, so a program without an icon keeps
// the same colour on every render.
function fallbackHue(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 360;
}

export function renderIconFallback(process: string): string {
  const initial = escapeXml(process.slice(0, 1)) || '?';
  return `<span class="program-icon program-icon-fallback" style="--tint: hsl(${fallbackHue(process)} 45% 42%)" aria-hidden="true">${initial}</span>`;
}

export function renderProgramIcon(process: string, icons: ProgramIcons): string {
  const icon = icons.get(programFoldKey(process));
  return icon === undefined
    ? renderIconFallback(process)
    : `<img class="program-icon" src="${escapeXml(icon)}" alt="" width="20" height="20" />`;
}

// For the Sessions tab, whose thousands of rows repeat the same few programs.
// An <img> per row would send each icon hundreds of times over, so each is sent
// once as a CSS rule instead, under a numbered class name.
export class IconSheet {
  private readonly classNames = new Map<string, string>();
  private readonly rules: string[] = [];

  constructor(private readonly icons: ProgramIcons) {}

  render(process: string): string {
    const foldKey = programFoldKey(process);
    const icon = this.icons.get(foldKey);
    if (icon === undefined) {
      return renderIconFallback(process);
    }
    let className = this.classNames.get(foldKey);
    if (className === undefined) {
      className = `span-icon-${this.classNames.size}`;
      this.classNames.set(foldKey, className);
      this.rules.push(`.${className}{background-image:url("${icon}")}`);
    }
    return `<span class="program-icon span-icon ${className}" aria-hidden="true"></span>`;
  }

  // Emitted after the rows, once every icon actually used is known.
  styleTag(): string {
    return this.rules.length === 0 ? '' : `<style>${this.rules.join('')}</style>`;
  }
}

