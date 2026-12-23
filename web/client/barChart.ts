import {
  CHART_HEIGHT,
  DEFAULT_PLOT_WIDTH,
  LABEL_Y,
  PLOT,
  clampWindow,
  layoutBars,
  zoomWindow,
  type BarWindow,
} from '../chart';
import { closest, createSvg, find, findAll, setAttributes, showOnly, toSvgPoint } from './dom';

const ZOOM_FACTOR = 1.1;
const DRAG_THRESHOLD_PX = 3;
const MIN_PLOT_WIDTH = 240;

export type ReadoutText = Record<string, string>;

export interface BarChart {
  // Shows one scene, unzoomed, with at most `limit` bars. Also called to pick up
  // scenes that were replaced.
  showScene(id: string, limit?: number): void;
}

// A bar chart that zooms, pans, fits its panel and describes the hovered bar.
// `describe` returns the readout's texts for a bar, by field.
export function setUpBarChart(
  panel: HTMLElement,
  describe: (bar: DOMStringMap, scene: SVGGElement) => ReadoutText,
): BarChart {
  const svg = find<SVGSVGElement>('.chart-svg', panel);
  const clipRect = find<SVGRectElement>('clipPath rect', svg);
  const status = find('.zoom-status', panel);
  const readoutFields = findAll('[data-readout-field]', panel);

  let scene = find<SVGGElement>('.chart-scene', svg);
  let bars: SVGGElement[] = [];
  let labels: SVGTextElement[] = [];
  let win: BarWindow = { start: 0, count: 0 };
  let plotWidth = DEFAULT_PLOT_WIDTH;

  // ---- drawing ----

  function drawStatus(): void {
    if (win.count >= bars.length) {
      status.textContent = 'Scroll to zoom, drag to pan';
      return;
    }
    const first = Math.round(win.start) + 1;
    const last = Math.min(bars.length, Math.round(win.start + win.count));
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'zoom-reset';
    reset.textContent = 'Reset';
    reset.addEventListener('click', resetZoom);
    status.replaceChildren(`#${first}–${last} of ${bars.length} `, reset);
  }

  function draw(): void {
    const counts = bars.map((bar) => Number(bar.dataset.count));
    const layout = layoutBars(counts, win, plotWidth);

    find<SVGGElement>('.gridlines', scene).replaceChildren(
      ...layout.ticks.flatMap(({ value, y }) => [
        createSvg('line', { class: 'gridline', x1: PLOT.left, x2: PLOT.left + plotWidth, y1: y, y2: y }),
        createSvg('text', { class: 'axis-label', x: PLOT.left - 10, y: y + 4, 'text-anchor': 'end' }, String(value)),
      ]),
    );

    layout.bars.forEach((box, index) => {
      const bar = bars[index];
      const label = labels[index];
      bar.style.display = box === null ? 'none' : '';
      label.style.display = box?.isLabelled ? '' : 'none';
      if (box === null) {
        return;
      }
      const { x, y, width, height } = box;
      setAttributes(find<SVGRectElement>('.bar, .bar-struggle', bar), { x, y, width, height });
      setAttributes(find<SVGRectElement>('.bar-hit', bar), { x, width });
      const center = x + width / 2;
      setAttributes(label, { x: center, y: LABEL_Y, transform: `rotate(-45 ${center} ${LABEL_Y})` });
    });
    drawStatus();
  }

  let isDrawScheduled = false;
  function setWindow(next: BarWindow): void {
    win = next;
    if (!isDrawScheduled) {
      isDrawScheduled = true;
      requestAnimationFrame(() => {
        isDrawScheduled = false;
        draw();
      });
    }
  }

  function resetZoom(): void {
    win = { start: 0, count: bars.length };
    draw();
  }

  // Gives the drawing the shape of the space it has. Scaling it to fit would
  // leave empty sides, and stretching it would distort the text.
  function fitToPanel(): void {
    const { width, height } = svg.getBoundingClientRect();
    if (width === 0 || height === 0) {
      return; // On a hidden tab. The observer fires again when it is shown.
    }
    const next = Math.max(MIN_PLOT_WIDTH, (CHART_HEIGHT * width) / height - PLOT.left - PLOT.right);
    if (Math.abs(next - plotWidth) < 0.5) {
      return;
    }
    plotWidth = next;
    svg.setAttribute('viewBox', `0 0 ${PLOT.left + plotWidth + PLOT.right} ${CHART_HEIGHT}`);
    clipRect.setAttribute('width', String(plotWidth));
    draw();
  }

  // ---- readout ----

  function setReadout(text: ReadoutText): void {
    for (const field of readoutFields) {
      field.textContent = text[field.dataset.readoutField ?? ''] ?? '—';
    }
  }

  function highlight(active: Element | null): void {
    scene.classList.toggle('is-hovering', active !== null);
    for (const bar of bars) {
      bar.classList.toggle('is-active', bar === active);
    }
  }

  function clearReadout(): void {
    highlight(null);
    setReadout({});
  }

  svg.addEventListener('mouseover', (event) => {
    const bar = closest(event, '.bar-group');
    if (bar === null) {
      clearReadout();
      return;
    }
    highlight(bar);
    setReadout(describe(bar.dataset, scene));
  });
  svg.addEventListener('mouseleave', clearReadout);

  // ---- zooming and panning ----

  svg.addEventListener(
    'wheel',
    (event) => {
      if (bars.length === 0) {
        return;
      }
      event.preventDefault();
      const { x } = toSvgPoint(svg, event.clientX, event.clientY);
      const anchor = Math.max(0, Math.min(1, (x - PLOT.left) / plotWidth));
      setWindow(zoomWindow(win, bars.length, event.deltaY < 0 ? 1 / ZOOM_FACTOR : ZOOM_FACTOR, anchor));
    },
    { passive: false },
  );

  let drag: { clientX: number; start: number; hasMoved: boolean } | null = null;
  svg.addEventListener('mousedown', (event) => {
    drag = { clientX: event.clientX, start: win.start, hasMoved: false };
    svg.classList.add('is-panning');
  });
  // On window, so a drag that leaves the chart keeps going.
  window.addEventListener('mousemove', (event) => {
    if (drag === null) {
      return;
    }
    drag.hasMoved ||= Math.abs(event.clientX - drag.clientX) > DRAG_THRESHOLD_PX;
    if (drag.hasMoved) {
      const moved = toSvgPoint(svg, event.clientX, 0).x - toSvgPoint(svg, drag.clientX, 0).x;
      const start = drag.start - (moved * win.count) / plotWidth;
      setWindow(clampWindow({ start, count: win.count }, bars.length));
    }
  });
  window.addEventListener('mouseup', () => {
    drag = null;
    svg.classList.remove('is-panning');
  });
  svg.addEventListener('dblclick', (event) => {
    event.preventDefault();
    resetZoom();
  });

  svg.addEventListener('keydown', (event) => {
    const moveBy = (step: number) => clampWindow({ start: win.start + step, count: win.count }, bars.length);
    const zoomBy = (factor: number) => zoomWindow(win, bars.length, factor, 0.5);
    const actions: Record<string, () => BarWindow> = {
      Escape: () => ({ start: 0, count: bars.length }),
      ArrowLeft: () => moveBy(-1),
      ArrowRight: () => moveBy(1),
      '+': () => zoomBy(1 / ZOOM_FACTOR),
      '=': () => zoomBy(1 / ZOOM_FACTOR),
      '-': () => zoomBy(ZOOM_FACTOR),
    };
    const action = actions[event.key];
    if (action !== undefined && bars.length > 0) {
      event.preventDefault();
      setWindow(action());
    }
  });

  new ResizeObserver(fitToPanel).observe(svg);

  return {
    showScene(id, limit = Infinity) {
      // Hiding a scene doesn't reliably send mouseleave.
      clearReadout();
      showOnly(findAll<SVGGElement>('.chart-scene', svg), 'data-scene', id);
      scene = find<SVGGElement>(`[data-scene="${id}"]`, svg);
      const allBars = findAll<SVGGElement>('.bar-group', scene);
      const allLabels = findAll<SVGTextElement>('.word-label', scene);
      for (const element of [...allBars.slice(limit), ...allLabels.slice(limit)]) {
        element.style.display = 'none';
      }
      bars = allBars.slice(0, limit);
      labels = allLabels.slice(0, limit);
      resetZoom();
    },
  };
}
