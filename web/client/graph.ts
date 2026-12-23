import { viewSceneId } from '../scenes';
import { closest, find, findAll, showOnly, toSvgPoint } from './dom';
import { setUpCheckbox, wordView } from './filters';

const MIN_SCALE = 0.5;
const MAX_SCALE = 4;
const ZOOM_FACTOR = 1.1;

interface Point {
  x: number;
  y: number;
}

// Mouse, pen and touch all arrive as pointer events, so one pointer pans and
// two pinch without separate code for touch.
function setUpZoom(svg: SVGSVGElement): void {
  const viewport = find<SVGGElement>('.graph-viewport', svg);
  // The pointers that are down, by id, at their last position.
  const pointers = new Map<number, Point>();
  let scale = 1;
  let offset: Point = { x: 0, y: 0 };

  function draw(): void {
    viewport.setAttribute('transform', `translate(${offset.x},${offset.y}) scale(${scale})`);
  }

  // Whatever is under `point` stays put.
  function zoomAt(point: Point, factor: number): void {
    const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * factor));
    offset = {
      x: point.x - ((point.x - offset.x) / scale) * next,
      y: point.y - ((point.y - offset.y) / scale) * next,
    };
    scale = next;
  }

  // The middle of the pointers, and how far apart they are.
  function measure(): { center: Point; spread: number } {
    const [a, b = a] = pointers.values();
    return {
      center: toSvgPoint(svg, (a.x + b.x) / 2, (a.y + b.y) / 2),
      spread: Math.hypot(a.x - b.x, a.y - b.y),
    };
  }

  svg.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      zoomAt(toSvgPoint(svg, event.clientX, event.clientY), event.deltaY < 0 ? ZOOM_FACTOR : 1 / ZOOM_FACTOR);
      draw();
    },
    { passive: false },
  );
  svg.addEventListener('pointerdown', (event) => {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  });
  // On window, so a drag that leaves the graph keeps going.
  window.addEventListener('pointermove', (event) => {
    if (!pointers.has(event.pointerId)) {
      return;
    }
    const before = measure();
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const after = measure();
    offset = { x: offset.x + after.center.x - before.center.x, y: offset.y + after.center.y - before.center.y };
    if (before.spread > 0 && after.spread > 0) {
      zoomAt(after.center, after.spread / before.spread);
    }
    draw();
  });
  for (const type of ['pointerup', 'pointercancel'] as const) {
    window.addEventListener(type, (event) => pointers.delete(event.pointerId));
  }
}

// Fitting the whole wide layout into an upright phone would shrink every word
// to a dot, so there it fills the height and starts on the middle.
function fitToScreen(svgs: SVGSVGElement[]): void {
  // The width is the one where styles.css switches to its narrow layout.
  const isUprightPhone = window.matchMedia('(max-width: 720px) and (orientation: portrait)');
  function fit(): void {
    for (const svg of svgs) {
      svg.setAttribute('preserveAspectRatio', isUprightPhone.matches ? 'xMidYMid slice' : 'xMidYMid meet');
    }
  }
  isUprightPhone.addEventListener('change', fit);
  fit();
}

// Names the hovered word above the graph and blurs the other clusters. Outside
// the svg, so no dot can cover it. It hides on zoom and drag rather than
// following a dot that is moving away.
function setUpWordTip(panel: HTMLElement): void {
  const tip = document.createElement('div');
  tip.className = 'graph-tip';
  document.body.append(tip);

  function clear(): void {
    tip.classList.remove('show');
    for (const element of findAll('.satellite-hover, .graph-cluster.active', panel)) {
      element.classList.remove('satellite-hover', 'active');
    }
  }

  document.addEventListener('mouseover', (event) => {
    clear();
    const satellite = closest(event, '.graph-satellite');
    if (satellite === null) {
      return;
    }
    const dot = find<SVGCircleElement>('circle', satellite).getBoundingClientRect();
    tip.textContent = satellite.dataset.word ?? '';
    tip.style.left = `${dot.left + dot.width / 2}px`;
    tip.style.top = `${dot.top}px`;
    tip.classList.add('show');
    satellite.closest('.graph-cluster')?.classList.add('active');
    satellite.closest('.graph-svg')?.classList.add('satellite-hover');
  });
  document.addEventListener('wheel', clear, { passive: true });
  // Not mousedown: a tap sends that after mouseover, which would hide the word
  // the same tap had just shown.
  document.addEventListener('pointerdown', clear);
}

export function setUpGraph(): void {
  const panel = find('.tab-panel[data-tab="Graph"]');
  const svgs = findAll<SVGSVGElement>('.graph-svg', panel);
  svgs.forEach(setUpZoom);
  fitToScreen(svgs);
  setUpWordTip(panel);

  const scenes = findAll('[data-graph-scene]', panel);
  const render = () =>
    showOnly(scenes, 'data-graph-scene', viewSceneId('graph', wordView(hideStopWords.checked, hideSingles.checked)));
  const hideStopWords = setUpCheckbox('.hide-graph-stopwords-checkbox', render);
  const hideSingles = setUpCheckbox('.hide-graph-singles-checkbox', render);
}
