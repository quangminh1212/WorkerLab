const board = document.querySelector('#board');
const flow = document.querySelector('#flow');
const stats = document.querySelector('#stats');
const health = document.querySelector('#health');
const template = document.querySelector('#card');
const filterBar = document.querySelector('#filters');
const liveDot = document.querySelector('#liveDot');
const clockEl = document.querySelector('#clock');
const themeButton = document.querySelector('#themeToggle');
const settingsBtn = document.querySelector('#settingsBtn');
const settingsPanel = document.querySelector('#settingsPanel');
const settingsWrap = document.querySelector('#settingsWrap');
const pollIntervalSelect = document.querySelector('#pollInterval');
const defaultFilterSelect = document.querySelector('#defaultFilter');
const netSvg = document.querySelector('#net');
const historyEl = document.querySelector('#history');
const historyMeta = document.querySelector('#historyMeta');
const contextEl = document.querySelector('#context');
const contextMeta = document.querySelector('#contextMeta');

const ACTIVE_PHASES = new Set(['tool_running', 'thinking', 'waiting_model', 'running', 'responding']);
const POLL_OPTIONS = new Set([1000, 2000, 5000, 10000]);
const FILTER_OPTIONS = new Set(['working', 'alive', 'all']);

/** @type {'working'|'alive'|'all'} */
let filterMode = FILTER_OPTIONS.has(localStorage.getItem('workerlab-filter'))
  ? /** @type {'working'|'alive'|'all'} */ (localStorage.getItem('workerlab-filter'))
  : 'alive';
/** Poll interval ms (persisted). */
let pollMs = (() => {
  const n = Number(localStorage.getItem('workerlab-poll-ms'));
  return POLL_OPTIONS.has(n) ? n : 2000;
})();
/** @type {ReturnType<typeof setInterval>|null} */
let pollTimer = null;
/** @type {object[]} */
let lastAgents = [];
/** @type {object[]} */
let lastWorkflows = [];
/** @type {object|null} */
let lastSummary = null;
/** @type {object|null} */
let lastNetwork = null;
/** @type {object[]} */
let lastTimeline = [];
/** @type {object|null} */
let lastContext = null;

/** Stable network layout positions so nodes don't jump every poll. */
const netPos = new Map();
/** Last fingerprints — skip full DOM rebuild when unchanged. */
let fpStats = '';
let fpNet = '';
let fpFlow = '';
let fpBoard = '';
let fpHistory = '';
let fpContext = '';
let fpFilter = '';
let refreshBusy = false;

const toolMeta = (name) => {
  const value = String(name || '').toLowerCase();
  if (value.includes('mcp') || value.includes('jarvislab') || value.includes('context7') || value.includes('deepwiki') || value.includes('use_tool')) {
    return { type: 'MCP', icon: '◆', className: 'mcp' };
  }
  if (value.includes('browser') || value.includes('computer') || value.includes('playwright')) {
    return { type: 'Browser', icon: '◎', className: 'browser' };
  }
  if (value.includes('terminal') || value.includes('shell') || value.includes('process') || value.includes('execute') || value.includes('bash') || value.includes('run_terminal')) {
    return { type: 'Terminal', icon: '>_', className: 'terminal' };
  }
  if (value.includes('file') || value.includes('patch') || value.includes('write') || value.includes('read') || value.includes('edit') || value.includes('grep') || value.includes('search_replace')) {
    return { type: 'File', icon: '▤', className: 'file' };
  }
  if (value.includes('web') || value.includes('search') || value.includes('http') || value.includes('fetch') || value.includes('curl') || value.includes('open_page')) {
    return { type: 'Web', icon: '◉', className: 'web' };
  }
  if (value.includes('vision') || value.includes('video') || value.includes('speech') || value.includes('image') || value.includes('imagine')) {
    return { type: 'Media AI', icon: '◈', className: 'ai' };
  }
  return { type: 'Tool', icon: '⬡', className: 'other' };
};

const phaseLabels = {
  tool_running: 'Đang gọi tool',
  thinking: 'Đang nghĩ',
  waiting_model: 'Chờ model',
  running: 'Đang chạy',
  responding: 'Đang trả lời',
  idle: 'Nghỉ',
  unknown: 'Chưa rõ',
};

/** Short badge text for at-a-glance scan */
const phaseShort = {
  tool_running: 'TOOL',
  thinking: 'NGHĨ',
  waiting_model: 'CHỜ',
  running: 'CHẠY',
  responding: 'TRẢ LỜI',
  idle: 'NGHỈ',
  unknown: '?',
};

const kindLabels = {
  agent: 'Agent',
  model: 'Model AI',
  workspace: 'Thư mục',
  tool: 'Tool',
  terminal: 'Terminal',
  file: 'File',
  web: 'Web',
  mcp: 'MCP',
  browser: 'Trình duyệt',
  process: 'Process',
};

const liveLabel = (item) => {
  if (item.alive) return 'Trực tiếp';
  if (item.processAlive) return 'Process';
  return 'Nghỉ';
};

const ago = (date) => {
  if (!date) return 'Không rõ';
  const ms = Date.now() - new Date(date).getTime();
  if (Number.isNaN(ms)) return 'Không rõ';
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} giây trước`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} phút trước`;
  return `${Math.floor(seconds / 3600)} giờ trước`;
};

const clockTime = (date) => {
  if (!date) return '—';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
};

const fmtMs = (ms) => {
  if (ms == null || Number.isNaN(Number(ms))) return '—';
  const n = Number(ms);
  if (n < 1000) return `${Math.round(n)} ms`;
  if (n < 60_000) return `${(n / 1000).toFixed(1)} s`;
  return `${(n / 60_000).toFixed(1)} m`;
};

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

const svgEl = (tag, attrs = {}) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v != null) node.setAttribute(k, String(v));
  }
  return node;
};

const setText = (node, text) => {
  const next = text == null ? '' : String(text);
  if (node && node.textContent !== next) node.textContent = next;
};

const setClass = (node, className) => {
  if (node && node.className !== className) node.className = className;
};

function workflowFromAgent(a) {
  const toolsNow = a.current_tools || [];
  const toolsRecent = a.recent_tools || [];
  return {
    id: a.session_id || `${a.agent}-${(a.pids || []).join('-') || '0'}`,
    agent: a.label || a.agent || 'unknown',
    agentId: a.agent,
    title: a.title || a.cwd || 'Phiên',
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

function stableJson(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function renderStats(summary) {
  const s = summary || {
    agentsDetected: 0,
    sessionsOpen: 0,
    processOnline: 0,
    working: 0,
    toolsRecent: 0,
  };
  const cards = [
    ['Agent', s.agentsDetected, 'agents', 'Số loại agent thấy trên máy'],
    ['Phiên live', s.sessionsOpen, 'alive', 'Phiên chat còn mở'],
    ['Đang làm', s.working, 'work', 'Đang nghĩ / gọi tool / trả lời'],
    ['Tool gần đây', s.toolsRecent, 'tools', 'Số tool khác nhau vừa dùng'],
  ];
  const sig = stableJson(cards.map(([l, v, t]) => [l, v, t]));
  if (sig === fpStats && stats.children.length === cards.length) {
    cards.forEach(([, value], i) => {
      const b = stats.children[i]?.querySelector('b');
      setText(b, String(value ?? 0));
    });
    return;
  }
  fpStats = sig;
  if (stats.children.length !== cards.length) {
    stats.replaceChildren(...cards.map(([label, value, type, tip]) => {
      const card = el('div', `stat ${type}`);
      card.title = tip || '';
      card.append(el('span', '', label), el('b', '', String(value ?? 0)));
      return card;
    }));
    return;
  }
  cards.forEach(([label, value, type, tip], i) => {
    const card = stats.children[i];
    setClass(card, `stat ${type}`);
    card.title = tip || '';
    setText(card.querySelector('span'), label);
    setText(card.querySelector('b'), String(value ?? 0));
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
  const map = { flow: shown, net: netN, history: histN, board: shown, context: ctxN };
  document.querySelectorAll('.tab-count[data-count]').forEach((node) => {
    const key = node.dataset.count;
    const n = map[key] ?? 0;
    setText(node, String(n));
    node.hidden = false;
  });
}

/** Deterministic angle from id (stable layout). */
function hashAngle(id) {
  let h = 0;
  const s = String(id);
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return (h % 360) * (Math.PI / 180);
}

/** Short label for spider nodes — avoid overflow / overlap. */
function netLabel(node) {
  const raw = String(node.label || node.id || '');
  const kind = node.kind || '';
  if (kind === 'agent') return raw.length > 16 ? `${raw.slice(0, 15)}…` : raw;
  if (kind === 'process') return raw.length > 14 ? raw.slice(0, 13) : raw;
  if (kind === 'model') return raw.length > 18 ? `${raw.slice(0, 17)}…` : raw;
  // tools: drop common prefixes noise
  let t = raw
    .replace(/^run_terminal_command$/, 'terminal')
    .replace(/^search_replace$/, 'search_replace')
    .replace(/^run_terminal$/, 'terminal');
  if (t.length > 14) t = `${t.slice(0, 13)}…`;
  return t;
}

/** Smooth cubic edge path between two points (horizontal flow left→right). */
function edgePath(x1, y1, x2, y2) {
  const dx = Math.abs(x2 - x1);
  const c = Math.max(36, Math.min(120, dx * 0.42));
  const midY = (y1 + y2) / 2;
  // slight vertical bias keeps parallel edges from stacking
  const bias = Math.sign(y2 - y1 || 1) * Math.min(18, Math.abs(y2 - y1) * 0.08);
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + c).toFixed(1)} ${(y1 + bias).toFixed(1)}, ${(x2 - c).toFixed(1)} ${(y2 - bias).toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

/**
 * Shared monochrome icon set (viewBox 0 0 24 24).
 * Same paths for map nodes AND legend — always in sync.
 */
const NET_ICON_PATHS = {
  // person
  agent: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-4 0-8 2-8 4v2h16v-2c0-2-4-4-8-4z',
  // diamond
  model: 'M12 2.5 21 12l-9 9.5L3 12 12 2.5z',
  // folder
  workspace: 'M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z',
  // gear (simplified)
  process: 'M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.07 7.07 0 0 0-1.73-1l-.2-2.54A.5.5 0 0 0 14 2h-4a.5.5 0 0 0-.5.42l-.2 2.54c-.63.25-1.21.59-1.73 1l-2.39-.96a.5.5 0 0 0-.6.22L2.66 8.84a.5.5 0 0 0 .12.64l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32c.13.23.4.33.64.22l2.39-.96c.52.41 1.1.75 1.73 1l.2 2.54c.03.28.25.5.5.5h4c.25 0 .47-.22.5-.5l.2-2.54c.63-.25 1.21-.59 1.73-1l2.39.96c.24.11.51.01.64-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58zM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7z',
  // hexagon = tool family
  tool: 'M12 2.2 20 7v10l-8 4.8L4 17V7l8-4.8z',
  terminal: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm2 3.5 3 2.5-3 2.5v-1.6l1.5-1-1.5-1V8.5zM11 14h6v1.5h-6V14z',
  file: 'M6 2h8l6 6v14H6V2zm8 1.5V9h5.5L14 3.5zM8 13h8v1.5H8V13zm0 3.5h8V18H8v-1.5z',
  web: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 1.5a8.5 8.5 0 0 1 0 17 8.5 8.5 0 0 1 0-17zM3.5 12h17M12 3.5c2.5 2.8 3.8 5.7 3.8 8.5S14.5 17.7 12 20.5C9.5 17.7 8.2 14.8 8.2 12S9.5 6.3 12 3.5z',
  mcp: 'M12 2.2 20 7v10l-8 4.8L4 17V7l8-4.8z',
  browser: 'M3 5h18v14H3V5zm1.5 1.5v2h15v-2h-15zm0 3.5V18h15V10h-15z',
  other: 'M12 2.2 20 7v10l-8 4.8L4 17V7l8-4.8z',
};

const NET_LEGEND_ITEMS = [
  { kind: 'agent', label: 'Agent' },
  { kind: 'model', label: 'Model' },
  { kind: 'workspace', label: 'Thư mục' },
  { kind: 'tool', label: 'Tool' },
  { kind: 'process', label: 'Process' },
];

/** Resolve icon key from node kind / tool name. */
function netIconKey(node) {
  const kind = node.kind || 'tool';
  if (NET_ICON_PATHS[kind]) return kind;
  const meta = toolMeta(node.label || kind);
  if (meta.className === 'terminal') return 'terminal';
  if (meta.className === 'file') return 'file';
  if (meta.className === 'web') return 'web';
  if (meta.className === 'mcp') return 'mcp';
  if (meta.className === 'browser') return 'browser';
  return 'tool';
}

/** Build SVG icon group (shared for nodes + legend). */
function makeIconSvg(kind, { size = 16, className = 'lg-svg' } = {}) {
  const key = NET_ICON_PATHS[kind] ? kind : 'tool';
  const svg = svgEl('svg', {
    class: className,
    viewBox: '0 0 24 24',
    width: String(size),
    height: String(size),
    'aria-hidden': 'true',
  });
  const path = svgEl('path', {
    class: 'node-icon-path',
    d: NET_ICON_PATHS[key] || NET_ICON_PATHS.tool,
    fill: 'currentColor',
  });
  svg.append(path);
  return svg;
}

/** Ensure monochrome SVG icon inside node group — same paths as legend. */
function syncNodeIcon(g, node, isAgent) {
  const key = netIconKey(node);
  let wrap = g.querySelector('g.node-icon-g');
  if (!wrap) {
    g.querySelector('text.node-icon')?.remove();
    wrap = svgEl('g', { class: 'node-icon-g' });
    const disc = g.querySelector('circle.node-disc');
    if (disc?.nextSibling) g.insertBefore(wrap, disc.nextSibling);
    else g.append(wrap);
  }
  // Center 24×24 icon in node (scale so glyph fits badge)
  const scale = isAgent ? 0.78 : 0.64;
  wrap.setAttribute('transform', `translate(${(-12 * scale).toFixed(2)},${(-12 * scale).toFixed(2)}) scale(${scale})`);
  let path = wrap.querySelector('path.node-icon-path');
  if (!path) {
    path = svgEl('path', { class: 'node-icon-path', fill: 'currentColor' });
    wrap.append(path);
  }
  const d = NET_ICON_PATHS[key] || NET_ICON_PATHS.tool;
  if (path.getAttribute('d') !== d) path.setAttribute('d', d);
  wrap.dataset.icon = key;
}

/** Legend uses identical SVG paths + kind colors as map nodes. */
function renderNetLegend() {
  const host = document.querySelector('.net-legend');
  if (!host) return;
  host.replaceChildren(...NET_LEGEND_ITEMS.map(({ kind, label }) => {
    const item = el('span', `lg kind-${kind}`);
    const badge = el('i', `lg-badge kind-${kind}`);
    badge.append(makeIconSvg(kind, { size: 14, className: 'lg-svg' }));
    item.append(badge, el('span', 'lg-text', label));
    return item;
  }));
}

/**
 * Layered layout (left → right):
 *   Agent | Model | Workspace | Process | Tools
 * - Live/working agents fill the main band; idle agents sit in a compact rest row
 * - Exclusive satellites align to owner agent Y (lane offsets)
 * - Shared resources at average owner Y, then column collision resolve
 */
function layoutNetwork(network) {
  const nodes = [...(network?.nodes || [])];
  const edges = network?.edges || [];
  if (!nodes.length) return { placed: [], edges: [], map: new Map(), cols: null };

  const COL = {
    agent: 120,
    model: 320,
    workspace: 520,
    process: 720,
    tool: 900,
  };
  const colX = (kind) => {
    if (kind === 'agent') return COL.agent;
    if (kind === 'model') return COL.model;
    if (kind === 'workspace') return COL.workspace;
    if (kind === 'process') return COL.process;
    return COL.tool;
  };

  const kindRank = {
    agent: 0, model: 1, workspace: 2, process: 3,
    terminal: 4, file: 5, web: 6, mcp: 7, browser: 8, tool: 9,
  };

  const owners = new Map();
  for (const e of edges) {
    if (!owners.has(e.to)) owners.set(e.to, []);
    if (!owners.get(e.to).includes(e.from)) owners.get(e.to).push(e.from);
  }

  let agents = nodes.filter((n) => n.kind === 'agent');
  const others = nodes.filter((n) => n.kind !== 'agent');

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
  const padT = 78;
  const padB = 530;
  const restGap = 18;
  const liveAgents = agents.filter((a) => agentScore(a) < 2);
  const idleAgents = agents.filter((a) => agentScore(a) === 2);

  // Live band (top), idle band (bottom compact)
  const placeStack = (list, y0, y1) => {
    if (!list.length) return;
    if (list.length === 1) {
      placed.set(list[0].id, { ...list[0], x: COL.agent, y: (y0 + y1) / 2 });
      return;
    }
    const gap = (y1 - y0) / (list.length - 1);
    list.forEach((node, i) => {
      placed.set(node.id, { ...node, x: COL.agent, y: y0 + i * gap });
    });
  };

  if (liveAgents.length && idleAgents.length) {
    const split = padT + (padB - padT) * 0.68;
    placeStack(liveAgents, padT + 8, split - restGap);
    placeStack(idleAgents, split + restGap + 8, padB - 6);
  } else if (liveAgents.length) {
    placeStack(liveAgents, padT + 12, padB - 12);
  } else {
    placeStack(idleAgents, padT + 24, padB - 24);
  }

  const byOwner = new Map(agents.map((a) => [a.id, []]));
  const shared = [];
  for (const n of others) {
    const oids = owners.get(n.id) || [];
    if (oids.length <= 1) {
      const oid = oids[0] || liveAgents[0]?.id || agents[0]?.id;
      if (!byOwner.has(oid)) byOwner.set(oid, []);
      byOwner.get(oid).push(n);
    } else {
      shared.push(n);
    }
  }

  const laneOffset = (index, total) => {
    if (total <= 1) return 0;
    const step = total > 3 ? 32 : 38;
    return (index - (total - 1) / 2) * step;
  };

  for (const [agentId, list] of byOwner) {
    const agent = placed.get(agentId);
    if (!agent) continue;
    const buckets = new Map();
    for (const n of list) {
      const k = n.kind === 'model' || n.kind === 'workspace' || n.kind === 'process'
        ? n.kind
        : 'tool';
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(n);
    }
    for (const [bucket, items] of buckets) {
      items.sort((a, b) =>
        (kindRank[a.kind] ?? 9) - (kindRank[b.kind] ?? 9)
        || String(a.label || a.id).localeCompare(String(b.label || b.id)),
      );
      items.forEach((node, i) => {
        const x = colX(bucket === 'tool' ? (node.kind || 'tool') : bucket);
        const y = agent.y + laneOffset(i, items.length);
        placed.set(node.id, { ...node, x, y });
      });
    }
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
    while (guard < 16 && used.some((uy) => Math.abs(uy - y) < 44)) {
      y += 46;
      guard += 1;
    }
    used.push(y);
    sharedColUsed.set(colKey, used);
    placed.set(node.id, { ...node, x, y });
  }

  // Vertical collision resolve per column
  const byCol = new Map();
  for (const p of placed.values()) {
    const key = Math.round(p.x);
    if (!byCol.has(key)) byCol.set(key, []);
    byCol.get(key).push(p);
  }
  for (const list of byCol.values()) {
    list.sort((a, b) => a.y - b.y || String(a.id).localeCompare(String(b.id)));
    const minGap = list.some((n) => n.kind === 'agent') ? 72 : 58;
    for (let i = 1; i < list.length; i += 1) {
      const prev = list[i - 1];
      const cur = list[i];
      if (cur.y - prev.y < minGap) cur.y = prev.y + minGap;
    }
    const last = list[list.length - 1];
    if (last && last.y > padB) {
      const shift = last.y - padB;
      for (const p of list) p.y -= shift;
    }
    const first = list[0];
    if (first && first.y < padT) {
      const shift = padT - first.y;
      for (const p of list) p.y += shift;
    }
  }

  for (const p of placed.values()) {
    p.x = Math.min(960, Math.max(48, p.x));
    p.y = Math.min(548, Math.max(48, p.y));
  }

  const live = new Set(nodes.map((n) => n.id));
  for (const id of [...netPos.keys()]) {
    if (!live.has(id)) netPos.delete(id);
  }

  return {
    placed: [...placed.values()],
    edges,
    map: placed,
    cols: COL,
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

function ensureNetChrome(cols) {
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

  const bands = [
    { key: 'agent', label: 'AGENT', x: cols.agent },
    { key: 'model', label: 'MODEL', x: cols.model },
    { key: 'workspace', label: 'FOLDER', x: cols.workspace },
    { key: 'process', label: 'PROCESS', x: cols.process },
    { key: 'tool', label: 'TOOL', x: cols.tool },
  ];
  for (const b of bands) {
    chrome.append(svgEl('rect', {
      x: b.x - 52,
      y: 18,
      width: 104,
      height: 540,
      rx: 18,
      class: 'net-col-band band-' + b.key,
    }));
    const label = svgEl('text', {
      x: b.x,
      y: 40,
      'text-anchor': 'middle',
      class: 'net-col-label lab-' + b.key,
    });
    label.textContent = b.label;
    chrome.append(label);
  }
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
  const sig = 'layout-v7-curve|' + networkSignature(network);
  if (sig === fpNet && netSvg.querySelector('g.node-icon-g path') && netSvg.querySelector('path.net-edge')) return;
  fpNet = sig;

  const laid = layoutNetwork(network);
  const placed = laid.placed;
  const edges = laid.edges;
  const map = laid.map;
  const COL = laid.cols || {
    agent: 120,
    model: 320,
    workspace: 520,
    process: 720,
    tool: 900,
  };

  let edgeLayer = netSvg.querySelector('g.net-edges');
  let nodeLayer = netSvg.querySelector('g.net-nodes');
  let empty = netSvg.querySelector('text.net-empty');

  if (!placed.length) {
    if (!empty) {
      while (netSvg.firstChild) netSvg.removeChild(netSvg.firstChild);
      empty = svgEl('text', { x: 500, y: 300, 'text-anchor': 'middle', class: 'net-empty' });
      empty.textContent = 'Chua co agent - mo phien Grok/Hermes';
      netSvg.append(empty);
    }
    return;
  }
  if (empty) empty.remove();
  const hub = netSvg.querySelector('circle.net-hub');
  if (hub) hub.remove();
  for (const line of [...netSvg.querySelectorAll('g.net-edges line')]) line.remove();

  ensureNetChrome(COL);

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

  for (const e of sortedEdges) {
    const a = map.get(e.from);
    const b = map.get(e.to);
    if (!a || !b) continue;
    const key = edgeKey(e);
    const kind = e.kind || 'tool';
    const active = Boolean(e.active);
    const d = edgePath(a.x, a.y, b.x, b.y);
    liveEdgeKeys.add(key);

    if (active) {
      liveEdgeKeys.add(key + ':base');
      liveEdgeKeys.add(key + ':packet');
      upsertEdgePath(edgeLayer, key + ':base', d, 'net-edge active-base kind-' + kind);
      upsertEdgePath(edgeLayer, key, d, 'net-edge active kind-' + kind);

      let packet = null;
      for (const eln of edgeLayer.querySelectorAll('circle[data-key]')) {
        if (eln.dataset.key === key + ':packet') {
          packet = eln;
          break;
        }
      }
      if (!packet) {
        packet = svgEl('circle', { r: 3.8, class: 'net-packet kind-' + kind });
        packet.dataset.key = key + ':packet';
        edgeLayer.append(packet);
      } else if (packet.getAttribute('class') !== 'net-packet kind-' + kind) {
        packet.setAttribute('class', 'net-packet kind-' + kind);
      }
      if (packet.dataset.path !== d) {
        packet.dataset.path = d;
        while (packet.firstChild) packet.removeChild(packet.firstChild);
        packet.setAttribute('cx', a.x);
        packet.setAttribute('cy', a.y);
        const anim = svgEl('animateMotion', {
          dur: '1.25s',
          repeatCount: 'indefinite',
          path: d,
        });
        packet.append(anim);
        if (typeof anim.beginElement === 'function') {
          try {
            anim.beginElement();
          } catch (err) {
            /* ignore */
          }
        }
      }
    } else {
      for (const eln of [...edgeLayer.querySelectorAll('[data-key]')]) {
        if (eln.dataset.key === key + ':base' || eln.dataset.key === key + ':packet') eln.remove();
      }
      upsertEdgePath(edgeLayer, key, d, 'net-edge dim kind-' + kind);
    }
  }

  for (const eln of [...edgeLayer.querySelectorAll('[data-key]')]) {
    if (!liveEdgeKeys.has(eln.dataset.key)) eln.remove();
  }

  const existingNodes = new Map();
  for (const g of [...nodeLayer.querySelectorAll('g.net-node')]) {
    existingNodes.set(g.dataset.id, g);
  }
  for (const pair of existingNodes) {
    if (!map.has(pair[0])) pair[1].remove();
  }

  for (const n of placed) {
    const isAgent = n.kind === 'agent';
    const r = isAgent ? 26 : 19;
    const hot = n.alive || n.active || n.processAlive || ACTIVE_PHASES.has(n.phase);
    const idle = isAgent && !hot && (n.phase === 'idle' || !n.alive);
    const clsParts = ['net-node', 'kind-' + (n.kind || 'tool'), hot ? 'hot' : 'cool'];
    if (idle) clsParts.push('idle');
    if (n.phase) clsParts.push('phase-' + n.phase);
    const cls = clsParts.join(' ');
    let g = existingNodes.get(n.id);
    if (!g) {
      g = svgEl('g', {
        class: cls,
        transform: 'translate(' + n.x + ',' + n.y + ')',
      });
      g.dataset.id = n.id;
      g.setAttribute('filter', 'url(#net-soft-shadow)');
      g.append(svgEl('circle', { r: r, class: 'node-disc' }));
      g.append(svgEl('g', { class: 'node-icon-g' }));
      g.append(svgEl('text', { y: r + 15, 'text-anchor': 'middle', class: 'node-label' }));
      if (isAgent) {
        g.append(svgEl('text', { y: r + 28, 'text-anchor': 'middle', class: 'node-sub' }));
      }
      g.append(svgEl('title'));
      nodeLayer.append(g);
    } else {
      g.setAttribute('transform', 'translate(' + n.x + ',' + n.y + ')');
      if (g.getAttribute('class') !== cls) g.setAttribute('class', cls);
      if (!g.getAttribute('filter')) g.setAttribute('filter', 'url(#net-soft-shadow)');
      const legacy = g.querySelector('text.node-icon');
      if (legacy) legacy.remove();
      if (isAgent && !g.querySelector('text.node-sub')) {
        g.append(svgEl('text', { y: r + 28, 'text-anchor': 'middle', class: 'node-sub' }));
      }
    }

    let pulse = g.querySelector('circle.node-pulse');
    const wantPulse = isAgent && hot;
    if (wantPulse && !pulse) {
      pulse = svgEl('circle', { r: r + 8, class: 'node-pulse' });
      g.insertBefore(pulse, g.querySelector('.node-disc') || g.firstChild);
    } else if (!wantPulse && pulse) {
      pulse.remove();
    } else if (pulse) {
      pulse.setAttribute('r', String(r + 8));
    }

    const disc = g.querySelector('circle.node-disc');
    if (disc) disc.setAttribute('r', String(r));
    const label = g.querySelector('text.node-label');
    if (label) label.setAttribute('y', String(r + 15));
    const sub = g.querySelector('text.node-sub');
    if (sub) sub.setAttribute('y', String(r + 28));

    syncNodeIcon(g, n, isAgent);
    setText(label, netLabel(n));
    if (isAgent) {
      setText(sub, (phaseLabels[n.phase] || n.phase || '').slice(0, 14));
    }
    setText(
      g.querySelector('title'),
      [kindLabels[n.kind] || n.kind, n.label, n.status || n.phase || '', n.detail || n.title || '']
        .filter(Boolean)
        .join(' · '),
    );
  }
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
      ? 'Hiện không ai đang làm việc.\nThử lọc “Đang mở” hoặc mở một phiên Grok/Hermes.'
      : filterMode === 'all'
        ? 'Chưa thấy agent nào trên máy này.'
        : 'Không có phiên đang mở.\nMở Grok/Hermes hoặc chọn “Tất cả”.';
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
    setText(session.querySelector('strong'), item.title || 'Không có tiêu đề');
    const detail = item.statusText || item.action || phaseLabels[item.status] || '';
    setText(session.querySelector('small'), detail);
    session.title = detail;

    const toolBox = row.children[4];
    const chips = connectionChips(item);
    const chipSig = stableJson(chips.map((c) => [c.kind, c.label, c.active, c.now]));
    if (toolBox.dataset.sig !== chipSig) {
      toolBox.dataset.sig = chipSig;
      if (!chips.length) {
        toolBox.replaceChildren(el('span', 'tool-node muted', 'Chưa chạm tool / model'));
      } else {
        // Active first already sorted in connectionChips
        toolBox.replaceChildren(...chips.map((c) => {
          const kind = c.kind || 'tool';
          const meta = toolMeta(c.label);
          const hot = Boolean(c.active || c.now);
          const cls = ['tool-node', kind, hot ? 'hot' : 'dim', meta.className].join(' ');
          const chip = el('span', cls);
          const type = kindLabels[kind] || meta.type;
          chip.append(el('i', 'tool-icon', meta.icon), el('span', 'tool-copy'), el('em', '', type));
          chip.querySelector('.tool-copy').textContent = c.label;
          chip.title = hot
            ? `Đang dùng · ${type}: ${c.label}${c.detail ? `\n${c.detail}` : ''}`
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
    const msg = 'Không có phiên để hiện.\nĐổi bộ lọc ở tab Hoạt động (Đang mở / Đang làm / Tất cả).';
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
    setText(article.querySelector('h3'), item.title || 'Không có tiêu đề');
    setText(
      article.querySelector('.action'),
      item.statusText || item.action || 'Chưa có hoạt động gần đây',
    );

    const metaRow = article.querySelector('.meta-row');
    if (metaRow) {
      const metaSig = `${item.model || ''}|${item.cwd || ''}`;
      if (metaRow.dataset.sig !== metaSig) {
        metaRow.dataset.sig = metaSig;
        metaRow.replaceChildren();
        if (item.model) metaRow.append(el('span', 'meta-chip model', `Model · ${item.model}`));
        if (item.cwd) {
          const short = String(item.cwd).replace(/\\/g, '/').split('/').pop();
          const chip = el('span', 'meta-chip workspace', `Thư mục · ${short}`);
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
        const label = el('div', 'card-history-label', 'Vừa gọi');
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
        toolsEl.replaceChildren(el('span', 'tool-empty', 'Chưa ghi tool'));
      } else {
        toolsEl.replaceChildren(...showTools.map((tool) => {
          const meta = toolMeta(tool);
          const chip = el('span', `${meta.className}${nowTools.length ? ' hot' : ''}`);
          chip.textContent = `${meta.icon} ${tool}`;
          chip.title = nowTools.length ? `Đang gọi · ${meta.type}` : `Gần đây · ${meta.type}`;
          return chip;
        }));
      }
    }

    const badge = article.querySelector('.badge');
    setText(badge, liveLabel(item));
    setClass(badge, `badge ${item.alive ? 'live' : item.processAlive ? 'proc' : 'idle'}`);
    setText(article.querySelector('time'), `Cập nhật ${ago(item.updatedAt)}`);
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
        rows.length ? `${rows.length} lần gọi · mới nhất ${ago(rows[0]?.at)}` : 'Chưa có',
      );
    }
    return;
  }
  fpHistory = sig;
  if (historyMeta) {
    setText(
      historyMeta,
      rows.length ? `${rows.length} lần gọi · mới nhất ${ago(rows[0]?.at)}` : 'Chưa có log tool',
    );
  }
  if (!rows.length) {
    const empty = el('div', 'empty');
    empty.textContent = 'Chưa có lịch sử tool.\nKhi Grok/Hermes gọi tool, danh sách sẽ hiện ở đây (mới nhất trên cùng).';
    historyEl.replaceChildren(empty);
    return;
  }
  const head = el('div', 'history-head');
  for (const label of ['Giờ', 'Ai', 'Tool', 'Phiên làm gì', 'Mất bao lâu', 'KQ']) {
    head.append(el('span', '', label));
  }
  const body = rows.map((r) => {
    const row = el('div', 'history-row');
    if (r.ok === true) row.classList.add('row-ok');
    if (r.ok === false) row.classList.add('row-fail');
    const time = el('span', 'htime', clockTime(r.at));
    time.title = r.at ? `${r.at} · ${ago(r.at)}` : 'Không rõ thời gian';
    const agent = el('span', 'hagent', r.agent || '—');
    agent.title = r.sessionId || '';
    const meta = toolMeta(r.tool);
    const tool = el('span', `htool ${meta.className}`);
    tool.append(el('i', 'tool-icon', meta.icon), el('span', 'hname', r.tool));
    tool.title = `${meta.type}: ${r.tool}`;
    const title = el('span', 'htitle', r.title || r.sessionId || '—');
    title.title = r.title || r.sessionId || '';
    const ms = el('span', 'hms', fmtMs(r.ms));
    let ok;
    if (r.ok === true) ok = el('span', 'hok ok', 'Xong');
    else if (r.ok === false) ok = el('span', 'hok fail', 'Lỗi');
    else ok = el('span', 'hok na', r.event === 'call' ? 'Gọi' : '·');
    row.append(time, agent, tool, title, ms, ok);
    return row;
  });
  historyEl.replaceChildren(head, ...body);
}

function renderContext(ctx) {
  if (!contextEl) return;
  const groups = ctx?.groups || [];
  const sig = stableJson(groups.map((g) => [g.kind, g.count, g.enabled, (g.items || []).map((i) => [i.id, i.enabled, i.label])]));
  if (sig === fpContext && contextEl.children.length) {
    if (contextMeta && ctx?.summary) {
      const s = ctx.summary;
      setText(contextMeta, `MCP ${s.mcpOn}/${s.mcpTotal} · skill ${s.skills} · rule ${s.rules} · wf ${s.workflows}`);
    }
    return;
  }
  fpContext = sig;
  if (contextMeta) {
    if (!ctx?.summary) setText(contextMeta, 'Đang tải…');
    else {
      const s = ctx.summary;
      setText(
        contextMeta,
        `Model ${s.modelDefault || '—'} · MCP ${s.mcpOn}/${s.mcpTotal} bật · ${s.skills} skill · ${s.rules} rule · ${s.workflows} workflow`,
      );
    }
  }
  if (!groups.length) {
    const empty = el('div', 'empty');
    empty.textContent = 'Chưa đọc được context agent.\nKiểm tra ~/.grok/config.toml và workerlab context.';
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
      count.textContent = `${g.enabled}/${g.count} bật`;
    }
    title.append(count);
    head.append(title);
    if (g.hint) head.append(el('p', 'ctx-hint', g.hint));
    const body = el('div', 'ctx-items');
    const items = g.items || [];
    if (!items.length) {
      body.append(el('span', 'ctx-chip muted', 'Trống'));
    } else {
      for (const it of items) {
        const chip = el('span', 'ctx-chip');
        if (it.enabled === true || it.active === true) chip.classList.add('on');
        if (it.enabled === false) chip.classList.add('off');
        if (it.scope) chip.classList.add(`scope-${it.scope}`);
        const name = it.label || it.id || '—';
        chip.textContent = name;
        const bits = [
          it.enabled === true ? 'bật' : it.enabled === false ? 'tắt' : null,
          it.transport,
          it.scope,
          it.projectName,
          it.detail,
          it.path,
        ].filter(Boolean);
        chip.title = bits.join(' · ');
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
}

// Theme + settings panel
const savedTheme = localStorage.getItem('workerlab-theme') || 'dark';
document.documentElement.dataset.theme = savedTheme;
const syncThemeButton = () => {
  if (!themeButton) return;
  themeButton.textContent = document.documentElement.dataset.theme === 'dark' ? '☀ Sáng' : '◐ Tối';
};
syncThemeButton();
themeButton?.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('workerlab-theme', next);
  syncThemeButton();
});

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

// Main tabs — one screen, no page scroll
const mainTabs = document.querySelector('#mainTabs');
const panels = document.querySelectorAll('.panel[data-panel]');
/** @type {string} */
let activeTab = localStorage.getItem('workerlab-tab') || 'flow';

function setTab(name) {
  if (!name) return;
  activeTab = name;
  localStorage.setItem('workerlab-tab', name);
  mainTabs?.querySelectorAll('button[data-tab]').forEach((btn) => {
    const on = btn.dataset.tab === name;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  panels.forEach((panel) => {
    const on = panel.dataset.panel === name;
    panel.classList.toggle('active', on);
    if (on) panel.removeAttribute('hidden');
    else panel.setAttribute('hidden', '');
  });
  // Re-paint network when tab becomes visible (SVG may have 0 size while hidden)
  if (name === 'net' && lastNetwork) {
    fpNet = '';
    renderNetwork(lastNetwork);
  }
}
renderNetLegend();
setTab(activeTab);
mainTabs?.addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-tab]');
  if (!btn) return;
  setTab(btn.dataset.tab);
});
// Keyboard: 1-5 switch tabs
document.addEventListener('keydown', (ev) => {
  if (ev.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ev.target.tagName)) return;
  const map = { 1: 'flow', 2: 'net', 3: 'history', 4: 'board', 5: 'context' };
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
  localStorage.setItem('workerlab-filter', filterMode);
  if (defaultFilterSelect) defaultFilterSelect.value = filterMode;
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
    setText(health, `Live · ${new Date().toLocaleTimeString('vi-VN')}`);
    liveDot?.classList.remove('off');
  } catch (error) {
    setText(health, `Mất kết nối`);
    health.title = error.message || String(error);
    liveDot?.classList.add('off');
  } finally {
    refreshBusy = false;
  }
}

setInterval(() => {
  if (clockEl) setText(clockEl, new Date().toLocaleString('vi-VN'));
  // only refresh relative times on cards without full rebuild
  for (const art of board?.querySelectorAll('article') || []) {
    // leave times to next data poll to avoid thrash
  }
}, 1000);

function startPoll() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(refresh, pollMs);
}
startPoll();
refresh();
