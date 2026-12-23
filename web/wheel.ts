import { escapeXml } from './html';

// Drawing units, scaled to whatever size the stylesheet gives the wheel.
const SIZE = 400;
const LABEL_RADIUS = 160;
// Half the arc each label is centred on, leaving the longest name room to curve
// without running into its neighbour.
const LABEL_ARC_SPAN = 55;

// Measured like a CSS rotation: 0 at the top, growing clockwise.
function arcPoint(degrees: number): string {
  const radians = (degrees * Math.PI) / 180;
  const x = SIZE / 2 + LABEL_RADIUS * Math.sin(radians);
  const y = SIZE / 2 - LABEL_RADIUS * Math.cos(radians);
  return `${x.toFixed(2)} ${y.toFixed(2)}`;
}

// Each label rides a circular path, so its letters curve with the rim.
export function renderWheel(tabNames: readonly string[]): string {
  const step = 360 / tabNames.length;
  const arcs = tabNames.map((_name, index) => {
    const angle = index * step;
    return `<path id="spoke-arc-${index}" d="M ${arcPoint(angle - LABEL_ARC_SPAN)} A ${LABEL_RADIUS} ${LABEL_RADIUS} 0 0 1 ${arcPoint(angle + LABEL_ARC_SPAN)}" />`;
  });
  const labels = tabNames.map((name, index) => {
    const text = escapeXml(name);
    return `
      <text class="spoke-label" data-angle="${index * step}" text-anchor="middle" dominant-baseline="middle"><title>${text}</title><textPath href="#spoke-arc-${index}" startOffset="50%">${text}</textPath></text>`;
  });
  return `<nav aria-label="Dashboard views">
  <div class="wheel" role="button" tabindex="0" aria-label="Click the left or right side, or press an arrow key, to spin between dashboards">
    <svg class="wheel-labels" viewBox="0 0 ${SIZE} ${SIZE}">
      <defs>${arcs.join('')}</defs>${labels.join('')}
    </svg>
  </div>
  <div class="wheel-hint">Click either side to switch views</div>
  </nav>`;
}
