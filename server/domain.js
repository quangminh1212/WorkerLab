/** Server domain layer — pure transforms of live snapshots. */

/** Phases that count as "working" for the workflow board. */
export const ACTIVE_PHASES = new Set([
  'thinking',
  'tool_running',
  'waiting_model',
  'running',
  'responding',
]);

/** Drop stale session rows from the active board (ms). Process-only rows keep alive. */
export const MAX_ACTIVITY_AGE_MS = 2 * 60 * 1000;

/**
 * @param {object} agent workerlab live snapshot
 * @param {number} [now=Date.now()]
 */
export function isRunning(agent, now = Date.now()) {
  if (!agent || !agent.alive) return false;
  const phase = String(agent.phase || 'unknown');
  if (!ACTIVE_PHASES.has(phase)) return false;
  if (!agent.updated_at) return true;
  const updated = Date.parse(agent.updated_at);
  if (Number.isNaN(updated)) return true;
  return now - updated <= MAX_ACTIVITY_AGE_MS;
}

/**
 * Normalize a live snapshot into a dashboard workflow card.
 * @param {object} a
 */
const TOOL_KINDS = new Set(['tool', 'terminal', 'file', 'web', 'mcp', 'browser']);

function shortProcessLabel(pids) {
  const list = Array.isArray(pids) ? pids.filter(Boolean) : [];
  if (!list.length) return 'PID';
  if (list.length === 1) return `PID ${list[0]}`;
  return `PID ×${list.length}`;
}

function deriveConnections(a) {
  if (Array.isArray(a.connections) && a.connections.length) return a.connections;
  const out = [];
  if (a.model) out.push({ kind: 'model', id: `model:${a.model}`, label: a.model, active: Boolean(a.alive) });
  if (a.cwd) {
    const parts = String(a.cwd).replace(/\\/g, '/').split('/');
    out.push({ kind: 'workspace', id: `ws:${a.cwd}`, label: parts[parts.length - 1] || a.cwd, detail: a.cwd, active: Boolean(a.alive) });
  }
  const now = new Set(a.current_tools || []);
  for (const t of a.current_tools || []) {
    out.push({ kind: 'tool', id: `tool:${t}`, label: t, active: true, now: true });
  }
  for (const t of a.recent_tools || []) {
    if (now.has(t)) continue;
    out.push({ kind: 'tool', id: `tool:${t}`, label: t, active: false, now: false });
  }
  if (a.pids?.length) {
    out.push({
      kind: 'process',
      id: `proc:${a.pids.join(',')}`,
      label: shortProcessLabel(a.pids),
      detail: `pid ${a.pids.slice(0, 6).join(', ')}`,
      active: true,
    });
  }
  return out;
}

/**
 * Slim connections for spider map: model + workspace + process + tools đang dùng (max 2).
 * Bỏ recent tools nhàn rỗi để sơ đồ gọn.
 */
export function cleanConnectionsForNet(a) {
  const raw = deriveConnections(a);
  const out = [];
  let tools = 0;
  for (const c of raw) {
    const kind = c.kind || 'tool';
    if (kind === 'model' || kind === 'workspace') {
      out.push(c);
      continue;
    }
    if (kind === 'process') {
      out.push({
        ...c,
        label: shortProcessLabel(a.pids) || c.label,
      });
      continue;
    }
    if (TOOL_KINDS.has(kind)) {
      if (!(c.now || c.active)) continue;
      if (tools >= 2) continue;
      tools += 1;
      out.push(c);
    }
  }
  return out;
}

export function toWorkflow(a) {
  const toolsNow = Array.isArray(a.current_tools) ? a.current_tools : [];
  const toolsRecent = Array.isArray(a.recent_tools) ? a.recent_tools : [];
  const tools = toolsNow.length ? toolsNow : toolsRecent;
  return {
    id: a.session_id || `${a.agent}-${(a.pids || []).join('-') || '0'}`,
    agent: a.label || a.agent || 'unknown',
    agentId: a.agent || null,
    title: a.title || a.cwd || 'Phiên đang chạy',
    status: a.phase || 'unknown',
    statusText: a.status || null,
    tools,
    toolsNow,
    toolsRecent,
    toolHistory: Array.isArray(a.tool_history) ? a.tool_history : [],
    action: a.status || a.last_action || a.thinking || a.detail || '',
    thinking: a.thinking || null,
    cwd: a.cwd || null,
    model: a.model || null,
    pids: Array.isArray(a.pids) ? a.pids : [],
    updatedAt: a.updated_at || null,
    alive: Boolean(a.alive),
    processAlive: Boolean(a.process_alive || (a.pids || []).length),
    source: a.source || null,
    connections: deriveConnections(a),
  };
}

/**
 * Merge per-agent tool_history into a global newest-first timeline.
 * @param {object[]} agents
 * @param {number} [limit=60]
 */
export function buildToolTimeline(agents, limit = 60) {
  const rows = [];
  for (const a of agents || []) {
    const agent = a.label || a.agent || 'unknown';
    const agentId = a.agent || null;
    const sessionId = a.session_id || null;
    const title = a.title || null;
    const hist = Array.isArray(a.tool_history) ? a.tool_history : [];
    if (hist.length) {
      for (const h of hist) {
        if (!h || !h.tool) continue;
        rows.push({
          tool: String(h.tool),
          at: h.at || a.updated_at || null,
          ms: h.ms == null ? null : Number(h.ms),
          ok: h.ok == null ? null : Boolean(h.ok),
          event: h.event || 'done',
          agent,
          agentId,
          sessionId,
          title,
        });
      }
    } else {
      // Fallback: recent tools without timestamps
      for (const t of a.recent_tools || []) {
        rows.push({
          tool: String(t),
          at: a.updated_at || null,
          ms: null,
          ok: null,
          event: 'seen',
          agent,
          agentId,
          sessionId,
          title,
        });
      }
    }
  }
  rows.sort((x, y) => {
    const tx = Date.parse(x.at || '') || 0;
    const ty = Date.parse(y.at || '') || 0;
    if (ty !== tx) return ty - tx;
    return String(y.tool).localeCompare(String(x.tool));
  });
  return rows.slice(0, Math.max(1, limit));
}

/**
 * Spider-web graph: agent → model / workspace / process / tools đang dùng.
 * Clean by default (no idle recent-tool clutter).
 * @param {object[]} agents
 */
export function buildNetwork(agents, { includeIdle = false, clean = true } = {}) {
  const nodes = new Map();
  const edges = [];
  const list = (agents || []).filter((a) => {
    if (includeIdle) return a.installed || a.alive || (a.pids || []).length || a.session_id;
    return a.alive || a.process_alive || (a.pids || []).length || (a.session_id && a.phase !== 'unknown');
  });

  for (const a of list) {
    const agentNodeId = `agent:${a.agent}:${a.session_id || (a.pids || [])[0] || 'home'}`;
    if (!nodes.has(agentNodeId)) {
      nodes.set(agentNodeId, {
        id: agentNodeId,
        kind: 'agent',
        agentId: a.agent,
        label: a.label || a.agent,
        phase: a.phase || 'unknown',
        status: a.status || a.phase,
        alive: Boolean(a.alive),
        processAlive: Boolean(a.process_alive || (a.pids || []).length),
        title: a.title || null,
        sessionId: a.session_id || null,
      });
    } else {
      const n = nodes.get(agentNodeId);
      if (a.alive) n.alive = true;
      if (ACTIVE_PHASES.has(a.phase)) {
        n.phase = a.phase;
        n.status = a.status || a.phase;
      }
    }

    const conns = clean ? cleanConnectionsForNet(a) : deriveConnections(a);
    for (const c of conns) {
      if (!nodes.has(c.id)) {
        nodes.set(c.id, {
          id: c.id,
          kind: c.kind || 'tool',
          label: c.label || c.id,
          detail: c.detail || null,
          active: Boolean(c.active || c.now),
        });
      } else if (c.active || c.now) {
        nodes.get(c.id).active = true;
      }
      edges.push({
        from: agentNodeId,
        to: c.id,
        active: Boolean(c.active || c.now),
        kind: c.kind || 'tool',
      });
    }
  }

  return {
    nodes: [...nodes.values()],
    edges,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * @param {object[]} agents
 * @param {number} [now]
 */
export function buildWorkflows(agents, now = Date.now()) {
  return (agents || []).filter((a) => isRunning(a, now)).map(toWorkflow);
}

/**
 * Aggregate counts for the dashboard header.
 * @param {object[]} agents
 * @param {object[]} [workflows]
 */
export function buildSummary(agents, workflows) {
  const list = agents || [];
  const flows = workflows ?? buildWorkflows(list);
  const agentIds = new Set(list.map((a) => a.agent).filter(Boolean));
  const tools = new Set();
  for (const a of list) {
    for (const t of a.current_tools || []) tools.add(t);
    for (const t of a.recent_tools || []) tools.add(t);
  }
  return {
    agentsDetected: agentIds.size,
    sessionsOpen: list.filter((a) => a.alive).length,
    processOnline: list.filter((a) => a.process_alive || (a.pids || []).length).length,
    working: flows.length,
    toolsRecent: tools.size,
    totalViews: list.length,
    updatedAt: new Date().toISOString(),
  };
}

// --- snapshot cache -------------------------------------------------------

let cache = { at: 0, data: null, error: null, inflight: null };
let contextCache = { at: 0, data: null, error: null, inflight: null };

