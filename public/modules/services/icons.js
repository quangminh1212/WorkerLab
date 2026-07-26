/** Services — monochrome outline icons. */

import { t } from '../../i18n.js';

import { el, svgEl } from '../bsw/dom.js';

import { toolMeta } from './labels.js';



export const UI_ICONS = {
  // CLI product (terminal prompt)
  cli: [
    { tag: 'path', d: 'm4 17 6-6-6-6' },
    { tag: 'path', d: 'M12 19h8' },
  ],
  // user / agent session
  agent: [
    { tag: 'path', d: 'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2' },
    { tag: 'circle', cx: 12, cy: 7, r: 4 },
  ],
  // layers
  model: [
    { tag: 'path', d: 'm12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z' },
    { tag: 'path', d: 'm22 12.58-9.17 4.16a2 2 0 0 1-1.66 0L2 12.58' },
    { tag: 'path', d: 'm22 17.58-9.17 4.16a2 2 0 0 1-1.66 0L2 17.58' },
  ],
  // folder
  workspace: [
    { tag: 'path', d: 'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z' },
  ],
  // settings / gear
  process: [
    { tag: 'path', d: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z' },
    { tag: 'circle', cx: 12, cy: 12, r: 3 },
  ],
  // wrench
  tool: [
    { tag: 'path', d: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z' },
  ],
  terminal: [
    { tag: 'path', d: 'm4 17 6-6-6-6' },
    { tag: 'path', d: 'M12 19h8' },
  ],
  file: [
    { tag: 'path', d: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z' },
    { tag: 'path', d: 'M14 2v4a2 2 0 0 0 2 2h4' },
    { tag: 'path', d: 'M10 9H8' },
    { tag: 'path', d: 'M16 13H8' },
    { tag: 'path', d: 'M16 17H8' },
  ],
  web: [
    { tag: 'circle', cx: 12, cy: 12, r: 10 },
    { tag: 'path', d: 'M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20' },
    { tag: 'path', d: 'M2 12h20' },
  ],
  // plug
  mcp: [
    { tag: 'path', d: 'M12 22v-5' },
    { tag: 'path', d: 'M9 8V2' },
    { tag: 'path', d: 'M15 8V2' },
    { tag: 'path', d: 'M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z' },
  ],
  browser: [
    { tag: 'rect', x: 2, y: 3, width: 20, height: 14, rx: 2 },
    { tag: 'path', d: 'M8 21h8' },
    { tag: 'path', d: 'M12 17v4' },
    { tag: 'path', d: 'M2 7h20' },
  ],
  // sparkles
  ai: [
    { tag: 'path', d: 'M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z' },
    { tag: 'path', d: 'M20 3v4' },
    { tag: 'path', d: 'M22 5h-4' },
  ],
  skill: [
    { tag: 'path', d: 'M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5' },
    { tag: 'path', d: 'M9 18h6' },
    { tag: 'path', d: 'M10 22h4' },
  ],
  plugin: [
    { tag: 'path', d: 'M12 22v-5' },
    { tag: 'path', d: 'M9 8V2' },
    { tag: 'path', d: 'M15 8V2' },
    { tag: 'path', d: 'M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z' },
  ],
  rule: [
    { tag: 'path', d: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z' },
    { tag: 'path', d: 'M14 2v4a2 2 0 0 0 2 2h4' },
    { tag: 'path', d: 'M10 9H8' },
    { tag: 'path', d: 'M16 13H8' },
    { tag: 'path', d: 'M16 17H8' },
  ],
  other: [
    { tag: 'circle', cx: 12, cy: 12, r: 1 },
    { tag: 'circle', cx: 19, cy: 12, r: 1 },
    { tag: 'circle', cx: 5, cy: 12, r: 1 },
  ],
  sun: [
    { tag: 'circle', cx: 12, cy: 12, r: 4 },
    { tag: 'path', d: 'M12 2v2' },
    { tag: 'path', d: 'M12 20v2' },
    { tag: 'path', d: 'm4.93 4.93 1.41 1.41' },
    { tag: 'path', d: 'm17.66 17.66 1.41 1.41' },
    { tag: 'path', d: 'M2 12h2' },
    { tag: 'path', d: 'M20 12h2' },
    { tag: 'path', d: 'm6.34 17.66-1.41 1.41' },
    { tag: 'path', d: 'm19.07 4.93-1.41 1.41' },
  ],
  moon: [
    { tag: 'path', d: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z' },
  ],
  empty: [
    { tag: 'circle', cx: 12, cy: 12, r: 10 },
    { tag: 'path', d: 'm4.9 4.9 14.2 14.2' },
  ],
};



/** Map legend — exactly 7 columns matching layout COL keys */
export const NET_LEGEND_ITEMS = () => [
  { kind: 'cli', col: 'cli', label: t('legend_cli') || 'CLI' },
  { kind: 'agent', col: 'agent', label: t('legend_agent') },
  { kind: 'model', col: 'model', label: t('legend_model') },
  { kind: 'workspace', col: 'workspace', label: t('legend_workspace') },
  { kind: 'process', col: 'process', label: t('legend_process') },
  { kind: 'tool', col: 'tool', label: t('legend_tool') },
  { kind: 'mcp', col: 'mcp', label: t('legend_mcp_ref') || 'MCP / REF' },
];



export function netIconKey(node) {
  const kind = node.kind || 'tool';
  if (kind === 'plugin') return 'plugin';
  if (kind === 'rule') return 'rule';
  if (kind === 'skill') return 'skill';
  if (UI_ICONS[kind]) return kind;
  const meta = toolMeta(node.label || kind);
  return meta.iconKey || 'tool';
}

export function makeIconSvg(kind, { size = 16, className = 'ui-icon' } = {}) {
  const key = UI_ICONS[kind] ? kind : 'tool';
  const svg = svgEl('svg', {
    class: className,
    viewBox: '0 0 24 24',
    width: String(size),
    height: String(size),
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });
  for (const part of UI_ICONS[key] || UI_ICONS.tool) {
    const { tag, ...attrs } = part;
    svg.append(svgEl(tag, attrs));
  }
  svg.dataset.icon = key;
  return svg;
}

export function toolIconEl(meta, size = 14) {
  const wrap = el('i', 'tool-icon');
  wrap.append(makeIconSvg(meta.iconKey || 'tool', { size, className: 'ui-icon tool-svg' }));
  return wrap;
}

/**
 * Draw icon paths directly into the node group (NO nested <svg>).
 * Nested SVGs inherit the map viewBox and explode to full canvas size.
 * Paths use 24×24 design space, then scale into ~13–16 map units.
 */
export function syncNodeIcon(g, node, isAgent) {
  const key = netIconKey(node);
  let wrap = g.querySelector('g.node-icon-g');
  if (!wrap) {
    g.querySelector('text.node-icon')?.remove();
    wrap = svgEl('g', { class: 'node-icon-g' });
    const disc = g.querySelector('circle.node-disc');
    if (disc?.nextSibling) g.insertBefore(wrap, disc.nextSibling);
    else g.append(wrap);
  }
  // strip any legacy nested SVG that caused giant icons
  for (const bad of [...wrap.querySelectorAll('svg')]) bad.remove();

  // Icon fills disc clearly (agent r=22 → ~14.5; satellite r=18 → ~12)
  const box = isAgent ? 14.5 : 12;
  const s = box / 24;
  wrap.setAttribute(
    'transform',
    `translate(${(-box / 2).toFixed(2)},${(-box / 2).toFixed(2)}) scale(${s.toFixed(4)})`,
  );

  if (wrap.dataset.icon === key && wrap.querySelector('.node-icon-stroke')) return;

  while (wrap.firstChild) wrap.removeChild(wrap.firstChild);
  const parts = UI_ICONS[key] || UI_ICONS.tool;
  for (const part of parts) {
    const { tag, ...attrs } = part;
    wrap.append(svgEl(tag, {
      ...attrs,
      class: 'node-icon-stroke',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2.25',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }));
  }
  wrap.dataset.icon = key;
}

export function renderNetLegend() {
  const host = document.querySelector('.net-legend');
  if (!host) return;
  host.replaceChildren(...NET_LEGEND_ITEMS().map(({ kind, col, label }) => {
    const item = el('span', `lg kind-${kind}`);
    item.dataset.col = col || kind;
    item.setAttribute('role', 'listitem');
    const badge = el('i', `lg-badge kind-${kind}`);
    badge.append(makeIconSvg(kind, { size: 14, className: 'ui-icon lg-svg' }));
    item.append(badge, el('span', 'lg-text', label));
    return item;
  }));
}

/** Align legend items to map column X (percent of map width). */
export function syncLegendToCols(cols, mapW) {
  const host = document.querySelector('.net-legend');
  if (!host || !cols || !mapW) return;
  host.classList.add('net-legend-aligned');
  for (const item of host.querySelectorAll('.lg[data-col]')) {
    const x = cols[item.dataset.col];
    if (x == null || !Number.isFinite(x)) continue;
    item.style.left = `${((x / mapW) * 100).toFixed(3)}%`;
  }
}

