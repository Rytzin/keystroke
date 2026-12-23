import { WORD_VIEWS, type WordView } from '../../viewer/wordFilters';
import type { HubGraph } from '../../viewer/wordGraph';
import { computeHubLayout, type HubLayout, type HubLayoutCluster } from '../graphLayout';
import { escapeXml, renderCheckbox } from '../html';
import { viewSceneId } from '../scenes';

// Hub labels sit inside the hub circle: sized from the radius, then shrunk so a
// long word ("priority") still fits across it.
const HUB_LABEL_MIN_FONT = 9;
const HUB_LABEL_MAX_FONT = 20;
const HUB_LABEL_RADIUS_RATIO = 0.45;
const HUB_LABEL_PADDING = 6;
const CHAR_WIDTH_RATIO = 0.6; // average glyph width as a fraction of font-size
const SATELLITE_LABEL_GAP = 4;

function hubLabelFontSize(radius: number, word: string): number {
  const bySize = radius * HUB_LABEL_RADIUS_RATIO + 4;
  const toFit = (radius * 2 - HUB_LABEL_PADDING) / (Math.max(word.length, 1) * CHAR_WIDTH_RATIO);
  return Math.max(HUB_LABEL_MIN_FONT, Math.min(HUB_LABEL_MAX_FONT, bySize, toFit));
}

// Thicker, brighter lines for stronger links, relative to the strongest of their kind.
function linkStyle(weight: number, maxWeight: number, base: { width: number; opacity: number }): string {
  const strength = maxWeight > 0 ? weight / maxWeight : 0;
  return `stroke-width="${(base.width + 1.6 * strength).toFixed(2)}" opacity="${(base.opacity + 0.4 * strength).toFixed(2)}"`;
}

function renderHubLinks(layout: HubLayout): string {
  const byWord = new Map(layout.clusters.map((c) => [c.word, c]));
  const maxWeight = layout.links.reduce((m, l) => Math.max(m, l.weight), 0);
  return layout.links
    .map((link) => {
      const a = byWord.get(link.a);
      const b = byWord.get(link.b);
      if (!a || !b) return '';
      return `<line class="graph-link" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" ${linkStyle(link.weight, maxWeight, { width: 1, opacity: 0.12 })} />`;
    })
    .join('');
}

// Spokes first, then dots, then the hub on top, so a hub is never hidden
// under its own satellites. Labelled satellites put their word on the far side
// of the dot from the hub; the rest are named by the hover overlay (see
// client/graph.ts), which reads data-word.
function renderCluster(cluster: HubLayoutCluster): string {
  const maxWeight = cluster.satellites.reduce((m, s) => Math.max(m, s.weight), 0);
  const spokes = cluster.satellites
    .map(
      (s) =>
        `<line class="graph-spoke" x1="${cluster.x}" y1="${cluster.y}" x2="${s.x}" y2="${s.y}" ${linkStyle(s.weight, maxWeight, { width: 0.8, opacity: 0.18 })} />`,
    )
    .join('');
  const satellites = cluster.satellites
    .map((s) => {
      const word = escapeXml(s.word);
      let label = '';
      if (s.labelled) {
        const angle = Math.atan2(s.y - cluster.y, s.x - cluster.x);
        const lx = (s.x + Math.cos(angle) * (s.radius + SATELLITE_LABEL_GAP)).toFixed(2);
        const ly = (s.y + Math.sin(angle) * (s.radius + SATELLITE_LABEL_GAP)).toFixed(2);
        const anchor = Math.cos(angle) >= 0 ? 'start' : 'end';
        label = `<text class="graph-satellite-label" x="${lx}" y="${ly}" text-anchor="${anchor}" dominant-baseline="middle">${word}</text>`;
      }
      return `<g class="graph-satellite" data-word="${word}"><circle class="graph-dot" cx="${s.x}" cy="${s.y}" r="${s.radius.toFixed(2)}" />${label}</g>`;
    })
    .join('');
  const word = escapeXml(cluster.word);
  return `
      <g class="graph-cluster" data-hub="${word}">
        ${spokes}${satellites}
        <circle class="graph-hub" cx="${cluster.x}" cy="${cluster.y}" r="${cluster.radius.toFixed(2)}" />
        <text class="graph-hub-label" x="${cluster.x}" y="${cluster.y}" text-anchor="middle" dominant-baseline="central" style="font-size: ${hubLabelFontSize(cluster.radius, cluster.word).toFixed(2)}px">${word}</text>
      </g>`;
}

// Laying a graph out is the slowest part of the page, and the graphs stay the
// same objects until the recordings change, so each is only drawn once.
const graphSvgCache = new WeakMap<HubGraph, string>();

function renderGraphBody(graph: HubGraph): string {
  let body = graphSvgCache.get(graph);
  if (body === undefined) {
    const layout = computeHubLayout(graph);
    body = `width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}">
      <g class="graph-viewport">
        ${renderHubLinks(layout)}
        ${layout.clusters.map(renderCluster).join('')}
      </g>`;
    graphSvgCache.set(graph, body);
  }
  return body;
}

function renderGraphSvg(sceneId: string, graph: HubGraph, visibleByDefault: boolean): string {
  const attributes = `data-graph-scene="${sceneId}" style="display: ${visibleByDefault ? 'block' : 'none'}"`;
  if (graph.hubs.length === 0) {
    return `<p class="coming-soon" ${attributes}>Not enough word data yet. Words you often type together will show up here.</p>`;
  }
  return `
    <svg class="graph-svg" ${attributes} ${renderGraphBody(graph)}
    </svg>`;
}

// Each view is its own graph because removing a word doesn't just hide a dot: it
// changes which words are most frequent, which are adjacent, and so which hub
// each word joins.
export function renderGraphTab(graphs: Record<WordView, HubGraph>): string {
  return `
    ${WORD_VIEWS.map((view) => renderGraphSvg(viewSceneId('graph', view), graphs[view], view === 'all')).join('')}
    <div class="graph-controls">
      ${renderCheckbox('hide-graph-stopwords-checkbox', 'Hide stop words')}
      ${renderCheckbox('hide-graph-singles-checkbox', 'Hide single-letter words')}
    </div>`;
}
