/**
 * ASW — Dashboard software component (application layer).
 *
 * AUTOSAR-inspired dependency direction:
 *   ASW (this) → Services → BSW → platform
 *   ASW (this) → CDD i18n
 */
import {
  t, setLang, lang, applyDomI18n, localeTag,
} from '../../i18n.js';
import { ACTIVE_PHASES, POLL_OPTIONS, FILTER_OPTIONS, PALETTE_OPTIONS } from '../bsw/constants.js';
import { el, svgEl, setText, setClass } from '../bsw/dom.js';
import { ago, clockTime, fmtMs, stableJson, hashAngle } from '../bsw/format.js';
import { save } from '../bsw/storage.js';
import { state, els, clearFingerprints } from '../services/state.js';
import { fetchDashboard } from '../services/api.js';
import { toolMeta, phaseLabels, phaseShort, kindLabels, liveLabel } from '../services/labels.js';
import {
  UI_ICONS, NET_LEGEND_ITEMS, netIconKey, makeIconSvg, toolIconEl, syncNodeIcon, renderNetLegend, syncLegendToCols,
} from '../services/icons.js';


// --- local runtime mirrors (synced to services/state bag) ---
let filterMode = state.filterMode;
let pollMs = state.pollMs;
let pollTimer = state.pollTimer;
let lastAgents = state.lastAgents;
let lastWorkflows = state.lastWorkflows;
let lastSummary = state.lastSummary;
let lastNetwork = state.lastNetwork;
let lastTimeline = state.lastTimeline;
let lastContext = state.lastContext;
const netPos = state.netPos;
let netFilterMode = state.netFilterMode;
let netFocusId = state.netFocusId;
/** Sticky solo agent for map edges — survives detail panel close (×). */
let netSoloId = null;
let activeTab = state.activeTab;
let refreshBusy = state.refreshBusy;
let fpStats = state.fpStats;
let fpNet = state.fpNet;
let fpFlow = state.fpFlow;
let fpBoard = state.fpBoard;
let fpHistory = state.fpHistory;
let fpContext = state.fpContext;
let fpFilter = state.fpFilter;

const {
  board, flow, stats, health, template, filterBar, liveDot, clockEl, themeButton,
  paletteSelect, settingsBtn, settingsPanel, settingsWrap, pollIntervalSelect, defaultFilterSelect,
  netSvg, historyEl, historyMeta, contextEl, contextMeta, netDetail, netFilters,
  mainTabs, langSelect,
} = els;

function workflowFromAgent(a) {
  const toolsNow = a.current_tools || [];
  const toolsRecent = a.recent_tools || [];
  return {
    id: a.session_id || `${a.agent}-${(a.pids || []).join('-') || '0'}`,
    agent: a.label || a.agent || 'unknown',
    agentId: a.agent,
    title: a.title || a.cwd || t('session'),
    status: a.phase || 'unknown',
    statusText: a.status || null,
    tools: toolsNow.length ? toolsNow : toolsRecent,
    toolsNow,
    toolsRecent,
    toolHistory: Array.isArray(a.tool_history) ? a.tool_history : [],
    action: a.status || a.last_action || a.thinking || a.detail || '',
    model: a.model || null,
    cwd: a.cwd || null,
    updatedAt: a.updated_at || null,
    alive: Boolean(a.alive),
    processAlive: Boolean(a.process_alive || (a.pids || []).length),
    connections: a.connections || [],
  };
}

function visibleItems() {
  if (filterMode === 'working') return lastWorkflows;
  if (filterMode === 'alive') {
    return lastAgents
      .filter((a) => a.alive || a.process_alive || (a.pids || []).length || a.session_id)
      .map(workflowFromAgent);
  }
  return lastAgents.map(workflowFromAgent);
}

function buildStatCard(label, value, type, tip) {
  const card = el('div', `stat ${type}`);
  card.title = tip || '';
  card.append(el('b', 'stat-value', String(value ?? 0)), el('span', 'stat-label', label));
  return card;
}

function renderStats(summary) {
  const s = summary || {
    agentsDetected: 0,
    sessionsOpen: 0,
    processOnline: 0,
    working: 0,
    toolsRecent: 0,
  };
  // type classes must NOT collide with .tools / .agent article selectors
  const cards = [
    [t('stat_agents'), s.agentsDetected, 's-agents', t('stat_agents_tip')],
    [t('stat_sessions'), s.sessionsOpen, 's-alive', t('stat_sessions_tip')],
    [t('stat_working'), s.working, 's-work', t('stat_working_tip')],
    [t('stat_tools'), s.toolsRecent, 's-tools', t('stat_tools_tip')],
  ];
  const sig = stableJson(cards.map(([l, v, ty]) => [l, v, ty]));
  if (sig === fpStats && stats.children.length === cards.length) {
    cards.forEach(([, value], i) => {
      const b = stats.children[i]?.querySelector('b.stat-value, b');
      setText(b, String(value ?? 0));
    });
    return;
  }
  fpStats = sig;
  if (stats.children.length !== cards.length || stats.querySelector('.stat-ico')) {
    stats.replaceChildren(...cards.map(([label, value, type, tip]) =>
      buildStatCard(label, value, type, tip)));
    return;
  }
  cards.forEach(([label, value, type, tip], i) => {
    const card = stats.children[i];
    setClass(card, `stat ${type}`);
    card.title = tip || '';
    setText(card.querySelector('.stat-label, span'), label);
    setText(card.querySelector('b.stat-value, b'), String(value ?? 0));
  });
}

function updateTabCounts() {
  const aliveN = lastAgents.filter((a) => a.alive || a.process_alive || (a.pids || []).length || a.session_id).length;
  const workingN = lastWorkflows.length;
  const shown = filterMode === 'working' ? workingN : filterMode === 'alive' ? aliveN : lastAgents.length;
  const netN = (lastNetwork?.nodes || []).filter((n) => n.kind === 'agent').length;
  const histN = lastTimeline.length;
  const s = lastContext?.summary || {};
  const ctxN = (s.mcpTotal || 0) + (s.skills || 0) + (s.rules || 0) + (s.workflows || 0)
    + (s.plugins || 0) + (s.subagents || 0);
  const map = {
    flow: shown,
    board: shown,
    net: netN,
    history: histN,
    context: ctxN,
    more: histN + ctxN,
  };
  document.querySelectorAll('.tab-count[data-count]').forEach((node) => {
    const key = node.dataset.count;
    const n = map[key] ?? 0;
    setText(node, String(n));
    node.hidden = false;
  });
}

/** Deterministic angle from id (stable layout). */

/** Short label for spider nodes — clean, no uuid noise. */
function netLabel(node, agents = []) {
  const raw = String(node.label || node.id || '');
  const kind = node.kind || '';
  if (kind === 'cli') {
    // Product name only — no session numbering
    return raw.length > 18 ? `${raw.slice(0, 17)}…` : raw;
  }
  if (kind === 'agent') {
    // Multiple sessions of same agent → "Grok CLI #1", "#2" (stable by id)
    const same = agents
      .filter((a) => a.kind === 'agent' && a.label === node.label)
      .slice()
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    let name = raw;
    if (same.length > 1) {
      const idx = same.findIndex((a) => a.id === node.id) + 1;
      name = idx > 0 ? `${raw} #${idx}` : raw;
    }
    return name.length > 20 ? `${name.slice(0, 19)}…` : name;
  }
  if (kind === 'process') {
    // "PID 22720" / "PID ×3" already short from server
    return raw.length > 16 ? `${raw.slice(0, 15)}…` : raw;
  }
  if (kind === 'model') return raw.length > 18 ? `${raw.slice(0, 17)}…` : raw;
  if (kind === 'workspace') return raw.length > 18 ? `${raw.slice(0, 17)}…` : raw;
  let t = raw
    .replace(/^run_terminal_command$/, 'terminal')
    .replace(/^search_replace$/, 'search_replace')
    .replace(/^run_terminal$/, 'terminal');
  // MCP/REF side labels + under-disc labels for other columns
  const max = (kind === 'mcp' || kind === 'skill' || kind === 'plugin' || kind === 'rule') ? 16 : 14;
  if (t.length > max) t = `${t.slice(0, max - 1)}…`;
  return t;
}

/** MCP / skill / plugin / rule sit in the right column — labels beside icon. */
function isSideLabelKind(kind) {
  return kind === 'mcp' || kind === 'skill' || kind === 'plugin' || kind === 'rule';
}

/** Available width for map layout — prefer scroll viewport (same as legend). */
function netShellWidth() {
  const scroll = document.getElementById('netScroll');
  const shell = netSvg?.closest?.('.net-shell') || netSvg?.parentElement;
  const box = scroll || shell;
  if (!box) return 1100;
  const style = typeof getComputedStyle === 'function' ? getComputedStyle(box) : null;
  const pl = style ? parseFloat(style.paddingLeft) || 0 : 0;
  const pr = style ? parseFloat(style.paddingRight) || 0 : 0;
  const w = Math.floor((box.clientWidth || 0) - pl - pr);
  return Math.max(720, w || 1100);
}

/** Map zoom (1 = fit width). Stored so refresh keeps user preference. */
let netZoom = (() => {
  const z = Number(localStorage.getItem('workerlab-net-zoom'));
  return Number.isFinite(z) && z >= 0.5 && z <= 2.5 ? z : 1;
})();

function applyNetZoom() {
  const pct = Math.round(netZoom * 100);
  // Scale legend + SVG together so header columns stay aligned when zooming
  const stage = document.getElementById('netZoomStage');
  if (stage) {
    stage.style.width = `${pct}%`;
    stage.style.minWidth = `${pct}%`;
    stage.style.maxWidth = 'none';
  }
  if (netSvg) {
    netSvg.style.width = '100%';
    netSvg.style.minWidth = '100%';
    netSvg.style.maxWidth = 'none';
    netSvg.style.height = 'auto';
  }
  const label = document.getElementById('netZoomReset');
  if (label) label.textContent = `${pct}%`;
}

function setNetZoom(next) {
  netZoom = Math.min(2.5, Math.max(0.5, Math.round(next * 20) / 20));
  localStorage.setItem('workerlab-net-zoom', String(netZoom));
  applyNetZoom();
  // Reflow layout to new visual width when near 1×; otherwise keep coords + scroll
  fpNet = '';
  if (lastNetwork) renderNetwork(lastNetwork);
}

function initNetZoomControls() {
  document.getElementById('netZoomIn')?.addEventListener('click', () => setNetZoom(netZoom + 0.1));
  document.getElementById('netZoomOut')?.addEventListener('click', () => setNetZoom(netZoom - 0.1));
  document.getElementById('netZoomReset')?.addEventListener('click', () => setNetZoom(1));
  const scroll = document.getElementById('netScroll');
  scroll?.addEventListener('wheel', (ev) => {
    if (!(ev.ctrlKey || ev.metaKey)) return;
    ev.preventDefault();
    setNetZoom(netZoom + (ev.deltaY < 0 ? 0.1 : -0.1));
  }, { passive: false });
}

let netShellRo = null;
let netShellLastW = 0;
/** Reflow map when shell width changes (responsive). */
function ensureNetResizeObserver() {
  const shell = netSvg?.closest?.('.net-shell') || netSvg?.parentElement;
  if (!shell || typeof ResizeObserver !== 'function') return;
  if (netShellRo) return;
  netShellLastW = Math.round(shell.clientWidth || 0);
  netShellRo = new ResizeObserver((entries) => {
    const entry = entries[0];
    const w = Math.round(entry?.contentRect?.width || shell.clientWidth || 0);
    if (!w || Math.abs(w - netShellLastW) < 12) return;
    netShellLastW = w;
    fpNet = '';
    if (lastNetwork) renderNetwork(lastNetwork);
  });
  netShellRo.observe(shell);
}

/** Filter network graph by agent liveness / phase. Keeps shared neighbors of kept agents. */
function filterNetwork(network, mode = filterMode) {
  const nodes = [...(network?.nodes || [])];
  const edges = [...(network?.edges || [])];
  if (!nodes.length || mode === 'all') return { nodes, edges, updatedAt: network?.updatedAt };

  // Inventory refs always stay on the map (MCP / skill / plugin / rule)
  const CONFIG_KINDS = new Set(['mcp', 'skill', 'plugin', 'rule']);

  const agents = nodes.filter((n) => n.kind === 'agent');
  const clis = nodes.filter((n) => n.kind === 'cli');
  /** Agent still “on the board” — process/session, even after Hermes stops working. */
  const isPresent = (a) => Boolean(
    a.alive
    || a.processAlive
    || a.sessionId
    || (Array.isArray(a.pids) && a.pids.length),
  );
  const keepAgent = (a) => {
    // Map always keeps present agents (last Hermes session stays visible).
    // "working" only affects auto-solo priority elsewhere — not hide on stop.
    if (mode === 'working' || mode === 'alive') return isPresent(a);
    return true;
  };
  const keepAgents = new Set(agents.filter(keepAgent).map((a) => a.id));
  const keepCli = new Set();
  for (const c of clis) {
    const kids = agents.filter(
      (a) => a.cliId === c.id
        || String(a.agentId || '').toLowerCase() === String(c.agentId || '').toLowerCase(),
    );
    if (kids.some((a) => keepAgents.has(a.id)) || keepAgent(c)) keepCli.add(c.id);
  }
  const configNodes = nodes.filter((n) => CONFIG_KINDS.has(n.kind));
  // No live agents: still show inventory column alone
  if (!keepAgents.size && !keepCli.size && !configNodes.length) {
    return { nodes: [], edges: [], updatedAt: network?.updatedAt };
  }

  const keep = new Set([...keepAgents, ...keepCli]);
  for (const n of configNodes) keep.add(n.id);
  for (const e of edges) {
    if (keepAgents.has(e.from) || keepCli.has(e.from)) keep.add(e.to);
    if (keepAgents.has(e.to) || keepCli.has(e.to)) keep.add(e.from);
  }
  // Keep edges agent→config when agent is kept; drop orphan agent↔agent only
  return {
    nodes: nodes.filter((n) => keep.has(n.id)),
    edges: edges.filter((e) => keep.has(e.from) && keep.has(e.to)),
    updatedAt: network?.updatedAt,
  };
}

/** Neighbor set for focus highlight. */
function netNeighborIds(network, focusId) {
  const out = new Set([focusId]);
  if (!focusId || !network) return out;
  for (const e of network.edges || []) {
    if (e.from === focusId) out.add(e.to);
    if (e.to === focusId) out.add(e.from);
  }
  return out;
}

/** Resolve agent id that owns a node (agent itself or edge parent). */
function agentIdFromNode(network, nodeId) {
  if (!network || !nodeId) return null;
  const nodes = network.nodes || [];
  const n = nodes.find((x) => x.id === nodeId);
  if (!n) return null;
  if (n.kind === 'agent') return n.id;
  // CLI click → best child agent session
  if (n.kind === 'cli') {
    const kids = nodes.filter(
      (a) => a.kind === 'agent' && (
        a.cliId === n.id
        || String(a.agentId || '').toLowerCase() === String(n.agentId || '').toLowerCase()
      ),
    );
    if (!kids.length) return null;
    const score = (a) => {
      if (ACTIVE_PHASES.has(a.phase) && (a.alive || a.processAlive)) return 0;
      if (a.alive || a.processAlive) return 1;
      return 2;
    };
    return kids.slice().sort((a, b) => score(a) - score(b)
      || String(a.label || a.id).localeCompare(String(b.label || b.id)))[0].id;
  }
  const byId = new Map(nodes.filter((a) => a.kind === 'agent').map((a) => [a.id, a]));
  for (const e of network.edges || []) {
    if (e.to === nodeId && byId.has(e.from)) return e.from;
    if (e.from === nodeId && byId.has(e.to)) return e.to;
  }
  if (n.ownerAgent) {
    const match = nodes.find(
      (a) => a.kind === 'agent' && String(a.agentId || '').toLowerCase() === String(n.ownerAgent).toLowerCase(),
    );
    if (match) return match.id;
  }
  return null;
}

/**
 * Pick the single agent whose edges/satellites are drawn.
 * Prefer sticky solo → requested (focus) → working → alive → any.
 */
function resolveSoloAgentId(network, requestedId) {
  const agents = (network?.nodes || []).filter((n) => n.kind === 'agent');
  if (!agents.length) return null;
  const byId = new Map(agents.map((a) => [a.id, a]));

  // Sticky pin first (kept after closing detail panel)
  if (netSoloId && byId.has(netSoloId)) return netSoloId;

  if (requestedId && byId.has(requestedId)) return requestedId;
  if (requestedId) {
    const owner = agentIdFromNode(network, requestedId);
    if (owner && byId.has(owner)) return owner;
  }
  const score = (a) => {
    if (ACTIVE_PHASES.has(a.phase) && (a.alive || a.processAlive)) return 0;
    if (a.alive || a.processAlive) return 1;
    return 2;
  };
  return agents
    .slice()
    .sort((a, b) => score(a) - score(b)
      || String(a.label || a.id).localeCompare(String(b.label || b.id)))[0].id;
}

/**
 * Map shows all CLI + agents (to switch), but only 1-hop edges/nodes of the solo agent
 * plus CLI → solo edge and CLI inventory.
 */
function soloAgentView(network, soloId) {
  if (!network || !soloId) return network;
  const nodes = network.nodes || [];
  const edges = network.edges || [];
  const keep = new Set();
  for (const n of nodes) {
    if (n.kind === 'agent' || n.kind === 'cli') keep.add(n.id);
  }
  keep.add(soloId);
  const soloEdges = [];
  const soloNode = nodes.find((n) => n.id === soloId);
  const soloCliId = soloNode?.cliId
    || (soloNode?.agentId ? `cli:${String(soloNode.agentId).toLowerCase()}` : null);
  for (const e of edges) {
    const touchesSolo = e.from === soloId || e.to === soloId;
    const touchesSoloCli = soloCliId && (e.from === soloCliId || e.to === soloCliId);
    // Keep solo agent edges + its CLI product edges (CLI→session + inventory)
    if (touchesSolo || (touchesSoloCli && (e.from === soloCliId || e.to === soloId || e.from === soloId))) {
      soloEdges.push(e);
      keep.add(e.from);
      keep.add(e.to);
    }
  }
  return {
    nodes: nodes.filter((n) => keep.has(n.id)),
    edges: soloEdges,
    updatedAt: network.updatedAt,
  };
}

/** @type {'normal'|'expanded'|'collapsed'} */
function sidebarDetailEmptyEl() {
  return document.getElementById('sidebarDetailEmpty');
}

function setSidebarDetailOpen(open) {
  const empty = sidebarDetailEmptyEl();
  const panel = document.getElementById('sidebarDetailPanel');
  const explorer = document.getElementById('sidebarExplorer');
  const side = document.getElementById('sidebar');
  // When detail is on: show DETAILS only (hide EXPLORER entirely)
  if (panel) {
    panel.hidden = !open;
    panel.classList.toggle('has-detail', Boolean(open));
  }
  if (explorer) explorer.hidden = Boolean(open);
  if (empty) empty.hidden = true;
  if (side) side.classList.toggle('detail-open', Boolean(open));
  if (netDetail) netDetail.hidden = !open;
}

function yesNoLabel(v) {
  if (v === true) return t('detail_yes') || 'Có';
  if (v === false) return t('detail_no') || 'Không';
  return null;
}

/** Merge live /api/agents fields onto agent map nodes for full detail. */
function enrichNodeFromAgents(node) {
  if (!node || node.kind !== 'agent') return node;
  const agents = lastAgents || [];
  let a = agents.find((x) => {
    const sid = x.session_id || (x.pids || [])[0] || 'home';
    return `agent:${x.agent}:${sid}` === node.id;
  });
  if (!a) a = agents.find((x) => x.agent === node.agentId);
  if (!a) return node;
  return {
    ...node,
    agentId: a.agent || node.agentId,
    label: a.label || node.label,
    phase: a.phase || node.phase,
    status: a.status || a.last_action || node.status,
    title: a.title || node.title,
    sessionId: a.session_id || node.sessionId,
    alive: a.alive ?? node.alive,
    processAlive: a.process_alive ?? node.processAlive,
    model: a.model || node.model,
    cwd: a.cwd || node.cwd,
    pids: Array.isArray(a.pids) ? a.pids : (node.pids || []),
    source: a.source || node.source,
    updatedAt: a.updated_at || node.updatedAt,
    thinking: a.thinking || node.thinking,
    currentTools: a.current_tools || node.currentTools || [],
    recentTools: a.recent_tools || node.recentTools || [],
    installed: a.installed ?? node.installed,
    detail: a.detail || a.last_action || node.detail,
  };
}

/** Merge MCP / skill inventory from /api/context when node payload is thin. */
function enrichNodeFromContext(node) {
  if (!node || !lastContext) return node;
  const ctx = lastContext;
  if (node.kind === 'mcp') {
    const mid = String(node.id || '').replace(/^mcp:/, '');
    if (mid && mid !== '__more__') {
      const m = (ctx.grok?.mcp || []).find((x) => x.id === mid);
      if (m) {
        return {
          ...node,
          label: m.label || node.label,
          detail: [m.transport, m.detail, m.command].filter(Boolean).join(' · ') || node.detail,
          transport: m.transport || node.transport,
          enabled: m.enabled !== false,
          ownerAgent: node.ownerAgent || 'grok',
          ownerLabel: node.ownerLabel || ctx.grok?.label || 'Grok CLI',
          items: node.items?.length ? node.items : [{
            id: m.id,
            label: m.label || m.id,
            scope: m.transport || null,
            path: m.detail || m.command || null,
          }],
        };
      }
    }
  }
  return node;
}

function mapInventoryItem(s) {
  return {
    id: s?.id || s?.name || s?.label || String(s),
    label: s?.label || s?.id || s?.name || String(s),
    scope: s?.scope || null,
    path: s?.path || null,
    source: s?.source || null,
    hasSkillMd: s?.hasSkillMd,
  };
}

/** Merge thin node.items with full /api/context skill rows (path, scope, hasSkillMd). */
function enrichSkillInventory(items, node) {
  const ctx = lastContext;
  if (!ctx || !items?.length) return items || [];
  const hermes = String(node?.id || '').includes('hermes') || node?.ownerAgent === 'hermes';
  const full = hermes ? (ctx.hermes?.skills || []) : (ctx.grok?.skills || []);
  const byKey = new Map();
  for (const s of full) {
    const m = mapInventoryItem(s);
    if (m.id) byKey.set(String(m.id).toLowerCase(), m);
    if (m.label) byKey.set(String(m.label).toLowerCase(), m);
  }
  return items.map((it) => {
    const key = String(it.id || it.label || '').toLowerCase();
    const f = byKey.get(key);
    if (!f) return it;
    return {
      ...it,
      path: it.path || f.path,
      scope: it.scope || f.scope,
      source: it.source || f.source,
      hasSkillMd: it.hasSkillMd ?? f.hasSkillMd,
      label: it.label || f.label,
      id: it.id || f.id,
    };
  });
}

function inventoryForNode(node) {
  const ctx = lastContext;
  if (node.kind === 'skill') {
    if (Array.isArray(node.items) && node.items.length) {
      return enrichSkillInventory(node.items, node);
    }
    if (!ctx) return [];
    const hermes = String(node.id || '').includes('hermes') || node.ownerAgent === 'hermes';
    return (hermes ? (ctx.hermes?.skills || []) : (ctx.grok?.skills || [])).map(mapInventoryItem);
  }
  if (Array.isArray(node.items) && node.items.length) return node.items.map(mapInventoryItem);
  if (!ctx) return [];
  if (node.kind === 'rule') {
    return [...(ctx.grok?.rulesGlobal || []), ...(ctx.grok?.rulesProject || [])].map(mapInventoryItem);
  }
  if (node.kind === 'plugin') {
    const pg = (ctx.groups || []).find((g) => g.kind === 'plugin');
    return (pg?.items || ctx.grok?.plugins || []).map(mapInventoryItem);
  }
  if (node.kind === 'mcp' && String(node.id) === 'mcp:__more__') {
    return (ctx.grok?.mcp || [])
      .filter((m) => m && m.enabled)
      .slice(8)
      .map((m) => ({
        id: m.id,
        label: m.label || m.id,
        scope: m.transport || null,
        path: m.detail || m.command || null,
      }));
  }
  return [];
}

/** Pull a real filesystem path out of mixed detail strings (· separators, labels). */
function extractFsPath(text) {
  if (text == null || text === '') return null;
  const s = String(text).trim();
  if (!s) return null;
  // Already a clean path
  if (/^[A-Za-z]:\\[^\n·*?"<>|]+$/.test(s) || /^\/[^\n·]+$/.test(s)) return s;
  // Windows path embedded in "Owner · scope · C:\foo\bar.md · note"
  const win = s.match(/[A-Za-z]:\\(?:[^\\/:*?"<>|\r\n·]+\\)*[^\\/:*?"<>|\r\n·]+/);
  if (win) return win[0].trim();
  // Unix path
  const unix = s.match(/\/(?:[\w.-]+\/)+[\w.-]+/);
  if (unix) return unix[0].trim();
  return null;
}

/** Resolve filesystem path for rule/plugin/skill nodes (or single inventory item). */
function filePathForNode(node, items = []) {
  const candidates = [
    node?.filePath,
    ...(Array.isArray(items) ? items.map((it) => it?.path) : []),
    node?.detail,
    node?.cwd,
  ];
  for (const c of candidates) {
    const p = extractFsPath(c);
    if (p) return p;
  }
  // Bare path-like detail (plugin source file)
  if (node?.kind === 'plugin' && typeof node.detail === 'string' && /[\\/]/.test(node.detail) && !node.detail.includes(' · ')) {
    return String(node.detail).trim();
  }
  return null;
}

let filePreviewSeq = 0;

/**
 * Mount async file body under detail panel. Uses /api/local-file (allowlisted).
 * Works with empty initial path (skill aggregate → pick chip).
 * @param {HTMLElement} parent
 * @param {string|null} filePath
 * @param {{ auto?: boolean, title?: string }} [opts]
 */
function mountFilePreview(parent, filePath, opts = {}) {
  const sec = el('div', 'net-detail-file');
  const head = el('div', 'net-detail-links-h', opts.title || t('detail_file_content') || 'Nội dung file');
  sec.append(head);
  const meta = el('div', 'net-detail-file-meta mono', filePath || '');
  if (!filePath) meta.hidden = true;
  sec.append(meta);
  const pre = el('pre', 'net-detail-pre', (!filePath || opts.auto === false)
    ? (t('detail_file_click') || 'Chọn mục để xem nội dung')
    : (t('detail_file_loading') || 'Đang tải…'));
  sec.append(pre);
  parent.append(sec);

  const load = (rawPath) => {
    const path = extractFsPath(rawPath) || (rawPath && !String(rawPath).includes(' · ') ? String(rawPath).trim() : null);
    if (!path) {
      pre.classList.add('is-error');
      pre.textContent = t('detail_file_bad_path') || 'Không tìm thấy đường dẫn file hợp lệ';
      return;
    }
    const seq = ++filePreviewSeq;
    meta.hidden = false;
    meta.textContent = path;
    pre.textContent = t('detail_file_loading') || 'Đang tải…';
    pre.classList.remove('is-error');
    fetch(`/api/local-file?path=${encodeURIComponent(path)}`)
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (seq !== filePreviewSeq) return;
        if (!r.ok) {
          pre.classList.add('is-error');
          pre.textContent = data.error || `HTTP ${r.status}`;
          return;
        }
        const title = data.name
          ? `${t('detail_file_content') || 'Nội dung file'} · ${data.name}`
          : (opts.title || t('detail_file_content') || 'Nội dung file');
        head.textContent = title;
        pre.textContent = data.text ?? '';
        if (data.truncated) {
          const note = el('div', 'net-detail-file-note',
            `${t('detail_file_truncated') || 'Đã cắt'} · ${data.bytes} bytes`);
          sec.querySelectorAll('.net-detail-file-note').forEach((n) => n.remove());
          sec.append(note);
        } else {
          sec.querySelectorAll('.net-detail-file-note').forEach((n) => n.remove());
        }
      })
      .catch((err) => {
        if (seq !== filePreviewSeq) return;
        pre.classList.add('is-error');
        // Network/server down vs other errors
        const msg = err?.message || '';
        pre.textContent = msg.includes('Failed to fetch') || msg.includes('NetworkError')
          ? (t('detail_file_offline') || 'Không kết nối được server (kiểm tra WorkerLab đang chạy)')
          : (t('detail_file_error') || 'Không đọc được file');
      });
  };

  if (filePath && opts.auto !== false) load(filePath);
  return { sec, pre, meta, head, load };
}

/** Dynamic skill meta (id / scope / path / source) when user picks a skill chip. */
function mountSkillPick(parent) {
  const sec = el('div', 'net-detail-skill-pick');
  sec.append(el('div', 'net-detail-links-h', t('detail_skill_selected') || 'Skill đã chọn'));
  const dl = el('dl', 'net-detail-body net-detail-skill-dl');
  const empty = el('div', 'net-detail-file-meta', t('detail_skill_pick_hint') || 'Bấm một skill trong danh sách để xem chi tiết');
  sec.append(empty, dl);
  dl.hidden = true;
  parent.append(sec);

  const fill = (it) => {
    if (!it) return;
    empty.hidden = true;
    dl.hidden = false;
    dl.replaceChildren();
    const yn = (v) => {
      if (v === true) return t('detail_yes') || 'Có';
      if (v === false) return t('detail_no') || 'Không';
      return null;
    };
    const rows = [
      [t('detail_name'), it.label || it.id],
      [t('detail_id') || 'ID', it.id],
      [t('detail_scope') || 'Scope', it.scope],
      [t('detail_path') || 'Path', it.path],
      [t('detail_source') || 'Source', it.source],
      [t('detail_has_skill_md') || 'SKILL.md', yn(it.hasSkillMd)],
    ];
    for (const [k, v] of rows) {
      if (v == null || v === '') continue;
      const dd = el('dd', '', String(v));
      if (k === (t('detail_path') || 'Path') || k === (t('detail_id') || 'ID')) dd.classList.add('mono');
      dl.append(el('dt', '', k), dd);
    }
  };
  return { sec, fill };
}

function appendChipList(parent, title, items, kindClass, onItemClick) {
  if (!items?.length) return null;
  const sec = el('div', 'net-detail-inventory');
  sec.append(el('div', 'net-detail-links-h', `${title} · ${items.length}`));
  const wrap = el('div', 'net-detail-inv-list');
  const chips = [];
  for (const it of items) {
    const label = typeof it === 'string' ? it : (it.label || it.id || '—');
    const hasPath = typeof it === 'object' && it.path;
    const clickable = Boolean(onItemClick) && (hasPath || typeof it === 'object');
    const chip = clickable
      ? el('button', `ctx-chip kind-${kindClass || 'other'} is-file`, label)
      : el('span', `ctx-chip kind-${kindClass || 'other'}`, label);
    if (chip.tagName === 'BUTTON') {
      chip.type = 'button';
      chip.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        for (const c of chips) c.classList.remove('is-active');
        chip.classList.add('is-active');
        onItemClick(it, chip);
      });
    }
    const tip = [
      it.scope,
      it.path,
      it.hasSkillMd === true ? 'SKILL.md' : (it.hasSkillMd === false ? 'no SKILL.md' : null),
      it.id && it.id !== label ? it.id : null,
    ].filter(Boolean).join(' · ');
    if (tip) chip.title = tip;
    chips.push(chip);
    wrap.append(chip);
  }
  sec.append(wrap);
  parent.append(sec);
  return { sec, chips };
}

function renderNetDetail(node, network) {
  if (!netDetail) return;
  if (!node) {
    netDetail.replaceChildren();
    setSidebarDetailOpen(false);
    return;
  }
  setSidebarDetailOpen(true);

  // Full payload: map node + live agents + context fallbacks
  node = enrichNodeFromContext(enrichNodeFromAgents(node));

  const kind = kindLabels[node.kind] || node.kind || 'Node';
  const phase = node.phase ? (phaseLabels[node.phase] || node.phase) : '';
  const bits = [];
  const push = (label, value) => {
    if (value == null || value === '') return;
    bits.push([label, String(value)]);
  };

  push(t('detail_kind'), kind);
  push(t('detail_id') || 'ID', node.id);
  push(t('detail_name'), node.label || node.id);
  push(t('detail_agent_id') || 'Agent ID', node.agentId);
  if (node.ownerLabel || node.ownerAgent) {
    push(t('detail_owner') || 'Agent', node.ownerLabel || node.ownerAgent);
  }
  if (phase) push(t('detail_status'), phase);
  if (node.phase && phase !== node.phase) push(t('detail_phase_raw') || 'Phase', node.phase);
  const ynAlive = yesNoLabel(node.alive);
  if (ynAlive) push(t('detail_alive') || 'Alive', ynAlive);
  const ynProc = yesNoLabel(node.processAlive);
  if (ynProc) push(t('detail_process_alive') || 'Process', ynProc);
  if (node.kind !== 'agent') {
    const ynAct = yesNoLabel(node.active);
    if (ynAct) push(t('detail_active') || 'Active', ynAct);
  }
  const ynInst = yesNoLabel(node.installed);
  if (ynInst) push(t('detail_installed') || 'Installed', ynInst);
  const ynEn = yesNoLabel(node.enabled);
  if (ynEn) push(t('detail_enabled') || 'Enabled', ynEn);
  push(t('detail_title'), node.title);
  // Full text — no aggressive truncation (scroll panel instead)
  push(t('detail_info'), node.status);
  push(t('detail_thinking') || 'Thinking', node.thinking);
  push(t('detail_model') || 'Model', node.model);
  push(t('detail_cwd') || 'CWD', node.cwd);
  push(t('detail_path'), node.detail);
  push(t('detail_transport') || 'Transport', node.transport);
  push(t('detail_session'), node.sessionId);
  if (Array.isArray(node.pids) && node.pids.length) {
    push(t('detail_pids') || 'PIDs', node.pids.join(', '));
  }
  if (node.count != null) push(t('detail_count') || 'Số lượng', node.count);
  push(t('detail_source') || 'Source', node.source);
  push(t('detail_updated') || 'Updated', node.updatedAt);

  // Resolve file path before building the field list
  const items = inventoryForNode(node);
  const primaryFile = filePathForNode(node, items);
  if (primaryFile) push(t('detail_filepath') || 'File', primaryFile);

  const head = el('div', 'net-detail-head');
  head.append(el('strong', '', `${kind}${node.label ? ` · ${node.label}` : ''}`));
  const actions = el('div', 'net-detail-actions');
  const close = el('button', 'net-detail-close', '×');
  close.type = 'button';
  close.title = t('detail_clear');
  close.setAttribute('aria-label', t('detail_clear') || 'Close');
  close.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    clearNetDetail();
  });
  actions.append(close);
  head.append(actions);

  const scroll = el('div', 'net-detail-scroll');
  const body = el('dl', 'net-detail-body');
  for (const [k, v] of bits) {
    const dd = el('dd', '', v);
    if (k === (t('detail_id') || 'ID') || k === (t('detail_session')) || k === (t('detail_filepath') || 'File')) {
      dd.classList.add('mono');
    }
    body.append(el('dt', '', k), dd);
  }
  scroll.append(body);

  const isSkillNode = node.kind === 'skill';
  const pathItems = items.filter((it) => it && extractFsPath(it.path));
  // Auto-load whenever we resolve a file path (rule.md, AGENTS.md, plugin, skill…)
  const autoFile = primaryFile && pathItems.length <= 1 ? primaryFile : (primaryFile || null);

  let skillPick = null;
  let fileHost = null;
  let chipHost = null;

  const selectItem = (it) => {
    if (!it) return;
    if (skillPick) skillPick.fill(it);
    const p = extractFsPath(it.path) || it.path;
    if (fileHost && p) fileHost.load(String(p));
  };

  // Skills: list first → pick → show meta + SKILL.md body
  if (isSkillNode) {
    skillPick = mountSkillPick(scroll);
    chipHost = appendChipList(
      scroll,
      t('detail_inventory') || 'Danh sách skill',
      items,
      'skill',
      (it) => selectItem(it),
    );
    fileHost = mountFilePreview(scroll, autoFile, {
      auto: Boolean(autoFile),
      title: t('detail_skill_body') || 'Nội dung SKILL.md',
    });
    if (pathItems.length === 1) {
      selectItem(pathItems[0]);
      if (chipHost?.chips?.[0]) chipHost.chips[0].classList.add('is-active');
    }
  } else if (primaryFile || items.length) {
    fileHost = mountFilePreview(scroll, primaryFile, {
      auto: Boolean(primaryFile),
      title: pathItems.length > 1
        ? (t('detail_file_pick') || 'Nội dung (chọn mục)')
        : (t('detail_file_content') || 'Nội dung file'),
    });
    if (items.length) {
      chipHost = appendChipList(
        scroll,
        t('detail_inventory') || 'Danh sách',
        items,
        node.kind || 'other',
        pathItems.length
          ? (it) => {
            const p = extractFsPath(it.path) || it.path;
            if (p && fileHost) fileHost.load(String(p));
          }
          : null,
      );
    }
  }

  // Agent tool lists
  const cur = Array.isArray(node.currentTools) ? node.currentTools : [];
  const rec = Array.isArray(node.recentTools) ? node.recentTools : [];
  appendChipList(scroll, t('detail_tools_now') || 'Tools đang dùng', cur, 'tool');
  appendChipList(scroll, t('detail_tools_recent') || 'Tools gần đây', rec, 'tool');

  // Linked neighbors (full list)
  const nbs = [];
  for (const e of network?.edges || []) {
    if (e.from === node.id) {
      const tn = (network.nodes || []).find((n) => n.id === e.to);
      if (tn) nbs.push({ dir: '→', n: tn, kind: e.kind, active: e.active });
    } else if (e.to === node.id) {
      const tn = (network.nodes || []).find((n) => n.id === e.from);
      if (tn) nbs.push({ dir: '←', n: tn, kind: e.kind, active: e.active });
    }
  }
  const links = el('div', 'net-detail-links');
  if (nbs.length) {
    links.append(el('div', 'net-detail-links-h', `${t('detail_links')} · ${nbs.length}`));
    for (const x of nbs) {
      const chip = el('button', `net-link-chip kind-${x.n.kind || 'tool'}${x.active ? ' hot' : ''}`, '');
      chip.type = 'button';
      chip.textContent = `${x.dir} ${x.n.label || x.n.id}`;
      chip.title = `${kindLabels[x.n.kind] || x.n.kind}: ${x.n.label || x.n.id}`;
      chip.addEventListener('click', (ev) => {
        ev.stopPropagation();
        setNetFocus(x.n.id);
      });
      links.append(chip);
    }
    scroll.append(links);
  }

  netDetail.replaceChildren(head, scroll);
  // Detail is docked above EXPLORER — scroll panel into view
  document.getElementById('sidebarDetailPanel')?.scrollIntoView?.({ block: 'start' });
}

function initNetDetailHost() {
  // Detail lives in sidebar — no modal backdrop
  setSidebarDetailOpen(false);
}

function setNetFocus(id) {
  if (!id) {
    // Close detail only — do NOT clear sticky solo agent
    netFocusId = null;
  } else {
    netFocusId = id;
    // Pin solo agent to the selected node (or its owner)
    const owner = agentIdFromNode(lastNetwork, id);
    if (owner) netSoloId = owner;
    else if ((lastNetwork?.nodes || []).some((n) => n.id === id && n.kind === 'agent')) {
      netSoloId = id;
    }
  }
  // force re-paint highlight without waiting for data change
  fpNet = '';
  if (lastNetwork) renderNetwork(lastNetwork);
}

const COL_ORDER = ['cli', 'agent', 'model', 'workspace', 'process', 'tool', 'mcp'];

function nodeColKey(n) {
  const k = n?.kind || 'tool';
  if (k === 'cli' || k === 'agent' || k === 'model' || k === 'workspace' || k === 'process') return k;
  if (k === 'mcp' || k === 'skill' || k === 'plugin' || k === 'rule') return 'mcp';
  return 'tool';
}

function colIndexOf(n) {
  const i = COL_ORDER.indexOf(nodeColKey(n));
  return i < 0 ? 4 : i;
}

/**
 * PCB path with rounded elbows. midX must sit in a gutter (never on a node disc).
 */
function edgePath(x1, y1, x2, y2, midX) {
  const f = (n) => n.toFixed(1);
  const mx = Number.isFinite(midX) ? midX : (x1 + x2) / 2;

  if (Math.abs(y1 - y2) < 1) {
    return `M ${f(x1)} ${f(y1)} L ${f(x2)} ${f(y2)}`;
  }
  if (Math.abs(x1 - x2) < 1) {
    return `M ${f(x1)} ${f(y1)} L ${f(x2)} ${f(y2)}`;
  }

  const dx1 = Math.abs(mx - x1);
  const dy = Math.abs(y2 - y1);
  const dx2 = Math.abs(x2 - mx);
  const r = Math.min(7, dx1 * 0.4, dy * 0.4, dx2 * 0.4, 9);
  if (r < 2) {
    return `M ${f(x1)} ${f(y1)} L ${f(mx)} ${f(y1)} L ${f(mx)} ${f(y2)} L ${f(x2)} ${f(y2)}`;
  }
  const sx = Math.sign(mx - x1) || 1;
  const sy = Math.sign(y2 - y1) || 1;
  const sx2 = Math.sign(x2 - mx) || 1;
  return (
    `M ${f(x1)} ${f(y1)}`
    + ` L ${f(mx - sx * r)} ${f(y1)}`
    + ` Q ${f(mx)} ${f(y1)} ${f(mx)} ${f(y1 + sy * r)}`
    + ` L ${f(mx)} ${f(y2 - sy * r)}`
    + ` Q ${f(mx)} ${f(y2)} ${f(mx + sx2 * r)} ${f(y2)}`
    + ` L ${f(x2)} ${f(y2)}`
  );
}

/**
 * Place vertical bus in the gutter immediately left of the target column
 * so the rail never runs through node icons in intermediate columns.
 */
function gutterBusX(cols, fromCol, toCol, x1, x2) {
  const fi = COL_ORDER.indexOf(fromCol);
  const ti = COL_ORDER.indexOf(toCol);
  if (fi < 0 || ti < 0 || fi === ti) return (x1 + x2) / 2;
  // Gutter between previous column and target
  const leftKey = COL_ORDER[Math.max(0, ti - 1)];
  const rightKey = COL_ORDER[ti];
  const leftX = cols[leftKey] ?? Math.min(x1, x2);
  const rightX = cols[rightKey] ?? Math.max(x1, x2);
  // Stay clear of both discs (~28px half)
  const clear = 30;
  const lo = Math.min(leftX, rightX) + clear;
  const hi = Math.max(leftX, rightX) - clear;
  if (hi <= lo) return (leftX + rightX) / 2;
  return (lo + hi) / 2;
}

/**
 * Circuit bus: one vertical rail per (source → target-column), always in a column gutter.
 */
function assignEdgeLanes(edges, map, cols, soloId, edgeKeyFn) {
  /** @type {Map<string, number>} */
  const lanes = new Map();
  const channels = new Map();
  const soloNode = soloId ? map.get(soloId) : null;
  const soloCliId = soloNode?.cliId
    || (soloNode?.agentId ? `cli:${String(soloNode.agentId).toLowerCase()}` : null);

  for (const e of edges) {
    if (soloId) {
      const touchesSolo = e.from === soloId || e.to === soloId;
      const touchesCli = soloCliId && (e.from === soloCliId || e.to === soloCliId);
      if (!touchesSolo && !touchesCli) continue;
    }
    const a = map.get(e.from);
    const b = map.get(e.to);
    if (!a || !b) continue;
    const ch = `${e.from}|${nodeColKey(b)}`;
    if (!channels.has(ch)) channels.set(ch, []);
    channels.get(ch).push(e);
  }

  for (const group of channels.values()) {
    const a = map.get(group[0].from);
    const b0 = map.get(group[0].to);
    if (!a || !b0) continue;
    const rA = (a.kind === 'agent' || a.kind === 'cli') ? 24 : 20;
    const rB = (b0.kind === 'agent' || b0.kind === 'cli') ? 24 : 20;
    const x1 = a.x + rA;
    const x2 = b0.x - rB;
    const busX = gutterBusX(cols, nodeColKey(a), nodeColKey(b0), x1, x2);
    for (const e of group) lanes.set(edgeKeyFn(e), busX);
  }
  return lanes;
}

/**
 * Keep ownership edges for skill/rule/plugin so map shows who has what.
 * Drop only same-row long-span hops that would cut through intermediate icons.
 */
function simplifyEdgesForView(edges, map) {
  const out = [];
  for (const e of edges) {
    const a = map.get(e.from);
    const b = map.get(e.to);
    if (!a || !b) continue;

    const ia = colIndexOf(a);
    const ib = colIndexOf(b);
    const span = Math.abs(ib - ia);
    const sameRow = Math.abs((a.y ?? 0) - (b.y ?? 0)) < 8;

    // Same-row multi-column hop would draw through intermediate discs — skip
    // (skill/rule fan uses different Y so still drawn)
    if (sameRow && span > 1) continue;
    out.push(e);
  }
  return out.length ? out : edges;
}

/**
 * Evenly space multi-node columns (tool / MCP). Spine cols (1 node) keep agent.y.
 * Gap ≥ disc diameter so a horizontal wire at another Y cannot clip a disc.
 */
function evenDistributeStack(placed, colX, padT, gapMin = 58) {
  if (colX == null) return;
  const list = [...placed.values()]
    .filter((p) => Math.abs(p.x - colX) < 3)
    .sort((a, b) => a.y - b.y || String(a.id).localeCompare(String(b.id)));
  if (list.length <= 1) return;
  const gap = Math.max(gapMin, 58);
  const start = padT + 20;
  list.forEach((p, i) => {
    p.y = start + i * gap;
  });
}

/**
 * Re-sync exclusive spine satellites (model/workspace/process) to their owner agent Y
 * so the main row stays collinear and wires never cross foreign icons.
 */
function resyncSpineToAgents(placed, byOwner) {
  for (const [agentId, list] of byOwner) {
    const agent = placed.get(agentId);
    if (!agent) continue;
    for (const n of list) {
      if (n.kind === 'model' || n.kind === 'workspace' || n.kind === 'process') {
        const p = placed.get(n.id);
        if (p) p.y = agent.y;
      }
    }
  }
}

/**
 * Universal monochrome outline icons (Lucide/Feather-style, 24├ù24).
 * Stroke-only + currentColor — same set for map, legend, chips, theme.
 */


/** Resolve icon key from node kind / tool name. */

/** Build monochrome outline SVG (Lucide-style stroke). */

/** Inline icon for tool chips / history rows. */

/** Ensure monochrome SVG icon inside map node group. */

/** Legend uses identical outline icons + kind colors as map nodes. */

/**
 * Layered layout (left → right):
 *   CLI | Agent/Subagent | Model | Workspace | Process | Tools | MCP/REF
 * - CLI product nodes in col 1; agent sessions / subagents in col 2
 * - Live/working agents fill the main band; idle agents sit in a compact rest row
 * - Exclusive satellites align to owner agent Y (lane offsets)
 * - Shared resources at average owner Y, then column collision resolve
 */
function layoutNetwork(network, availW) {
  const nodes = [...(network?.nodes || [])];
  const edges = network?.edges || [];
  if (!nodes.length) return { placed: [], edges: [], map: new Map(), cols: null };

  // Full-width 7 columns — pad matches legend alignment (same % as content)
  const MAP_W = Math.max(820, Math.floor(availW || netShellWidth()));
  // Extra right pad for MCP/REF side labels next to icons
  const padL = Math.round(Math.max(44, MAP_W * 0.05));
  const padR = Math.round(Math.max(96, MAP_W * 0.10));
  const colKeys = ['cli', 'agent', 'model', 'workspace', 'process', 'tool', 'mcp'];
  const span = Math.max(1, MAP_W - padL - padR);
  const step = span / (colKeys.length - 1);
  const COL = {};
  for (let i = 0; i < colKeys.length; i += 1) {
    COL[colKeys[i]] = Math.round(padL + step * i);
  }
  const colX = (kind) => {
    if (kind === 'cli') return COL.cli;
    if (kind === 'agent') return COL.agent;
    if (kind === 'model') return COL.model;
    if (kind === 'workspace') return COL.workspace;
    if (kind === 'process') return COL.process;
    if (kind === 'mcp' || kind === 'skill' || kind === 'plugin' || kind === 'rule') return COL.mcp;
    return COL.tool;
  };

  const kindRank = {
    cli: 0, agent: 1, model: 2, workspace: 3, process: 4,
    terminal: 5, file: 6, web: 7, browser: 8, tool: 9,
    mcp: 10, skill: 11, plugin: 12, rule: 13,
  };

  const owners = new Map();
  for (const e of edges) {
    if (!owners.has(e.to)) owners.set(e.to, []);
    if (!owners.get(e.to).includes(e.from)) owners.get(e.to).push(e.from);
  }

  let agents = nodes.filter((n) => n.kind === 'agent');
  const clis = nodes.filter((n) => n.kind === 'cli');
  const others = nodes.filter((n) => n.kind !== 'agent' && n.kind !== 'cli');

  const agentScore = (a) => {
    if (ACTIVE_PHASES.has(a.phase)) return 0;
    if (a.alive || a.processAlive) return 1;
    return 2;
  };
  agents = agents.slice().sort((a, b) => {
    const d = agentScore(a) - agentScore(b);
    if (d) return d;
    return String(a.label || a.id).localeCompare(String(b.label || b.id));
  });

  const placed = new Map();
  // Height grows with content; width already set from shell
  const padT = 28;
  // Soft floor — grows with satellites later
  let padB = padT + 200;
  const liveAgents = agents.filter((a) => agentScore(a) < 2);
  const idleAgents = agents.filter((a) => agentScore(a) === 2);

  /**
   * Compact agent stack (fixed gap) — never stretch to fill the band.
   * Final vertical centering happens after all satellites are placed.
   */
  const placeStack = (list, y0) => {
    if (!list.length) return;
    const minGap = 100;
    if (list.length === 1) {
      placed.set(list[0].id, { ...list[0], x: COL.agent, y: y0 });
      return;
    }
    list.forEach((node, i) => {
      placed.set(node.id, { ...node, x: COL.agent, y: y0 + i * minGap });
    });
    const lastY = y0 + minGap * (list.length - 1);
    if (lastY > padB) padB = lastY;
  };

  // Live agents first (top of compact block), then idle — block later centered as a whole
  if (liveAgents.length && idleAgents.length && agents.length > 5) {
    placeStack(liveAgents, padT + 20);
    const liveLast = placed.get(liveAgents[liveAgents.length - 1].id)?.y ?? padT;
    placeStack(idleAgents, liveLast + 120);
  } else {
    placeStack(agents, padT + 20);
  }

  // CLI column: align each product to the average Y of its agent sessions
  const clisSorted = clis.slice().sort((a, b) =>
    agentScore(a) - agentScore(b)
    || String(a.label || a.id).localeCompare(String(b.label || b.id)),
  );
  const usedCliY = [];
  for (const cli of clisSorted) {
    const kids = agents.filter(
      (a) => a.cliId === cli.id
        || String(a.agentId || '').toLowerCase() === String(cli.agentId || '').toLowerCase(),
    );
    const ys = kids.map((k) => placed.get(k.id)?.y).filter((y) => Number.isFinite(y));
    let y = ys.length ? ys.reduce((s, v) => s + v, 0) / ys.length : padT + 20;
    // avoid overlap when multiple CLIs share the same band
    let guard = 0;
    while (guard < 30 && usedCliY.some((uy) => Math.abs(uy - y) < 90)) {
      y += 96;
      guard += 1;
    }
    usedCliY.push(y);
    placed.set(cli.id, { ...cli, x: COL.cli, y });
    if (y > padB) padB = y;
  }

  // Spine ownership: satellites hang off agent sessions (not CLI), except inventory on CLI
  const byOwner = new Map(agents.map((a) => [a.id, []]));
  for (const c of clis) byOwner.set(c.id, []);
  const shared = [];
  const orphanConfig = [];
  for (const n of others) {
    const oids = (owners.get(n.id) || []).filter((id) => placed.has(id));
    if (oids.length === 0) {
      // Inventory (MCP/skill/…) without a kept agent — stack in MCP column
      if (n.kind === 'mcp' || n.kind === 'skill' || n.kind === 'plugin' || n.kind === 'rule') {
        orphanConfig.push(n);
      } else {
        shared.push(n);
      }
    } else if (oids.length === 1) {
      const oid = oids[0];
      if (!byOwner.has(oid)) byOwner.set(oid, []);
      byOwner.get(oid).push(n);
    } else {
      // Prefer agent session owner over CLI when both own the same node
      const agentOwner = oids.find((id) => placed.get(id)?.kind === 'agent');
      if (agentOwner) {
        if (!byOwner.has(agentOwner)) byOwner.set(agentOwner, []);
        byOwner.get(agentOwner).push(n);
      } else {
        shared.push(n);
      }
    }
  }

  // Spine (model/ws/process): same Y as agent. Tool/MCP: even stack (no overlap with wires).
  for (const [agentId, list] of byOwner) {
    const agent = placed.get(agentId);
    if (!agent) continue;
    const buckets = new Map();
    for (const n of list) {
      let k = 'tool';
      if (n.kind === 'model' || n.kind === 'workspace' || n.kind === 'process') k = n.kind;
      else if (n.kind === 'mcp' || n.kind === 'skill' || n.kind === 'plugin' || n.kind === 'rule') k = 'mcp';
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(n);
    }
    for (const [bucket, items] of buckets) {
      items.sort((a, b) =>
        (kindRank[a.kind] ?? 9) - (kindRank[b.kind] ?? 9)
        || String(a.label || a.id).localeCompare(String(b.label || b.id)),
      );
      if (bucket === 'model' || bucket === 'workspace' || bucket === 'process') {
        // Exactly one spine node — collinear with agent so wire is pure horizontal
        items.forEach((node) => {
          placed.set(node.id, { ...node, x: colX(bucket), y: agent.y });
          if (agent.y > padB) padB = agent.y;
        });
      } else {
        // Even vertical stack starting near agent (fan-out below / around)
        const gap = 58;
        const n = items.length;
        const start = n <= 1 ? agent.y : agent.y - ((n - 1) * gap) / 2;
        items.forEach((node, i) => {
          const y = n <= 1 ? agent.y : start + i * gap;
          const x = colX(bucket === 'tool' ? (node.kind || 'tool') : 'mcp');
          placed.set(node.id, { ...node, x, y });
          if (y > padB) padB = y;
        });
      }
    }
  }

  // Orphan MCP/skill/plugin/rule: even stack in MCP column (top-aligned under pad)
  if (orphanConfig.length) {
    orphanConfig.sort((a, b) =>
      (kindRank[a.kind] ?? 9) - (kindRank[b.kind] ?? 9)
      || String(a.label || a.id).localeCompare(String(b.label || b.id)),
    );
    orphanConfig.forEach((node, i) => {
      // Temporary y; evenDistributeStack finalizes MCP column
      placed.set(node.id, { ...node, x: COL.mcp, y: padT + 20 + i * 58 });
    });
  }

  shared.sort((a, b) =>
    (kindRank[a.kind] ?? 9) - (kindRank[b.kind] ?? 9)
    || String(a.id).localeCompare(String(b.id)),
  );
  const sharedColUsed = new Map();
  for (const node of shared) {
    const oids = owners.get(node.id) || [];
    let sy = 0;
    let c = 0;
    for (const id of oids) {
      const p = placed.get(id);
      if (!p) continue;
      sy += p.y;
      c += 1;
    }
    const x = colX(node.kind || 'tool');
    let y = c ? sy / c : (padT + padB) / 2;
    const colKey = `${Math.round(x)}`;
    const used = sharedColUsed.get(colKey) || [];
    let guard = 0;
    while (guard < 40 && used.some((uy) => Math.abs(uy - y) < 52)) {
      y += 56;
      guard += 1;
    }
    used.push(y);
    sharedColUsed.set(colKey, used);
    placed.set(node.id, { ...node, x, y });
    if (y > padB) padB = y;
  }

  // Even stacks for multi-node columns (clear of each other + wire clearance)
  evenDistributeStack(placed, COL.mcp, padT, 58);
  evenDistributeStack(placed, COL.tool, padT, 58);
  evenDistributeStack(placed, COL.agent, padT, 100);
  evenDistributeStack(placed, COL.cli, padT, 100);
  // Keep model/ws/process locked to owner agent Y after agent stack moves
  resyncSpineToAgents(placed, byOwner);
  // Re-align CLI to its agent sessions after agent column may have shifted
  for (const cli of clisSorted) {
    const p = placed.get(cli.id);
    if (!p) continue;
    const kids = agents.filter(
      (a) => a.cliId === cli.id
        || String(a.agentId || '').toLowerCase() === String(cli.agentId || '').toLowerCase(),
    );
    const ys = kids.map((k) => placed.get(k.id)?.y).filter((y) => Number.isFinite(y));
    if (ys.length) p.y = ys.reduce((s, v) => s + v, 0) / ys.length;
  }

  // Collision resolve per column
  const byCol = new Map();
  for (const p of placed.values()) {
    const key = Math.round(p.x);
    if (!byCol.has(key)) byCol.set(key, []);
    byCol.get(key).push(p);
  }
  for (const list of byCol.values()) {
    list.sort((a, b) => a.y - b.y || String(a.id).localeCompare(String(b.id)));
    const hasPrimary = list.some((n) => n.kind === 'agent' || n.kind === 'cli');
    const minGap = hasPrimary ? 100 : 58;
    for (let i = 1; i < list.length; i += 1) {
      const prev = list[i - 1];
      const cur = list[i];
      if (cur.y - prev.y < minGap) cur.y = prev.y + minGap;
    }
    const first = list[0];
    if (first && first.y < padT + 12) {
      const shift = padT + 12 - first.y;
      for (const p of list) p.y += shift;
    }
    const last = list[list.length - 1];
    if (last && last.y > padB) padB = last.y;
  }
  resyncSpineToAgents(placed, byOwner);

  for (const p of placed.values()) {
    p.x = Math.min(MAP_W - padR, Math.max(padL, p.x));
    p.y = Math.max(padT, p.y);
    if (p.y > padB) padB = p.y;
  }

  // Top-align content (not vertical center) — spine stays near top, even stacks below
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of placed.values()) {
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  if (!Number.isFinite(minY)) {
    minY = padT;
    maxY = padT;
  }
  const topPad = padT + 16;
  const shiftY = topPad - minY;
  for (const p of placed.values()) p.y += shiftY;
  maxY += shiftY;
  const mapHFinal = Math.max(380, Math.ceil(maxY + 56));

  const live = new Set(nodes.map((n) => n.id));
  for (const id of [...netPos.keys()]) {
    if (!live.has(id)) netPos.delete(id);
  }

  return {
    placed: [...placed.values()],
    edges,
    map: placed,
    cols: COL,
    mapH: mapHFinal,
    mapW: MAP_W,
    colStep: step,
    hasIdleBand: liveAgents.length > 0 && idleAgents.length > 0,
  };
}

function networkSignature(network) {
  const nodes = (network?.nodes || []).map((n) => [
    n.id, n.kind, n.label, n.phase, n.alive, n.active, n.processAlive, n.status,
  ]);
  const edges = (network?.edges || []).map((e) => [e.from, e.to, e.active, e.kind]);
  nodes.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  edges.sort((a, b) => `${a[0]}>${a[1]}`.localeCompare(`${b[0]}>${b[1]}`));
  return stableJson({ nodes, edges });
}

function ensureNetChrome(cols, mapH = 520, colStep = 180) {
  let chrome = netSvg.querySelector('g.net-chrome');
  if (!chrome) {
    chrome = svgEl('g', { class: 'net-chrome' });
    netSvg.insertBefore(chrome, netSvg.firstChild);
  }
  while (chrome.firstChild) chrome.removeChild(chrome.firstChild);

  const defs = netSvg.querySelector('defs.net-defs') || svgEl('defs', { class: 'net-defs' });
  if (!defs.parentNode) netSvg.insertBefore(defs, netSvg.firstChild);
  if (!defs.querySelector('#net-soft-shadow')) {
    const f = svgEl('filter', {
      id: 'net-soft-shadow',
      x: '-40%',
      y: '-40%',
      width: '180%',
      height: '180%',
    });
    f.append(svgEl('feDropShadow', {
      dx: '0',
      dy: '1.5',
      stdDeviation: '2.2',
      'flood-color': '#000',
      'flood-opacity': '0.35',
    }));
    defs.append(f);
  }

  // No in-map column bands/labels — kinds are shown only in the header legend
  return chrome;
}

function upsertEdgePath(layer, key, d, cls) {
  let el = null;
  for (const node of layer.querySelectorAll('path[data-key]')) {
    if (node.dataset.key === key) {
      el = node;
      break;
    }
  }
  if (!el) {
    el = svgEl('path', { d: d, class: cls, fill: 'none' });
    el.dataset.key = key;
    layer.append(el);
  } else {
    el.setAttribute('d', d);
    if (el.getAttribute('class') !== cls) el.setAttribute('class', cls);
  }
  return el;
}

function renderNetwork(network) {
  if (!netSvg) return;
  ensureNetResizeObserver();
  const filtered = filterNetwork(network, filterMode);
  // Drop focus / solo pin if node vanished after filter
  if (netFocusId && !(filtered.nodes || []).some((n) => n.id === netFocusId)) {
    netFocusId = null;
  }
  if (netSoloId && !(filtered.nodes || []).some((n) => n.id === netSoloId && n.kind === 'agent')) {
    netSoloId = null;
  }
  // One agent at a time: sticky solo (or focus owner) — × does not reset solo
  const soloId = resolveSoloAgentId(filtered, netFocusId || netSoloId);
  if (soloId && !netSoloId) netSoloId = soloId;
  const view = soloAgentView(filtered, soloId) || filtered;
  const focusKey = `${soloId || ''}|${netFocusId || ''}|${netSoloId || ''}`;
  // Layout width = scroll viewport; zoom only scales CSS width (scroll when >100%)
  const shellW = netShellWidth();
  const sig = `layout-v31-cli-agent|${shellW}|${netZoom}|${filterMode}|${focusKey}|${networkSignature(view)}`;
  // force rebuild if legacy giant nested <svg> icons still present
  const hasLegacyGiant = Boolean(netSvg.querySelector('g.node-icon-g > svg'));
  if (sig === fpNet && !hasLegacyGiant && netSvg.querySelector('g.node-icon-g .node-icon-stroke') && netSvg.querySelector('path.net-edge, line.net-edge')) return;
  fpNet = sig;
  if (hasLegacyGiant) {
    for (const wrap of netSvg.querySelectorAll('g.node-icon-g')) {
      while (wrap.firstChild) wrap.removeChild(wrap.firstChild);
      delete wrap.dataset.icon;
    }
  }

  const laid = layoutNetwork(view, shellW);
  const placed = laid.placed;
  const edges = laid.edges;
  const map = laid.map;
  const mapH = laid.mapH || 520;
  const mapW = laid.mapW || shellW;
  const COL = laid.cols || {
    cli: 48,
    agent: 170,
    model: 300,
    workspace: 430,
    process: 560,
    tool: 690,
    mcp: 820,
  };
  const colStep = laid.colStep || ((mapW - 180) / 6);
  const neighbors = netNeighborIds(view, soloId);
  const focusing = Boolean(soloId);
  // Detail panel only when user selected a node (X / Esc / empty click clears)
  const detailId = netFocusId || null;

  // Full-bleed SVG; zoom via CSS width on #net inside .net-scroll
  netSvg.setAttribute('viewBox', `0 0 ${mapW} ${mapH}`);
  netSvg.setAttribute('preserveAspectRatio', 'xMinYMin meet');
  netSvg.removeAttribute('height');
  applyNetZoom();
  // Legend X% must match column centers in viewBox
  syncLegendToCols(COL, mapW);

  let edgeLayer = netSvg.querySelector('g.net-edges');
  let nodeLayer = netSvg.querySelector('g.net-nodes');
  let empty = netSvg.querySelector('text.net-empty');

  if (!placed.length) {
    if (!empty) {
      while (netSvg.firstChild) netSvg.removeChild(netSvg.firstChild);
      empty = svgEl('text', { x: mapW / 2, y: mapH / 2, 'text-anchor': 'middle', class: 'net-empty' });
      empty.textContent = filterMode === 'working'
        ? t('net_empty_working')
        : t('net_empty');
      netSvg.append(empty);
    } else {
      empty.textContent = filterMode === 'working'
        ? t('net_empty_working')
        : t('net_empty');
    }
    renderNetDetail(null, filtered);
    return;
  }
  if (empty) empty.remove();
  const hub = netSvg.querySelector('circle.net-hub');
  if (hub) hub.remove();
  for (const line of [...netSvg.querySelectorAll('g.net-edges line')]) line.remove();

  ensureNetChrome(COL, mapH, colStep);

  if (!edgeLayer) {
    edgeLayer = svgEl('g', { class: 'net-edges' });
    netSvg.append(edgeLayer);
  }
  if (!nodeLayer) {
    nodeLayer = svgEl('g', { class: 'net-nodes' });
    netSvg.append(nodeLayer);
  }

  const edgeKey = function (e) {
    return e.from + '=>' + e.to;
  };
  const liveEdgeKeys = new Set();
  const sortedEdges = edges.slice().sort(function (a, b) {
    return Number(Boolean(a.active)) - Number(Boolean(b.active));
  });

  const drawEdges = simplifyEdgesForView(sortedEdges, map);
  const edgeLanes = assignEdgeLanes(drawEdges, map, COL, soloId, edgeKey);

  const soloNode = soloId ? map.get(soloId) || (view.nodes || []).find((n) => n.id === soloId) : null;
  const soloCliId = soloNode?.cliId
    || (soloNode?.agentId ? `cli:${String(soloNode.agentId).toLowerCase()}` : null);

  for (const e of drawEdges) {
    const a = map.get(e.from);
    const b = map.get(e.to);
    if (!a || !b) continue;
    // Solo agent edges + its CLI product edges (CLI→session / inventory)
    if (soloId) {
      const touchesSolo = e.from === soloId || e.to === soloId;
      const touchesCli = soloCliId && (e.from === soloCliId || e.to === soloCliId);
      if (!touchesSolo && !touchesCli) continue;
    }
    const key = edgeKey(e);
    // Wire color follows destination node (circuit net → component)
    const wireKind = b.kind || e.kind || 'tool';
    const active = Boolean(e.active);
    // Attach outside disc (+4) so stroke never clips icon glyphs
    const primaryR = (k) => (k === 'agent' || k === 'cli' ? 22 : 18);
    const rA = primaryR(a.kind) + 4;
    const rB = primaryR(b.kind) + 4;
    const x1 = a.x + rA;
    const x2 = b.x - rB;
    const midX = edgeLanes.get(key) ?? gutterBusX(COL, nodeColKey(a), nodeColKey(b), x1, x2);
    const d = edgePath(x1, a.y, x2, b.y, midX);
    liveEdgeKeys.add(key);

    if (active) {
      liveEdgeKeys.add(key + ':base');
      upsertEdgePath(edgeLayer, key + ':base', d, 'net-edge circuit active-base kind-' + wireKind);
      upsertEdgePath(edgeLayer, key, d, 'net-edge circuit active kind-' + wireKind);
    } else {
      for (const eln of [...edgeLayer.querySelectorAll('[data-key]')]) {
        if (eln.dataset.key === key + ':base' || eln.dataset.key === key + ':packet') eln.remove();
      }
      upsertEdgePath(edgeLayer, key, d, 'net-edge circuit dim kind-' + wireKind);
    }
  }

  // Drop legacy flying packet dots + any orphan edge layers
  for (const eln of [...edgeLayer.querySelectorAll('[data-key]')]) {
    const k = eln.dataset.key || '';
    if (k.endsWith(':packet') || !liveEdgeKeys.has(k)) eln.remove();
  }

  // Nodes always above edges (re-append keeps paint order)
  if (nodeLayer.parentNode === netSvg) netSvg.appendChild(nodeLayer);

  const existingNodes = new Map();
  for (const g of [...nodeLayer.querySelectorAll('g.net-node')]) {
    existingNodes.set(g.dataset.id, g);
  }
  for (const pair of existingNodes) {
    if (!map.has(pair[0])) pair[1].remove();
  }

  const agentsAll = placed.filter((n) => n.kind === 'agent');
  const soloPlaced = soloId ? placed.find((p) => p.id === soloId) : null;
  const soloCliKey = soloPlaced?.cliId
    || (soloPlaced?.agentId ? `cli:${String(soloPlaced.agentId).toLowerCase()}` : null);

  for (const n of placed) {
    const isAgent = n.kind === 'agent';
    const isCli = n.kind === 'cli';
    const isPrimary = isAgent || isCli;
    // Slightly larger discs for CLI + agent
    const r = isPrimary ? 22 : 18;
    const hot = n.alive || n.active || n.processAlive || ACTIVE_PHASES.has(n.phase);
    const idle = isPrimary && !hot && (n.phase === 'idle' || !n.alive);
    const isSolo = isAgent && n.id === soloId;
    // Focus ring only for explicit selection (not auto-solo) so × can hide the panel
    const isFocus = Boolean(detailId) && n.id === detailId;
    const isNeighbor = Boolean(detailId) && neighbors.has(n.id);
    // Dim other agent sessions; keep active CLI bright, other CLIs soft
    const isFaded = isAgent
      ? n.id !== soloId
      : (isCli && soloCliKey ? n.id !== soloCliKey : false);
    const clsParts = ['net-node', 'kind-' + (n.kind || 'tool'), hot ? 'hot' : 'cool'];
    if (idle) clsParts.push('idle');
    if (isSolo) clsParts.push('solo');
    if (isFocus) clsParts.push('focus');
    if (isNeighbor && !isFocus) clsParts.push('neighbor');
    if (isFaded) clsParts.push('faded');
    if (n.phase) clsParts.push('phase-' + n.phase);
    const cls = clsParts.join(' ');
    let g = existingNodes.get(n.id);
    if (!g) {
      g = svgEl('g', {
        class: cls,
        transform: 'translate(' + n.x + ',' + n.y + ')',
      });
      g.dataset.id = n.id;
            g.setAttribute('tabindex', '0');
            g.setAttribute('role', 'button');
            g.setAttribute('filter', 'url(#net-soft-shadow)');
            g.style.cursor = 'pointer';
            // invisible hit target so clicks on labels/icons always hit the node group
            g.append(svgEl('circle', { r: String(r + 14), class: 'node-hit', fill: 'transparent', stroke: 'none' }));
            g.append(svgEl('circle', { r: r, class: 'node-disc' }));
            g.append(svgEl('g', { class: 'node-icon-g' }));
            // MCP/REF column: label beside icon. Others (agent/model/…): under disc
            if (isSideLabelKind(n.kind)) {
              g.append(svgEl('text', {
                x: r + 12,
                y: 5,
                'text-anchor': 'start',
                class: 'node-label node-label-side',
              }));
            } else {
              g.append(svgEl('text', {
                y: r + 18,
                'text-anchor': 'middle',
                class: 'node-label',
              }));
              if (isPrimary) {
                g.append(svgEl('text', { y: r + 34, 'text-anchor': 'middle', class: 'node-sub' }));
              }
            }
            g.append(svgEl('title'));
            nodeLayer.append(g);
    } else {
      g.setAttribute('transform', 'translate(' + n.x + ',' + n.y + ')');
      if (g.getAttribute('class') !== cls) g.setAttribute('class', cls);
      if (!g.getAttribute('filter')) g.setAttribute('filter', 'url(#net-soft-shadow)');
      if (!g.getAttribute('tabindex')) g.setAttribute('tabindex', '0');
      if (!g.getAttribute('role')) g.setAttribute('role', 'button');
      g.style.cursor = 'pointer';
      const legacy = g.querySelector('text.node-icon');
      if (legacy) legacy.remove();
      let lab = g.querySelector('text.node-label');
      if (!lab) {
        lab = isSideLabelKind(n.kind)
          ? svgEl('text', { x: r + 12, y: 5, 'text-anchor': 'start', class: 'node-label node-label-side' })
          : svgEl('text', { y: r + 18, 'text-anchor': 'middle', class: 'node-label' });
        g.append(lab);
      }
      if (isSideLabelKind(n.kind)) {
        lab.classList.add('node-label-side');
        lab.setAttribute('text-anchor', 'start');
        lab.setAttribute('x', String(r + 12));
        lab.setAttribute('y', '5');
        g.querySelector('text.node-sub')?.remove();
      } else {
        lab.classList.remove('node-label-side');
        lab.setAttribute('text-anchor', 'middle');
        lab.removeAttribute('x');
        lab.setAttribute('y', String(r + 18));
        if (isPrimary) {
          if (!g.querySelector('text.node-sub')) {
            g.append(svgEl('text', { y: r + 34, 'text-anchor': 'middle', class: 'node-sub' }));
          }
        } else {
          g.querySelector('text.node-sub')?.remove();
        }
      }
    }

    let pulse = g.querySelector('circle.node-pulse');
    const wantPulse = isPrimary && hot && !isFaded;
    if (wantPulse && !pulse) {
      pulse = svgEl('circle', { r: r + 6, class: 'node-pulse' });
      g.insertBefore(pulse, g.querySelector('.node-disc') || g.firstChild);
    } else if (!wantPulse && pulse) {
      pulse.remove();
    } else if (pulse) {
      pulse.setAttribute('r', String(r + 6));
    }

    let ring = g.querySelector('circle.node-focus-ring');
    if (isFocus && !ring) {
      ring = svgEl('circle', { r: r + 8, class: 'node-focus-ring' });
      g.insertBefore(ring, g.querySelector('.node-disc') || g.firstChild);
    } else if (!isFocus && ring) {
      ring.remove();
    } else if (ring) {
      ring.setAttribute('r', String(r + 8));
    }

    const disc = g.querySelector('circle.node-disc');
    if (disc) disc.setAttribute('r', String(r));
    let hit = g.querySelector('circle.node-hit');
    if (!hit) {
      hit = svgEl('circle', { r: String(r + 14), class: 'node-hit', fill: 'transparent', stroke: 'none' });
      g.insertBefore(hit, g.firstChild);
    } else {
      if (isSideLabelKind(n.kind)) {
        // Cover disc + side caption
        hit.setAttribute('r', String(r + 22));
        hit.setAttribute('cx', String(Math.round(r * 0.55)));
        hit.setAttribute('cy', '0');
      } else {
        hit.setAttribute('r', String(r + 16));
        hit.setAttribute('cx', '0');
        hit.setAttribute('cy', '4');
      }
    }
    const label = g.querySelector('text.node-label');
    if (label) {
      if (isSideLabelKind(n.kind)) {
        label.classList.add('node-label-side');
        label.setAttribute('text-anchor', 'start');
        label.setAttribute('x', String(r + 12));
        label.setAttribute('y', '5');
      } else {
        label.classList.remove('node-label-side');
        label.setAttribute('text-anchor', 'middle');
        label.removeAttribute('x');
        label.setAttribute('y', String(r + 18));
      }
    }
    const sub = g.querySelector('text.node-sub');
    if (sub) sub.setAttribute('y', String(r + 34));

    syncNodeIcon(g, n, isPrimary);
    setText(label, netLabel(n, agentsAll));
    if (isPrimary && sub) {
      setText(sub, (phaseLabels[n.phase] || n.phase || '').slice(0, 14));
    }
    const aria = [kindLabels[n.kind] || n.kind, n.label, phaseLabels[n.phase] || n.phase || '', n.status || '']
      .filter(Boolean)
      .join(' · ');
    g.setAttribute('aria-label', aria);
    setText(
      g.querySelector('title'),
      [kindLabels[n.kind] || n.kind, n.label, n.status || n.phase || '', n.detail || n.title || '']
        .filter(Boolean)
        .join(' · '),
    );
  }

  // Detail only when explicitly selected (× clears detailId, keeps soloId)
  const focusNode = detailId
    ? map.get(detailId) || (view.nodes || []).find((n) => n.id === detailId) || null
    : null;
  renderNetDetail(focusNode, view);
}

/** Close map detail panel only — keep sticky solo agent (map stays on that node/agent). */
function clearNetDetail() {
  netFocusId = null;
  if (netDetail) netDetail.replaceChildren();
  setSidebarDetailOpen(false);
  fpNet = '';
  if (lastNetwork) renderNetwork(lastNetwork);
}

function connectionChips(item) {
  const conns = item.connections || [];
  if (!conns.length) {
    const fallback = [];
    if (item.model) fallback.push({ kind: 'model', label: item.model, active: item.alive });
    if (item.cwd) {
      const parts = String(item.cwd).replace(/\\/g, '/').split('/');
      fallback.push({ kind: 'workspace', label: parts[parts.length - 1], active: item.alive });
    }
    for (const t of (item.toolsNow || item.tools || []).slice(0, 4)) {
      fallback.push({ kind: toolMeta(t).className, label: t, active: true });
    }
    return fallback;
  }
  return [...conns].sort((a, b) => Number(b.active || b.now) - Number(a.active || a.now)).slice(0, 8);
}

function itemsSignature(items, withTime = false) {
  return stableJson(items.map((item) => ({
    id: item.id,
    agent: item.agent,
    title: item.title,
    status: item.status,
    statusText: item.statusText,
    action: item.action,
    model: item.model,
    cwd: item.cwd,
    alive: item.alive,
    processAlive: item.processAlive,
    tools: item.toolsNow || item.tools,
    chips: connectionChips(item).map((c) => [c.kind, c.label, c.active, c.now]),
    updatedAt: withTime ? item.updatedAt : undefined,
  })));
}

function renderFlow(items) {
  const sig = `${filterMode}|${itemsSignature(items, false)}`;
  if (sig === fpFlow && flow.children.length) {
    // still ok — structure unchanged
    return;
  }
  fpFlow = sig;

  if (!items.length) {
    const msg = filterMode === 'working'
      ? t('empty_working')
      : filterMode === 'all'
        ? t('empty_all')
        : t('empty_alive');
    if (flow.children.length === 1 && flow.children[0].classList.contains('empty')) {
      setText(flow.children[0], msg);
      return;
    }
    const empty = el('div', 'empty');
    empty.textContent = msg;
    flow.replaceChildren(empty);
    return;
  }

  // Map existing rows by data-id
  const existing = new Map();
  for (const row of [...flow.querySelectorAll('.flow-row')]) {
    existing.set(row.dataset.id, row);
  }
  const nextIds = new Set(items.map((i) => i.id));
  for (const [id, row] of existing) {
    if (!nextIds.has(id)) row.remove();
  }

  // Remove empty placeholder
  for (const node of [...flow.querySelectorAll('.empty')]) node.remove();

  items.forEach((item, index) => {
    let row = existing.get(item.id);
    if (!row) {
      row = el('div', 'flow-row');
      row.dataset.id = item.id;
      const agent = el('div', 'flow-node agent-node');
      agent.append(el('i', 'node-dot'), el('strong', '', ''), el('small', '', ''));
      const connector1 = el('div', 'connector');
      connector1.append(el('i'));
      const session = el('div', 'flow-node session-node');
      session.append(el('span', 'phase-name', ''), el('strong', '', ''), el('small', '', ''));
      const connector2 = el('div', 'connector');
      connector2.append(el('i'));
      const toolBox = el('div', 'flow-tools');
      row.append(agent, connector1, session, connector2, toolBox);
      flow.append(row);
    }
    // keep order
    if (flow.children[index] !== row) flow.insertBefore(row, flow.children[index] || null);

    const online = item.alive || item.processAlive;
    const agent = row.children[0];
    row.classList.toggle('is-live', Boolean(online));
    row.classList.toggle('is-working', ACTIVE_PHASES.has(item.status));
    setClass(agent.querySelector('i'), online ? 'node-dot live' : 'node-dot');
    setText(agent.querySelector('strong'), item.agent);
    setText(agent.querySelector('small'), liveLabel(item));

    const session = row.children[2];
    setClass(session, `flow-node session-node ${item.status}`);
    setText(session.querySelector('.phase-name'), phaseLabels[item.status] || item.status);
    setText(session.querySelector('strong'), item.title || t('no_title'));
    const detail = item.statusText || item.action || phaseLabels[item.status] || '';
    setText(session.querySelector('small'), detail);
    session.title = detail;

    const toolBox = row.children[4];
    const chips = connectionChips(item);
    const chipSig = stableJson(chips.map((c) => [c.kind, c.label, c.active, c.now]));
    if (toolBox.dataset.sig !== chipSig) {
      toolBox.dataset.sig = chipSig;
      if (!chips.length) {
        toolBox.replaceChildren(el('span', 'tool-node muted', t('no_touch')));
      } else {
        // Active first already sorted in connectionChips
        toolBox.replaceChildren(...chips.map((c) => {
          const kind = c.kind || 'tool';
          const meta = toolMeta(c.label);
          const hot = Boolean(c.active || c.now);
          const cls = ['tool-node', kind, hot ? 'hot' : 'dim', meta.className].join(' ');
          const chip = el('span', cls);
          const type = kindLabels[kind] || meta.type;
          const copy = el('span', 'tool-copy', c.label);
          chip.append(toolIconEl(meta, 13), copy, el('em', '', type));
          chip.title = hot
            ? `${t('using')} · ${type}: ${c.label}${c.detail ? `\n${c.detail}` : ''}`
            : `${type}: ${c.label}${c.detail ? `\n${c.detail}` : ''}`;
          return chip;
        }));
      }
    }
  });
}

function renderCards(items) {
  // Exclude relative time from structure sig; update times separately when possible
  const sig = `${filterMode}|${itemsSignature(items, false)}`;
  const existing = new Map();
  for (const art of [...board.querySelectorAll('article')]) {
    existing.set(art.dataset.id, art);
  }

  if (!items.length) {
    const msg = t('empty_board');
    if (board.children.length === 1 && board.children[0].classList.contains('empty')) {
      setText(board.children[0], msg);
      fpBoard = sig;
      return;
    }
    const empty = el('div', 'empty');
    empty.textContent = msg;
    board.replaceChildren(empty);
    fpBoard = sig;
    return;
  }

  for (const node of [...board.querySelectorAll('.empty')]) node.remove();

  const nextIds = new Set(items.map((i) => i.id));
  for (const [id, art] of existing) {
    if (!nextIds.has(id)) art.remove();
  }

  items.forEach((item, index) => {
    let article = existing.get(item.id);
    if (!article) {
      const node = template.content.cloneNode(true);
      article = node.querySelector('article');
      article.dataset.id = item.id;
      board.append(article);
    }
    if (board.children[index] !== article) {
      board.insertBefore(article, board.children[index] || null);
    }

    article.classList.toggle('live', Boolean(item.alive || item.processAlive));
    setText(article.querySelector('.agent'), item.agent);
    const phase = article.querySelector('.phase');
    setText(phase, phaseLabels[item.status] || item.status);
    setClass(phase, `phase ${item.status}`);
    phase.title = phaseShort[item.status] || item.status;
    setText(article.querySelector('h3'), item.title || t('no_title'));
    setText(
      article.querySelector('.action'),
      item.statusText || item.action || t('no_activity'),
    );

    const metaRow = article.querySelector('.meta-row');
    if (metaRow) {
      const metaSig = `${item.model || ''}|${item.cwd || ''}`;
      if (metaRow.dataset.sig !== metaSig) {
        metaRow.dataset.sig = metaSig;
        metaRow.replaceChildren();
        if (item.model) metaRow.append(el('span', 'meta-chip model', t('model_chip', { name: item.model })));
        if (item.cwd) {
          const short = String(item.cwd).replace(/\\/g, '/').split('/').pop();
          const chip = el('span', 'meta-chip workspace', t('workspace_chip', { name: short }));
          chip.title = item.cwd;
          metaRow.append(chip);
        }
      }
    }

    // Mini timeline of last tools for this session card
    let histEl = article.querySelector('.card-history');
    if (!histEl) {
      histEl = el('div', 'card-history');
      const toolsEl0 = article.querySelector('.tools');
      if (toolsEl0) article.insertBefore(histEl, toolsEl0);
      else article.append(histEl);
    }
    const hist = (item.toolHistory || []).slice(-5).reverse();
    const histSig = stableJson(hist.map((h) => [h.tool, h.at, h.ms]));
    if (histEl.dataset.sig !== histSig) {
      histEl.dataset.sig = histSig;
      if (!hist.length) {
        histEl.replaceChildren();
      } else {
        const label = el('div', 'card-history-label', t('just_called'));
        histEl.replaceChildren(label, ...hist.map((h) => {
          const chip = el('span', 'hchip');
          const t = el('span', 't', h.at ? clockTime(h.at) : '·');
          chip.append(t, document.createTextNode(` ${h.tool}`));
          chip.title = [h.tool, h.at ? ago(h.at) : '', h.ms != null ? fmtMs(h.ms) : '']
            .filter(Boolean).join(' · ');
          return chip;
        }));
      }
    }

    const toolsEl = article.querySelector('.tools');
    const nowTools = item.toolsNow?.length ? item.toolsNow : [];
    const showTools = nowTools.length ? nowTools : (item.tools || []).slice(0, 6);
    const toolsSig = stableJson({ now: nowTools, show: showTools });
    if (toolsEl.dataset.sig !== toolsSig) {
      toolsEl.dataset.sig = toolsSig;
      if (!showTools.length) {
        toolsEl.replaceChildren(el('span', 'tool-empty', t('no_tools')));
      } else {
        toolsEl.replaceChildren(...showTools.map((tool) => {
          const meta = toolMeta(tool);
          const chip = el('span', `tool-chip ${meta.className}${nowTools.length ? ' hot' : ''}`);
          chip.append(toolIconEl(meta, 12), el('span', 'tool-chip-label', tool));
          chip.title = nowTools.length ? `${t('calling')} · ${meta.type}` : `${t('recent')} · ${meta.type}`;
          return chip;
        }));
      }
    }

    const badge = article.querySelector('.badge');
    setText(badge, liveLabel(item));
    setClass(badge, `badge ${item.alive ? 'live' : item.processAlive ? 'proc' : 'idle'}`);
    setText(article.querySelector('time'), t('updated', { ago: ago(item.updatedAt) }));
  });

  fpBoard = sig;
}

function renderHistory(timeline) {
  if (!historyEl) return;
  const rows = timeline || [];
  const sig = stableJson(rows.map((r) => [r.at, r.agent, r.tool, r.ms, r.ok]));
  if (sig === fpHistory && historyEl.children.length) {
    if (historyMeta) {
      setText(
        historyMeta,
        rows.length ? t('hist_count', { n: rows.length, ago: ago(rows[0]?.at) }) : t('hist_none'),
      );
    }
    return;
  }
  fpHistory = sig;
  if (historyMeta) {
    setText(
      historyMeta,
      rows.length ? t('hist_count', { n: rows.length, ago: ago(rows[0]?.at) }) : t('hist_none_log'),
    );
  }
  if (!rows.length) {
    const empty = el('div', 'empty');
    empty.textContent = t('empty_history');
    historyEl.replaceChildren(empty);
    return;
  }
  const head = el('div', 'history-head');
  for (const label of [t('hist_col_time'), t('hist_col_who'), t('hist_col_tool'), t('hist_col_session'), t('hist_col_dur'), t('hist_col_ok')]) {
    head.append(el('span', '', label));
  }
  const body = rows.map((r) => {
    const row = el('div', 'history-row');
    if (r.ok === true) row.classList.add('row-ok');
    if (r.ok === false) row.classList.add('row-fail');
    const time = el('span', 'htime', clockTime(r.at));
    time.title = r.at ? `${r.at} · ${ago(r.at)}` : t('hist_time_unknown');
    const agent = el('span', 'hagent', r.agent || '—');
    agent.title = r.sessionId || '';
    const meta = toolMeta(r.tool);
    const tool = el('span', `htool ${meta.className}`);
    tool.append(toolIconEl(meta, 13), el('span', 'hname', r.tool));
    tool.title = `${meta.type}: ${r.tool}`;
    const title = el('span', 'htitle', r.title || r.sessionId || '—');
    title.title = r.title || r.sessionId || '';
    const ms = el('span', 'hms', fmtMs(r.ms));
    let ok;
    if (r.ok === true) ok = el('span', 'hok ok', t('hist_ok'));
    else if (r.ok === false) ok = el('span', 'hok fail', t('hist_fail'));
    else ok = el('span', 'hok na', r.event === 'call' ? t('hist_call') : '·');
    row.append(time, agent, tool, title, ms, ok);
    return row;
  });
  historyEl.replaceChildren(head, ...body);
}

/** Map context group kind → network detail kind for sidebar panel. */
function contextGroupKind(groupKind) {
  const k = String(groupKind || '');
  if (k === 'mcp') return 'mcp';
  if (k === 'skill' || k === 'skill-hermes') return 'skill';
  if (k === 'rule') return 'rule';
  if (k === 'plugin') return 'plugin';
  if (k === 'workflow') return 'tool';
  if (k === 'subagent') return 'agent';
  if (k === 'project') return 'workspace';
  return 'tool';
}

/** Build detail node from a context chip (+ group meta). */
function contextItemToNode(it, group) {
  const kind = contextGroupKind(group?.kind);
  const label = it.label || it.id || '—';
  const path = it.path || null;
  const detail = [it.transport, it.detail, it.command, path, it.projectName]
    .filter(Boolean)
    .join(' · ') || null;
  const en = it.enabled;
  return {
    id: `ctx:${group?.kind || 'item'}:${it.id || label}`,
    kind,
    label,
    detail,
    filePath: path,
    transport: it.transport || null,
    enabled: en,
    active: it.active === true || en === true,
    ownerLabel: group?.title || group?.kind || null,
    ownerAgent: group?.kind === 'skill-hermes' ? 'hermes' : (group?.kind === 'skill' ? 'grok' : null),
    status: en === true ? (t('ctx_on') || 'Bật') : en === false ? (t('ctx_off') || 'Tắt') : null,
    title: group?.hint || null,
    scope: it.scope || null,
    source: it.source || null,
    items: path || it.hasSkillMd != null
      ? [{
        id: it.id || label,
        label,
        path,
        scope: it.scope || null,
        hasSkillMd: it.hasSkillMd,
        source: it.source || null,
      }]
      : null,
    count: path ? 1 : null,
  };
}

/** Find matching map node for highlight when opening context detail. */
function findNetworkNodeForContextItem(it, group) {
  const nodes = lastNetwork?.nodes || [];
  if (!nodes.length || !it) return null;
  const id = String(it.id || '');
  const label = String(it.label || it.id || '');
  const kind = contextGroupKind(group?.kind);
  // Prefer exact ids used by domain network builder
  const prefer = [
    kind === 'mcp' ? `mcp:${id}` : null,
    kind === 'rule' ? `rule:${label}` : null,
    kind === 'rule' ? `rule:${id}` : null,
    kind === 'plugin' ? `plugin:${label}` : null,
    kind === 'skill' ? `skill:${id}` : null,
  ].filter(Boolean);
  for (const pid of prefer) {
    const hit = nodes.find((n) => n.id === pid);
    if (hit) return hit;
  }
  return nodes.find((n) => (
    n.kind === kind
    && (n.label === label || n.id.endsWith(`:${id}`) || n.id.includes(id))
  )) || null;
}

/** Click context chip → sidebar DETAILS (and map focus if linked). */
function openContextItemDetail(it, group) {
  if (!it || it.muted) return;
  const mapNode = findNetworkNodeForContextItem(it, group);
  if (mapNode) {
    setNetFocus(mapNode.id);
    // Ensure sidebar shows even if already focused same node
    if (netFocusId === mapNode.id) {
      renderNetDetail(
        enrichNodeFromContext(enrichNodeFromAgents(mapNode)),
        lastNetwork,
      );
    }
    return;
  }
  // No map node — still open full detail in sidebar
  netFocusId = null;
  renderNetDetail(contextItemToNode(it, group), lastNetwork);
}

function renderContext(ctx) {
  if (!contextEl) return;
  const groups = ctx?.groups || [];
  const sig = stableJson(groups.map((g) => [g.kind, g.count, g.enabled, (g.items || []).map((i) => [i.id, i.enabled, i.label, i.path])]));
  if (sig === fpContext && contextEl.children.length) {
    if (contextMeta && ctx?.summary) {
      const s = ctx.summary;
      setText(contextMeta, t('ctx_summary', { model: s.modelDefault || '—', mcpOn: s.mcpOn, mcpTotal: s.mcpTotal, skills: s.skills, rules: s.rules, workflows: s.workflows }));
    }
    return;
  }
  fpContext = sig;
  if (contextMeta) {
    if (!ctx?.summary) setText(contextMeta, t('ctx_loading'));
    else {
      const s = ctx.summary;
      setText(
        contextMeta,
        t('ctx_summary', { model: s.modelDefault || '—', mcpOn: s.mcpOn, mcpTotal: s.mcpTotal, skills: s.skills, rules: s.rules, workflows: s.workflows }),
      );
    }
  }
  if (!groups.length) {
    const empty = el('div', 'empty');
    empty.textContent = t('empty_context');
    contextEl.replaceChildren(empty);
    return;
  }
  const wrap = el('div', 'context-groups');
  for (const g of groups) {
    const card = el('div', `ctx-group kind-${g.kind || 'other'}`);
    const head = el('div', 'ctx-head');
    const title = el('div', 'ctx-title');
    title.append(el('strong', '', g.title || g.kind));
    const count = el('span', 'ctx-count', String(g.count ?? 0));
    if (g.kind === 'mcp' && g.enabled != null) {
      count.textContent = t('ctx_mcp_on', { on: g.enabled, total: g.count });
    }
    title.append(count);
    head.append(title);
    if (g.hint) head.append(el('p', 'ctx-hint', g.hint));
    const body = el('div', 'ctx-items');
    const items = g.items || [];
    if (!items.length) {
      body.append(el('span', 'ctx-chip muted', t('ctx_empty_chip')));
    } else {
      for (const it of items) {
        const chip = el('button', 'ctx-chip is-clickable', '');
        chip.type = 'button';
        if (it.enabled === true || it.active === true) chip.classList.add('on');
        if (it.enabled === false) chip.classList.add('off');
        if (it.scope) chip.classList.add(`scope-${it.scope}`);
        const name = it.label || it.id || '—';
        chip.textContent = name;
        const bits = [
          it.enabled === true ? t('ctx_on') : it.enabled === false ? t('ctx_off') : null,
          it.transport,
          it.scope,
          it.projectName,
          it.detail,
          it.path,
          t('ctx_click_detail') || 'Click để xem chi tiết',
        ].filter(Boolean);
        chip.title = bits.join(' · ');
        chip.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          openContextItemDetail(it, g);
        });
        body.append(chip);
      }
    }
    card.append(head, body);
    wrap.append(card);
  }
  contextEl.replaceChildren(wrap);
}

function render({ force = false } = {}) {
  if (force) {
    fpStats = fpNet = fpFlow = fpBoard = fpHistory = fpContext = '';
  }
  renderStats(lastSummary);
  renderNetwork(lastNetwork);
  const items = visibleItems();
  renderFlow(items);
  renderHistory(lastTimeline);
  renderCards(items);
  renderContext(lastContext);
  updateTabCounts();
  if (filterBar && fpFilter !== filterMode) {
    fpFilter = filterMode;
    filterBar.querySelectorAll('button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.filter === filterMode);
    });
  }
  const sbFilter = document.getElementById('sbFilter');
  if (sbFilter) {
    const key = filterMode === 'working' ? 'filter_working' : filterMode === 'all' ? 'filter_all' : 'filter_alive';
    setText(sbFilter, t(key));
  }
}

// Theme + color palette (VS Code Dark+ / Blue / Violet)
const savedTheme = localStorage.getItem('workerlab-theme') || 'dark';
document.documentElement.dataset.theme = savedTheme;
const savedPalette = (() => {
  const p = localStorage.getItem('workerlab-palette') || 'xlab';
  return PALETTE_OPTIONS.has(p) ? p : 'xlab';
})();
document.documentElement.dataset.palette = savedPalette;
const syncThemeButton = () => {
  if (!themeButton) return;
  const dark = document.documentElement.dataset.theme === 'dark';
  const label = t(dark ? 'theme_light' : 'theme_dark');
  themeButton.replaceChildren(
    makeIconSvg(dark ? 'sun' : 'moon', { size: 14, className: 'ui-icon theme-svg' }),
    document.createTextNode(` ${label}`),
  );
};
syncThemeButton();
themeButton?.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('workerlab-theme', next);
  syncThemeButton();
});
if (paletteSelect) {
  paletteSelect.value = savedPalette;
  paletteSelect.addEventListener('change', () => {
    const next = paletteSelect.value;
    if (!PALETTE_OPTIONS.has(next)) return;
    document.documentElement.dataset.palette = next;
    localStorage.setItem('workerlab-palette', next);
  });
}

function setSettingsOpen(open) {
  if (!settingsPanel || !settingsBtn) return;
  settingsPanel.hidden = !open;
  settingsBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
}
settingsBtn?.addEventListener('click', (ev) => {
  ev.stopPropagation();
  setSettingsOpen(!!settingsPanel?.hidden);
});
document.addEventListener('click', (ev) => {
  if (!settingsWrap || settingsPanel?.hidden) return;
  if (settingsWrap.contains(/** @type {Node} */ (ev.target))) return;
  setSettingsOpen(false);
});
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && settingsPanel && !settingsPanel.hidden) {
    setSettingsOpen(false);
    settingsBtn?.focus();
  }
});

// Settings: poll interval + default filter
if (pollIntervalSelect) {
  pollIntervalSelect.value = String(pollMs);
  pollIntervalSelect.addEventListener('change', () => {
    const n = Number(pollIntervalSelect.value);
    if (!POLL_OPTIONS.has(n)) return;
    pollMs = n;
    localStorage.setItem('workerlab-poll-ms', String(pollMs));
    startPoll();
  });
}
if (defaultFilterSelect) {
  defaultFilterSelect.value = filterMode;
  defaultFilterSelect.addEventListener('change', () => {
    const v = defaultFilterSelect.value;
    if (!FILTER_OPTIONS.has(v)) return;
    filterMode = /** @type {'working'|'alive'|'all'} */ (v);
    localStorage.setItem('workerlab-filter', filterMode);
    render({ force: true });
  });
}

// Legacy tab names → module ids
const TAB_ALIASES = {
  live: 'flow',
  map: 'net',
  more: 'history',
  info: 'history',
};

const MOD_IDS = ['flow', 'board', 'net', 'history', 'context'];
const MOD_COLS = 12;
const MOD_MIN_W = 3;
const MOD_MIN_H = 4;
/** Default free-grid layout (x,y,w,h in grid units). */
const DEFAULT_MOD_LAYOUT = {
  flow: { x: 0, y: 0, w: 7, h: 10 },
  board: { x: 7, y: 0, w: 5, h: 10 },
  net: { x: 0, y: 10, w: 12, h: 12 },
  history: { x: 0, y: 22, w: 6, h: 9 },
  context: { x: 6, y: 22, w: 6, h: 9 },
};

/** @type {'screen'|'layout'} */
let modViewMode = (localStorage.getItem('workerlab-mod-view') === 'layout') ? 'layout' : 'screen';
/** @type {Record<string,{x:number,y:number,w:number,h:number}>} */
let modLayout = loadModLayout();

function normalizeTab(name) {
  if (!name) return 'flow';
  const mapped = TAB_ALIASES[name] || name;
  if (mapped === 'more') return 'history';
  return MOD_IDS.includes(mapped) ? mapped : 'flow';
}

function loadModLayout() {
  try {
    const raw = JSON.parse(localStorage.getItem('workerlab-mod-layout') || 'null');
    if (!raw || typeof raw !== 'object') return structuredClone(DEFAULT_MOD_LAYOUT);
    const out = structuredClone(DEFAULT_MOD_LAYOUT);
    for (const id of MOD_IDS) {
      const b = raw[id];
      if (!b || typeof b !== 'object') continue;
      out[id] = {
        x: clampInt(b.x, 0, MOD_COLS - MOD_MIN_W, out[id].x),
        y: clampInt(b.y, 0, 200, out[id].y),
        w: clampInt(b.w, MOD_MIN_W, MOD_COLS, out[id].w),
        h: clampInt(b.h, MOD_MIN_H, 40, out[id].h),
      };
      if (out[id].x + out[id].w > MOD_COLS) out[id].x = Math.max(0, MOD_COLS - out[id].w);
    }
    return out;
  } catch {
    return structuredClone(DEFAULT_MOD_LAYOUT);
  }
}

function clampInt(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function saveModLayout() {
  try {
    localStorage.setItem('workerlab-mod-layout', JSON.stringify(modLayout));
  } catch { /* ignore */ }
}

function modMetrics(board) {
  const styles = getComputedStyle(board);
  const gap = parseFloat(styles.getPropertyValue('--mod-gap')) || 10;
  const rowH = parseFloat(styles.getPropertyValue('--mod-row-h')) || 40;
  const cols = MOD_COLS;
  const width = Math.max(320, board.clientWidth || 0);
  const colW = (width - gap * (cols - 1)) / cols;
  return { gap, rowH, cols, colW, width };
}

function boxToPixels(box, m) {
  const left = box.x * (m.colW + m.gap);
  const top = box.y * (m.rowH + m.gap);
  const width = box.w * m.colW + (box.w - 1) * m.gap;
  const height = box.h * m.rowH + (box.h - 1) * m.gap;
  return { left, top, width, height };
}

function applyModView() {
  const board = document.getElementById('moduleBoard');
  if (!board) return;
  board.classList.toggle('mode-screen', modViewMode === 'screen');
  board.classList.toggle('mode-layout', modViewMode === 'layout');
  const toggle = document.getElementById('layoutToggle');
  if (toggle) {
    toggle.classList.toggle('active', modViewMode === 'layout');
    toggle.setAttribute('aria-pressed', modViewMode === 'layout' ? 'true' : 'false');
  }

  if (modViewMode === 'screen') {
    board.style.minHeight = '';
    for (const id of MOD_IDS) {
      const el = board.querySelector(`.mod[data-mod="${id}"]`);
      if (!el) continue;
      el.classList.toggle('is-screen', id === activeTab);
      el.classList.toggle('mod-focus', id === activeTab);
      el.style.left = el.style.top = el.style.width = el.style.height = '';
    }
  } else {
    const m = modMetrics(board);
    let maxBottom = 0;
    for (const id of MOD_IDS) {
      const el = board.querySelector(`.mod[data-mod="${id}"]`);
      const box = modLayout[id] || DEFAULT_MOD_LAYOUT[id];
      if (!el || !box) continue;
      el.classList.remove('is-screen');
      el.classList.toggle('mod-focus', id === activeTab);
      const px = boxToPixels(box, m);
      el.style.left = `${px.left}px`;
      el.style.top = `${px.top}px`;
      el.style.width = `${px.width}px`;
      el.style.height = `${px.height}px`;
      maxBottom = Math.max(maxBottom, px.top + px.height);
    }
    board.style.minHeight = `${Math.max(board.clientHeight || 0, maxBottom + 16)}px`;
  }

  // map needs reflow when becoming visible / resized
  if (lastNetwork && (activeTab === 'net' || modViewMode === 'layout')) {
    fpNet = '';
    requestAnimationFrame(() => renderNetwork(lastNetwork));
  }
}

function setModViewMode(mode) {
  modViewMode = mode === 'layout' ? 'layout' : 'screen';
  localStorage.setItem('workerlab-mod-view', modViewMode);
  applyModView();
}

function initModuleLayout() {
  const board = document.getElementById('moduleBoard');
  if (!board) return;

  document.getElementById('layoutToggle')?.addEventListener('click', () => {
    setModViewMode(modViewMode === 'layout' ? 'screen' : 'layout');
  });

  board.addEventListener('click', (ev) => {
    const maxBtn = ev.target.closest?.('.mod-max');
    if (!maxBtn) return;
    const mod = maxBtn.closest('.mod[data-mod]');
    if (!mod?.dataset?.mod) return;
    setTab(mod.dataset.mod);
    setModViewMode('screen');
  });

  /** @type {null|{kind:'move'|'resize', id:string, startX:number, startY:number, orig:any}} */
  let gesture = null;

  const onMove = (ev) => {
    if (!gesture || modViewMode !== 'layout') return;
    const cx = ev.clientX;
    const cy = ev.clientY;
    if (cx == null || cy == null) return;
    const m = modMetrics(board);
    const box = { ...gesture.orig };
    const dx = cx - gesture.startX;
    const dy = cy - gesture.startY;
    const stepX = Math.max(8, m.colW + m.gap);
    const stepY = Math.max(8, m.rowH + m.gap);
    if (gesture.kind === 'move') {
      box.x = clampInt(gesture.orig.x + dx / stepX, 0, MOD_COLS - box.w, gesture.orig.x);
      box.y = clampInt(gesture.orig.y + dy / stepY, 0, 200, gesture.orig.y);
    } else {
      box.w = clampInt(gesture.orig.w + dx / stepX, MOD_MIN_W, MOD_COLS - box.x, gesture.orig.w);
      box.h = clampInt(gesture.orig.h + dy / stepY, MOD_MIN_H, 40, gesture.orig.h);
    }
    modLayout[gesture.id] = box;
    const el = board.querySelector(`.mod[data-mod="${gesture.id}"]`);
    if (el) {
      const px = boxToPixels(box, m);
      el.style.left = `${px.left}px`;
      el.style.top = `${px.top}px`;
      el.style.width = `${px.width}px`;
      el.style.height = `${px.height}px`;
    }
  };

  const endGesture = () => {
    if (!gesture) return;
    const el = board.querySelector(`.mod[data-mod="${gesture.id}"]`);
    el?.classList.remove('dragging', 'resizing');
    gesture = null;
    saveModLayout();
    applyModView();
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', endGesture);
    window.removeEventListener('pointercancel', endGesture);
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', endGesture);
  };

  const startGesture = (kind, id, ev) => {
    if (modViewMode !== 'layout') return;
    if (ev.button != null && ev.button !== 0) return;
    const box = modLayout[id] || DEFAULT_MOD_LAYOUT[id];
    gesture = {
      kind,
      id,
      startX: ev.clientX,
      startY: ev.clientY,
      orig: { ...box },
    };
    const el = board.querySelector(`.mod[data-mod="${id}"]`);
    el?.classList.add(kind === 'move' ? 'dragging' : 'resizing');
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', endGesture);
    window.addEventListener('pointercancel', endGesture);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', endGesture);
    if (ev.cancelable) ev.preventDefault();
  };

  // Capture-phase delegation — reliable for Playwright + real mouse
  const onBoardDown = (ev) => {
    if (modViewMode !== 'layout') return;
    if (ev.button != null && ev.button !== 0) return;
    const t = /** @type {Element} */ (ev.target);
    const resizeEl = t.closest?.('.mod-resize');
    if (resizeEl) {
      const mod = resizeEl.closest('.mod[data-mod]');
      if (mod?.dataset?.mod) {
        startGesture('resize', mod.dataset.mod, ev);
        ev.stopPropagation();
      }
      return;
    }
    const head = t.closest?.('.mod-head');
    if (!head) return;
    if (t.closest('button, a, input, select, .net-legend, .mod-resize')) return;
    const mod = head.closest('.mod[data-mod]');
    if (mod?.dataset?.mod) startGesture('move', mod.dataset.mod, ev);
  };
  board.addEventListener('pointerdown', onBoardDown, true);
  board.addEventListener('mousedown', onBoardDown, true);

  // Reflow tiles when board width changes
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => {
      if (modViewMode === 'layout') applyModView();
    });
    ro.observe(board);
  }

  applyModView();
}

function setTab(name) {
  if (!name) return;
  name = normalizeTab(name);
  activeTab = name;
  localStorage.setItem('workerlab-tab', name);
  mainTabs?.querySelectorAll('button[data-tab]').forEach((btn) => {
    const on = btn.dataset.tab === name;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  // Tab always opens that module as full screen
  if (modViewMode !== 'screen') {
    modViewMode = 'screen';
    localStorage.setItem('workerlab-mod-view', 'screen');
  }
  applyModView();
}
renderNetLegend();
initNetZoomControls();
initNetDetailHost();
applyNetZoom();
// netFilters removed — map uses same Live filter
// Click node → focus; click empty SVG → clear
// SVG path/text targets: use composedPath + parent walk (closest can miss)
function netNodeFromEvent(ev) {
  const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
  for (const n of path) {
    if (n && n.dataset && n.classList && n.classList.contains('net-node')) return n;
  }
  let el = ev.target;
  while (el && el !== netSvg) {
    if (el.dataset && el.classList && el.classList.contains('net-node')) return el;
    el = el.parentNode || el.parentElement;
  }
  return null;
}
netSvg?.addEventListener('click', (ev) => {
  const g = netNodeFromEvent(ev);
  if (g?.dataset?.id) {
    // re-click same node → back to auto solo (working agent)
    setNetFocus(g.dataset.id === netFocusId ? null : g.dataset.id);
    return;
  }
  // background → hide detail, auto solo edges
  if (netFocusId) clearNetDetail();
});
netSvg?.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Enter' && ev.key !== ' ') return;
  const g = netNodeFromEvent(ev) || (ev.target?.classList?.contains('net-node') ? ev.target : null);
  if (!g?.dataset?.id) return;
  ev.preventDefault();
  setNetFocus(g.dataset.id === netFocusId ? null : g.dataset.id);
});

initModuleLayout();

const SIDEBAR_W_MIN = 160;
const SIDEBAR_W_MAX = 560;
const SIDEBAR_W_COLLAPSED = 36;
/** Default ratio after activity bar: editor : sidebar = 8 : 2 */
const SIDEBAR_RATIO = 2 / 10;

function workbenchEl() {
  return document.querySelector('.workbench');
}

function clampSidebarW(px) {
  const n = Number(px);
  if (!Number.isFinite(n)) return defaultSidebarWidthPx();
  return Math.min(SIDEBAR_W_MAX, Math.max(SIDEBAR_W_MIN, Math.round(n)));
}

/** Default width = 20% of content row (8:2 editor:sidebar). */
function defaultSidebarWidthPx() {
  const board = workbenchEl();
  const total = board?.clientWidth || window.innerWidth || 1200;
  const avail = Math.max(400, total - 48);
  return clampSidebarW(Math.round(avail * SIDEBAR_RATIO));
}

/** Saved custom px width, or null to use CSS 8:2 (2fr/8fr). */
function readCustomSidebarWidth() {
  try {
    const raw = localStorage.getItem('workerlab-sidebar-w');
    if (raw && /^\d+$/.test(raw)) return clampSidebarW(Number(raw));
  } catch { /* ignore */ }
  return null;
}

function currentSidebarWidthPx() {
  const board = workbenchEl();
  if (!board) return defaultSidebarWidthPx();
  const side = document.getElementById('sidebar');
  if (side?.getBoundingClientRect) {
    const w = side.getBoundingClientRect().width;
    if (w > 40) return Math.round(w);
  }
  const custom = readCustomSidebarWidth();
  return custom ?? defaultSidebarWidthPx();
}

function applyDefaultSidebarRatio() {
  const board = workbenchEl();
  if (!board) return;
  board.classList.remove('sidebar-custom-w');
  board.style.removeProperty('--sidebar-w');
}

function setSidebarWidth(px, { persist = true } = {}) {
  const board = workbenchEl();
  if (!board) return;
  const w = clampSidebarW(px);
  board.classList.add('sidebar-custom-w');
  board.style.setProperty('--sidebar-w', `${w}px`);
  if (persist) {
    try { localStorage.setItem('workerlab-sidebar-w', String(w)); } catch { /* ignore */ }
  }
}

/** Left sidebar collapse/expand (persisted). */
function applySidebarCollapsed(collapsed) {
  const board = workbenchEl();
  const btn = document.getElementById('sidebarToggle');
  const icon = btn?.querySelector('.sidebar-toggle-icon');
  const label = btn?.querySelector('.sidebar-toggle-label');
  board?.classList.toggle('sidebar-collapsed', Boolean(collapsed));
  if (board && !collapsed) {
    const custom = readCustomSidebarWidth();
    if (custom != null) setSidebarWidth(custom, { persist: false });
    else applyDefaultSidebarRatio();
  }
  if (btn) {
    btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    const tipKey = collapsed ? 'sidebar_expand_tip' : 'sidebar_collapse_tip';
    const labKey = collapsed ? 'sidebar_expand' : 'sidebar_collapse';
    const tip = t(tipKey);
    btn.title = tip;
    btn.setAttribute('data-tip', tip);
    btn.setAttribute('aria-label', t(labKey));
    // Toggle panel-left icon direction via class (SVG, not text ◀▶)
    if (icon) {
      icon.classList.toggle('is-collapsed', Boolean(collapsed));
      icon.setAttribute('data-state', collapsed ? 'expand' : 'collapse');
    }
    if (label) label.textContent = t(labKey);
  }
  try {
    localStorage.setItem('workerlab-sidebar-collapsed', collapsed ? '1' : '0');
  } catch { /* ignore */ }
}

function initSidebarResize() {
  const sash = document.getElementById('sidebarSash');
  const board = workbenchEl();
  if (!sash || !board) return;

  let dragging = false;

  const onMove = (ev) => {
    if (!dragging) return;
    const x = ev.clientX;
    if (x == null) return;
    // activity bar 48px + sidebar width from left of workbench
    const rect = board.getBoundingClientRect();
    const next = clampSidebarW(x - rect.left - 48);
    setSidebarWidth(next, { persist: false });
  };

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    board.classList.remove('is-resizing-sidebar');
    document.body.classList.remove('is-resizing-sidebar');
    const w = currentSidebarWidthPx();
    if (w >= SIDEBAR_W_MIN) setSidebarWidth(w, { persist: true });
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', endDrag);
    window.removeEventListener('pointercancel', endDrag);
  };

  const startDrag = (ev) => {
    if (board.classList.contains('sidebar-collapsed')) return;
    if (ev.button != null && ev.button !== 0) return;
    dragging = true;
    // lock current pixel width before drag (leave 8:2 flex)
    setSidebarWidth(currentSidebarWidthPx(), { persist: false });
    board.classList.add('is-resizing-sidebar');
    document.body.classList.add('is-resizing-sidebar');
    try { sash.setPointerCapture?.(ev.pointerId); } catch { /* ignore */ }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    if (ev.cancelable) ev.preventDefault();
  };

  sash.addEventListener('pointerdown', startDrag);
  // Double-click sash → reset 8:2 default
  sash.addEventListener('dblclick', (ev) => {
    ev.preventDefault();
    if (board.classList.contains('sidebar-collapsed')) return;
    try { localStorage.removeItem('workerlab-sidebar-w'); } catch { /* ignore */ }
    applyDefaultSidebarRatio();
  });
}

function initSidebarToggle() {
  const btn = document.getElementById('sidebarToggle');
  if (!btn) return;
  // restore custom width if any; else keep CSS 8:2 (2fr / 8fr)
  const custom = readCustomSidebarWidth();
  if (custom != null) setSidebarWidth(custom, { persist: false });
  else applyDefaultSidebarRatio();
  let collapsed = false;
  try {
    collapsed = localStorage.getItem('workerlab-sidebar-collapsed') === '1';
  } catch { /* ignore */ }
  applySidebarCollapsed(collapsed);
  btn.addEventListener('click', (ev) => {
    ev.preventDefault();
    const board = workbenchEl();
    const next = !board?.classList.contains('sidebar-collapsed');
    applySidebarCollapsed(next);
  });
  initSidebarResize();
}
initSidebarToggle();

setTab(normalizeTab(activeTab));
mainTabs?.addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-tab]');
  if (!btn) return;
  setTab(btn.dataset.tab);
});
// Keyboard: 1-5 jump modules; Esc closes map detail; Ctrl+B toggles sidebar
document.addEventListener('keydown', (ev) => {
  if (ev.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ev.target.tagName)) return;
  if (ev.key === 'Escape' && netFocusId) {
    ev.preventDefault();
    clearNetDetail();
    return;
  }
  // VS Code-like: Ctrl/Cmd+B toggle sidebar
  if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'b' || ev.key === 'B')) {
    ev.preventDefault();
    const board = document.querySelector('.workbench');
    applySidebarCollapsed(!board?.classList.contains('sidebar-collapsed'));
    return;
  }
  const map = { 1: 'flow', 2: 'board', 3: 'net', 4: 'history', 5: 'context' };
  if (map[ev.key]) {
    ev.preventDefault();
    setTab(map[ev.key]);
  }
});

filterBar?.addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-filter]');
  if (!btn) return;
  const next = btn.dataset.filter;
  if (!FILTER_OPTIONS.has(next)) return;
  filterMode = /** @type {'working'|'alive'|'all'} */ (next);
  netFilterMode = filterMode;
  localStorage.setItem('workerlab-filter', filterMode);
  localStorage.setItem('workerlab-net-filter', filterMode);
  if (defaultFilterSelect) defaultFilterSelect.value = filterMode;
  fpNet = '';
  render({ force: true });
});

async function refresh() {
  if (refreshBusy) return;
  refreshBusy = true;
  try {
    const [summaryRes, agentsRes, contextRes] = await Promise.all([
      fetch('/api/summary'),
      fetch('/api/agents'),
      fetch('/api/context'),
    ]);
    if (!summaryRes.ok) throw new Error(`HTTP ${summaryRes.status}`);
    if (!agentsRes.ok) throw new Error(`HTTP ${agentsRes.status}`);
    const summaryBody = await summaryRes.json();
    lastAgents = await agentsRes.json();
    if (contextRes.ok) {
      try {
        lastContext = await contextRes.json();
      } catch {
        /* keep previous context */
      }
    }
    lastWorkflows = (summaryBody.workflows || []).map((w) => ({
      ...w,
      statusText: w.statusText || w.action,
      toolsNow: w.toolsNow || w.tools || [],
      processAlive: w.processAlive,
      connections: w.connections || [],
      model: w.model,
      cwd: w.cwd,
    }));
    lastSummary = summaryBody.summary || null;
    lastNetwork = summaryBody.network || null;
    lastTimeline = Array.isArray(summaryBody.timeline) ? summaryBody.timeline : [];
    // Enrich workflows with tool history from matching agents
    if (lastTimeline.length || lastAgents.some((a) => a.tool_history?.length)) {
      const bySession = new Map();
      for (const a of lastAgents) {
        const id = a.session_id || `${a.agent}-${(a.pids || []).join('-') || '0'}`;
        bySession.set(id, a.tool_history || []);
      }
      lastWorkflows = lastWorkflows.map((w) => ({
        ...w,
        toolHistory: w.toolHistory || bySession.get(w.id) || [],
      }));
    }
    if (!lastSummary) {
      const agentIds = new Set(lastAgents.map((a) => a.agent));
      const tools = new Set();
      for (const a of lastAgents) {
        for (const t of a.current_tools || []) tools.add(t);
        for (const t of a.recent_tools || []) tools.add(t);
      }
      lastSummary = {
        agentsDetected: agentIds.size,
        sessionsOpen: lastAgents.filter((a) => a.alive).length,
        working: lastWorkflows.length,
        toolsRecent: tools.size,
      };
    }
    render();
    setText(health, `${t('health_live')} · ${new Date().toLocaleTimeString(localeTag())}`);
    liveDot?.classList.remove('off');
  } catch (error) {
    // Network blips during poll are expected on local dev — keep UI alive
    console.warn('[WorkerLab] refresh failed', error?.message || error);
    setText(health, t('health_offline'));
    if (health) health.title = error.message || String(error);
    liveDot?.classList.add('off');
  } finally {
    refreshBusy = false;
  }
}

setInterval(() => {
  if (clockEl) setText(clockEl, new Date().toLocaleString(localeTag()));
  // only refresh relative times on cards without full rebuild
  for (const art of board?.querySelectorAll('article') || []) {
    // leave times to next data poll to avoid thrash
  }
}, 1000);

function startPoll() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(refresh, pollMs);
}

// Language (vi / en)
function refreshStaticI18n() {
  applyDomI18n(document);
  // Activity bar: hover tip = button name (not "phím 1…5")
  const tabNameKey = {
    flow: 'tab_flow',
    board: 'tab_board',
    net: 'tab_net',
    history: 'tab_history',
    context: 'tab_context',
  };
  mainTabs?.querySelectorAll('button[data-tab]').forEach((btn) => {
    const key = tabNameKey[btn.dataset.tab] || 'tab_flow';
    const name = t(key);
    btn.title = name;
    btn.setAttribute('data-tip', name);
    btn.setAttribute('aria-label', name);
  });
  // filter option labels already data-i18n
  if (defaultFilterSelect) {
    [...defaultFilterSelect.options].forEach((opt) => {
      const key = { alive: 'filter_alive', working: 'filter_working', all: 'filter_all' }[opt.value];
      if (key) opt.textContent = t(key);
    });
  }
  if (pollIntervalSelect) {
    const pollKeys = { 1000: 'poll_1s', 2000: 'poll_2s', 5000: 'poll_5s', 10000: 'poll_10s' };
    [...pollIntervalSelect.options].forEach((opt) => {
      const key = pollKeys[Number(opt.value)];
      if (key) opt.textContent = t(key);
    });
  }
  if (langSelect) langSelect.value = lang;
  syncThemeButton();
  renderNetLegend();
}

function changeLanguage(next) {
  if (!setLang(next)) return;
  refreshStaticI18n();
  render({ force: true });
}

if (langSelect) {
  langSelect.value = lang;
  langSelect.addEventListener('change', () => changeLanguage(langSelect.value));
}
document.documentElement.lang = lang === 'vi' ? 'vi' : 'en';

try {
  refreshStaticI18n();
} catch (err) {
  console.error('[WorkerLab] i18n boot failed', err);
}

try {
  startPoll();
  refresh();
} catch (err) {
  console.error('[WorkerLab] poll boot failed', err);
  setText(health, t('health_offline'));
  if (health) health.title = err.message || String(err);
  liveDot?.classList.add('off');
}

