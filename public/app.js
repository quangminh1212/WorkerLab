const board = document.querySelector('#board');
const flow = document.querySelector('#flow');
const stats = document.querySelector('#stats');
const health = document.querySelector('#health');
const template = document.querySelector('#card');
const filterBar = document.querySelector('#filters');
const liveDot = document.querySelector('#liveDot');
const clockEl = document.querySelector('#clock');
const themeButton = document.querySelector('#themeToggle');
const netSvg = document.querySelector('#net');

const ACTIVE_PHASES = new Set(['tool_running', 'thinking', 'waiting_model', 'running', 'responding']);

/** @type {'working'|'alive'|'all'} */
let filterMode = 'alive';
/** @type {object[]} */
let lastAgents = [];
/** @type {object[]} */
let lastWorkflows = [];
/** @type {object|null} */
let lastSummary = null;
/** @type {object|null} */
let lastNetwork = null;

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
  tool_running: 'Đang dùng công cụ',
  thinking: 'Đang suy nghĩ',
  waiting_model: 'Chờ mô hình',
  running: 'Đang chạy',
  responding: 'Đang trả lời',
  idle: 'Đang nghỉ',
  unknown: 'Không rõ',
};

const kindLabels = {
  agent: 'Agent',
  model: 'Model',
  workspace: 'Workspace',
  tool: 'Tool',
  terminal: 'Terminal',
  file: 'File',
  web: 'Web',
  mcp: 'MCP',
  browser: 'Browser',
  process: 'Process',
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

function renderStats(summary) {
  const s = summary || {
    agentsDetected: 0,
    sessionsOpen: 0,
    processOnline: 0,
    working: 0,
    toolsRecent: 0,
  };
  const cards = [
    ['Agents', s.agentsDetected, 'agents'],
    ['Phiên mở', s.sessionsOpen, 'alive'],
    ['Đang xử lý', s.working, 'work'],
    ['Công cụ', s.toolsRecent, 'tools'],
  ];
  stats.replaceChildren(...cards.map(([label, value, type]) => {
    const card = el('div', `stat ${type}`);
    card.append(el('span', '', label), el('b', '', String(value ?? 0)));
    return card;
  }));
}

/** Layout spider web: agents on inner ring, targets on outer ring. */
function layoutNetwork(network) {
  const nodes = network?.nodes || [];
  const edges = network?.edges || [];
  if (!nodes.length) return { placed: [], edges: [] };

  const agents = nodes.filter((n) => n.kind === 'agent');
  const others = nodes.filter((n) => n.kind !== 'agent');
  const cx = 500;
  const cy = 280;
  const placed = new Map();

  const placeRing = (list, radius, startAngle = -Math.PI / 2) => {
    const n = Math.max(list.length, 1);
    list.forEach((node, i) => {
      const angle = startAngle + (i * 2 * Math.PI) / n;
      placed.set(node.id, {
        ...node,
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
      });
    });
  };

  if (agents.length === 1) {
    placed.set(agents[0].id, { ...agents[0], x: cx, y: cy });
  } else {
    placeRing(agents, Math.min(140, 40 + agents.length * 18));
  }

  // Group outer nodes by kind for slightly different radii
  const byKind = {};
  for (const n of others) {
    (byKind[n.kind] ||= []).push(n);
  }
  const kindOrder = ['model', 'workspace', 'process', 'mcp', 'terminal', 'file', 'web', 'browser', 'tool'];
  let ring = 0;
  for (const kind of kindOrder) {
    const group = byKind[kind];
    if (!group?.length) continue;
    const radius = 210 + ring * 42;
    placeRing(group, Math.min(radius, 250), -Math.PI / 2 + ring * 0.35);
    ring += 1;
  }
  // leftovers
  const leftover = others.filter((n) => !placed.has(n.id));
  if (leftover.length) placeRing(leftover, 250, 0);

  return { placed: [...placed.values()], edges, map: placed };
}

function renderNetwork(network) {
  if (!netSvg) return;
  while (netSvg.firstChild) netSvg.removeChild(netSvg.firstChild);

  const { placed, edges, map } = layoutNetwork(network);
  if (!placed.length) {
    const t = svgEl('text', {
      x: 500, y: 280, 'text-anchor': 'middle', class: 'net-empty',
    });
    t.textContent = 'Chưa có agent/session để vẽ mạng.';
    netSvg.append(t);
    return;
  }

  // soft hub
  netSvg.append(svgEl('circle', { cx: 500, cy: 280, r: 8, class: 'net-hub' }));

  const edgeLayer = svgEl('g', { class: 'net-edges' });
  for (const e of edges) {
    const a = map.get(e.from);
    const b = map.get(e.to);
    if (!a || !b) continue;
    edgeLayer.append(svgEl('line', {
      x1: a.x, y1: a.y, x2: b.x, y2: b.y,
      class: `net-edge ${e.active ? 'active' : 'dim'} kind-${e.kind || 'tool'}`,
    }));
  }
  netSvg.append(edgeLayer);

  const nodeLayer = svgEl('g', { class: 'net-nodes' });
  for (const n of placed) {
    const g = svgEl('g', {
      class: `net-node kind-${n.kind} ${n.alive || n.active || n.processAlive ? 'hot' : 'cool'} phase-${n.phase || ''}`,
      transform: `translate(${n.x},${n.y})`,
    });
    const r = n.kind === 'agent' ? 22 : 14;
    g.append(svgEl('circle', { r, class: 'node-disc' }));
    if (n.kind === 'agent' && (n.alive || ACTIVE_PHASES.has(n.phase))) {
      g.append(svgEl('circle', { r: r + 6, class: 'node-pulse' }));
    }
    const label = svgEl('text', { y: r + 14, 'text-anchor': 'middle', class: 'node-label' });
    label.textContent = (n.label || n.id).slice(0, 22);
    g.append(label);
    if (n.kind === 'agent') {
      const sub = svgEl('text', { y: 4, 'text-anchor': 'middle', class: 'node-sub' });
      sub.textContent = (phaseLabels[n.phase] || n.phase || '').slice(0, 14);
      g.append(sub);
    }
    const title = svgEl('title');
    title.textContent = [
      kindLabels[n.kind] || n.kind,
      n.label,
      n.status || n.phase || '',
      n.detail || n.title || '',
    ].filter(Boolean).join(' · ');
    g.append(title);
    nodeLayer.append(g);
  }
  netSvg.append(nodeLayer);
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
  // Prefer active / now connections first
  return [...conns].sort((a, b) => Number(b.active || b.now) - Number(a.active || a.now)).slice(0, 8);
}

function renderFlow(items) {
  flow.replaceChildren();
  if (!items.length) {
    const msg = filterMode === 'working'
      ? 'Không có agent đang xử lý (thinking/tool/responding).'
      : 'Không có phiên/process phù hợp bộ lọc.';
    flow.append(el('div', 'empty', msg));
    return;
  }
  for (const item of items) {
    const row = el('div', 'flow-row');
    const agent = el('div', 'flow-node agent-node');
    const online = item.alive || item.processAlive;
    agent.append(
      el('i', online ? 'node-dot live' : 'node-dot'),
      el('strong', '', item.agent),
      el('small', '', item.alive ? 'SESSION' : item.processAlive ? 'PROCESS' : 'IDLE'),
    );
    const connector1 = el('div', 'connector');
    connector1.append(el('i'));
    const session = el('div', `flow-node session-node ${item.status}`);
    const statusLine = item.statusText || phaseLabels[item.status] || item.status;
    session.append(
      el('span', 'phase-name', phaseLabels[item.status] || item.status),
      el('strong', '', item.title),
      el('small', '', statusLine),
    );
    const connector2 = el('div', 'connector');
    connector2.append(el('i'));
    const toolBox = el('div', 'flow-tools');
    const chips = connectionChips(item);
    if (!chips.length) {
      toolBox.append(el('span', 'tool-node muted', 'Chưa có kết nối'));
    } else {
      toolBox.append(...chips.map((c, index) => {
        const kind = c.kind || 'tool';
        const meta = toolMeta(c.label);
        const cls = ['tool-node', kind, c.active || c.now ? 'hot' : 'dim', meta.className];
        const chip = el('span', cls.join(' '));
        const type = kindLabels[kind] || meta.type;
        chip.append(el('i', 'tool-icon', meta.icon), el('span', 'tool-copy'), el('em', '', type));
        chip.querySelector('.tool-copy').textContent = c.label;
        chip.title = c.detail || `${type}: ${c.label}`;
        chip.style.setProperty('--delay', `${index * 60}ms`);
        return chip;
      }));
    }
    row.append(agent, connector1, session, connector2, toolBox);
    flow.append(row);
  }
}

function renderCards(items) {
  board.replaceChildren();
  if (!items.length) {
    board.append(el('div', 'empty', 'Không có phiên phù hợp bộ lọc.'));
    return;
  }
  for (const item of items) {
    const node = template.content.cloneNode(true);
    const article = node.querySelector('article');
    article.classList.toggle('live', Boolean(item.alive || item.processAlive));
    node.querySelector('.agent').textContent = item.agent;
    const phase = node.querySelector('.phase');
    phase.textContent = phaseLabels[item.status] || item.status;
    phase.className = `phase ${item.status}`;
    node.querySelector('h3').textContent = item.title;
    node.querySelector('.action').textContent = item.statusText || item.action || 'Không có hoạt động gần đây';
    const metaRow = node.querySelector('.meta-row');
    if (metaRow) {
      metaRow.replaceChildren();
      if (item.model) metaRow.append(el('span', 'meta-chip model', `model: ${item.model}`));
      if (item.cwd) {
        const short = String(item.cwd).replace(/\\/g, '/').split('/').pop();
        metaRow.append(el('span', 'meta-chip workspace', `ws: ${short}`));
      }
    }
    const nowTools = item.toolsNow?.length ? item.toolsNow : [];
    const showTools = nowTools.length ? nowTools : (item.tools || []);
    node.querySelector('.tools').replaceChildren(...showTools.map((tool) => {
      const meta = toolMeta(tool);
      const chip = el('span', `${meta.className}${nowTools.length ? ' hot' : ''}`);
      chip.textContent = `${meta.icon} ${tool}`;
      chip.title = nowTools.length ? `Đang gọi · ${meta.type}` : meta.type;
      return chip;
    }));
    const badge = node.querySelector('.badge');
    badge.textContent = item.alive ? 'LIVE' : item.processAlive ? 'PROC' : 'IDLE';
    badge.className = `badge ${item.alive ? 'live' : item.processAlive ? 'proc' : 'idle'}`;
    node.querySelector('time').textContent = ago(item.updatedAt);
    board.append(node);
  }
}

function render() {
  renderStats(lastSummary);
  renderNetwork(lastNetwork);
  const items = visibleItems();
  renderFlow(items);
  renderCards(items);
  if (filterBar) {
    filterBar.querySelectorAll('button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.filter === filterMode);
    });
  }
}

// Theme
const savedTheme = localStorage.getItem('workerlab-theme') || 'dark';
document.documentElement.dataset.theme = savedTheme;
const syncThemeButton = () => {
  if (!themeButton) return;
  themeButton.textContent = document.documentElement.dataset.theme === 'dark' ? '☀ Light' : '◐ Dark';
};
syncThemeButton();
themeButton?.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('workerlab-theme', next);
  syncThemeButton();
});

filterBar?.addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-filter]');
  if (!btn) return;
  filterMode = btn.dataset.filter;
  render();
});

async function refresh() {
  try {
    const [summaryRes, agentsRes] = await Promise.all([
      fetch('/api/summary'),
      fetch('/api/agents'),
    ]);
    if (!summaryRes.ok) throw new Error(`HTTP ${summaryRes.status}`);
    if (!agentsRes.ok) throw new Error(`HTTP ${agentsRes.status}`);
    const summaryBody = await summaryRes.json();
    lastAgents = await agentsRes.json();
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
    health.textContent = `Trực tiếp · ${new Date().toLocaleTimeString('vi-VN')}`;
    liveDot?.classList.remove('off');
  } catch (error) {
    health.textContent = `Mất kết nối: ${error.message}`;
    liveDot?.classList.add('off');
  }
}

setInterval(() => {
  if (clockEl) clockEl.textContent = new Date().toLocaleString('vi-VN');
}, 1000);
setInterval(refresh, 3000);
refresh();
