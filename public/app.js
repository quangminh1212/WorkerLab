const board = document.querySelector('#board');
const flow = document.querySelector('#flow');
const stats = document.querySelector('#stats');
const health = document.querySelector('#health');
const template = document.querySelector('#card');
const filterBar = document.querySelector('#filters');
const liveDot = document.querySelector('#liveDot');
const clockEl = document.querySelector('#clock');
const themeButton = document.querySelector('#themeToggle');

const ACTIVE_PHASES = new Set(['tool_running', 'thinking', 'waiting_model', 'running', 'responding']);

/** @type {'working'|'alive'|'all'} */
let filterMode = 'working';
/** @type {object[]} */
let lastAgents = [];
/** @type {object[]} */
let lastWorkflows = [];
/** @type {object|null} */
let lastSummary = null;

const toolMeta = (name) => {
  const value = String(name || '').toLowerCase();
  if (value.includes('mcp') || value.includes('jarvislab') || value.includes('context7') || value.includes('deepwiki')) {
    return { type: 'MCP', icon: '◆', className: 'mcp' };
  }
  if (value.includes('browser') || value.includes('computer') || value.includes('playwright')) {
    return { type: 'Browser', icon: '◎', className: 'browser' };
  }
  if (value.includes('terminal') || value.includes('shell') || value.includes('process') || value.includes('execute') || value.includes('bash')) {
    return { type: 'Terminal', icon: '>_', className: 'terminal' };
  }
  if (value.includes('file') || value.includes('patch') || value.includes('write') || value.includes('read') || value.includes('edit') || value.includes('grep') || value.includes('search_replace')) {
    return { type: 'File', icon: '▤', className: 'file' };
  }
  if (value.includes('web') || value.includes('search') || value.includes('http') || value.includes('fetch') || value.includes('curl')) {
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

function workflowFromAgent(a) {
  const tools = (a.current_tools && a.current_tools.length)
    ? a.current_tools
    : (a.recent_tools || []);
  return {
    id: a.session_id || `${a.agent}-${(a.pids || []).join('-') || '0'}`,
    agent: a.label || a.agent || 'unknown',
    agentId: a.agent,
    title: a.title || a.cwd || 'Phiên',
    status: a.phase || 'unknown',
    tools,
    action: a.last_action || a.thinking || a.detail || '',
    updatedAt: a.updated_at || null,
    alive: Boolean(a.alive),
  };
}

function visibleItems() {
  if (filterMode === 'working') return lastWorkflows;
  if (filterMode === 'alive') {
    return lastAgents.filter((a) => a.alive).map(workflowFromAgent);
  }
  return lastAgents.map(workflowFromAgent);
}

function renderStats(summary) {
  const s = summary || {
    agentsDetected: 0,
    sessionsOpen: 0,
    working: 0,
    toolsRecent: 0,
  };
  const cards = [
    ['Agents phát hiện', s.agentsDetected, 'agents'],
    ['Phiên đang mở', s.sessionsOpen, 'alive'],
    ['Đang xử lý', s.working, 'work'],
    ['Công cụ gần đây', s.toolsRecent, 'tools'],
  ];
  stats.replaceChildren(...cards.map(([label, value, type]) => {
    const card = el('div', `stat ${type}`);
    card.append(el('span', '', label), el('b', '', String(value ?? 0)));
    return card;
  }));
}

function renderFlow(items) {
  flow.replaceChildren();
  if (!items.length) {
    const msg = filterMode === 'working'
      ? 'Không có workflow đang hoạt động. Agent nghỉ hoặc chưa gọi tool.'
      : 'Không có phiên phù hợp bộ lọc.';
    flow.append(el('div', 'empty', msg));
    return;
  }
  for (const item of items) {
    const row = el('div', 'flow-row');
    const agent = el('div', 'flow-node agent-node');
    agent.append(
      el('i', item.alive ? 'node-dot live' : 'node-dot'),
      el('strong', '', item.agent),
      el('small', '', item.alive ? 'ONLINE' : 'IDLE'),
    );
    const connector1 = el('div', 'connector');
    connector1.append(el('i'));
    const session = el('div', `flow-node session-node ${item.status}`);
    session.append(
      el('span', 'phase-name', phaseLabels[item.status] || item.status),
      el('strong', '', item.title),
      el('small', '', item.action || 'Chưa có hành động'),
    );
    const connector2 = el('div', 'connector');
    connector2.append(el('i'));
    const toolBox = el('div', 'flow-tools');
    const tools = item.tools?.length ? item.tools.slice(0, 5) : ['Chưa gọi công cụ'];
    toolBox.append(...tools.map((tool, index) => {
      const meta = toolMeta(tool);
      const chip = el('span', item.tools?.length ? `tool-node ${meta.className}` : 'tool-node muted');
      chip.append(el('i', 'tool-icon', meta.icon), el('span', 'tool-copy'), el('em', '', meta.type));
      chip.querySelector('.tool-copy').textContent = tool;
      chip.style.setProperty('--delay', `${index * 80}ms`);
      return chip;
    }));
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
    article.classList.toggle('live', Boolean(item.alive));
    node.querySelector('.agent').textContent = item.agent;
    const phase = node.querySelector('.phase');
    phase.textContent = phaseLabels[item.status] || item.status;
    phase.className = `phase ${item.status}`;
    node.querySelector('h3').textContent = item.title;
    node.querySelector('.action').textContent = item.action || 'Không có hoạt động gần đây';
    node.querySelector('.tools').replaceChildren(...(item.tools || []).map((tool) => {
      const meta = toolMeta(tool);
      const chip = el('span', meta.className);
      chip.textContent = `${meta.icon} ${tool}`;
      chip.title = meta.type;
      return chip;
    }));
    const badge = node.querySelector('.badge');
    badge.textContent = item.alive ? 'LIVE' : 'IDLE';
    badge.className = `badge ${item.alive ? 'live' : 'idle'}`;
    node.querySelector('time').textContent = ago(item.updatedAt);
    board.append(node);
  }
}

function render() {
  renderStats(lastSummary);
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
    lastWorkflows = summaryBody.workflows || [];
    lastSummary = summaryBody.summary || null;
    // Fallback summary if older server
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
