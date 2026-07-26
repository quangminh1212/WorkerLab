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

/**
 * Unique tools used in this session: current → recent → tool_history.
 * @returns {{ name: string, now: boolean }[]}
 */
function sessionTools(a) {
  const seen = new Set();
  const out = [];
  const add = (raw, now = false) => {
    const name = String(raw || '').trim();
    if (!name || seen.has(name)) return;
    seen.add(name);
    out.push({ name, now: Boolean(now) });
  };
  for (const t of a.current_tools || []) add(t, true);
  for (const t of a.recent_tools || []) add(t, false);
  for (const h of a.tool_history || []) {
    add(h?.tool || h?.name || h?.label, false);
  }
  // If connections already list tools, keep order preference via later merge
  return out;
}

function deriveConnections(a) {
  if (Array.isArray(a.connections) && a.connections.length) return a.connections;
  const out = [];
  if (a.model) out.push({ kind: 'model', id: `model:${a.model}`, label: a.model, active: Boolean(a.alive) });
  if (a.cwd) {
    const parts = String(a.cwd).replace(/\\/g, '/').split('/');
    out.push({ kind: 'workspace', id: `ws:${a.cwd}`, label: parts[parts.length - 1] || a.cwd, detail: a.cwd, active: Boolean(a.alive) });
  }
  // Full session tool set (not only "đang dùng")
  const nowSet = new Set((a.current_tools || []).map((t) => String(t)));
  for (const { name, now } of sessionTools(a)) {
    const isNow = now || nowSet.has(name);
    out.push({
      kind: 'tool',
      id: `tool:${name}`,
      label: name,
      active: isNow,
      now: isNow,
    });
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
 * Map connections for spider: model + workspace + process + ALL tools used in session.
 * Tools currently running stay "hot"; others from recent/history stay linked (cool).
 * Cap only to avoid pathological explosions (default 32 tools / agent).
 */
export function cleanConnectionsForNet(a) {
  const raw = deriveConnections(a);
  const out = [];
  let tools = 0;
  const MAX_SESSION_TOOLS = 32;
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
      // Include entire session — current + recent + history (no active-only filter)
      if (tools >= MAX_SESSION_TOOLS) continue;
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
 * Spider-web graph: CLI → agent/subagent → model / workspace / process / tools.
 * Clean by default (no idle recent-tool clutter).
 * @param {object[]} agents
 */
export function buildNetwork(agents, { includeIdle = false, clean = true } = {}) {
  const nodes = new Map();
  const edges = [];
  const edgeKey = (f, t) => `${f}=>${t}`;
  const edgeSet = new Set();
  const link = (from, to, kind, active = false) => {
    const k = edgeKey(from, to);
    if (edgeSet.has(k)) return;
    edgeSet.add(k);
    edges.push({ from, to, active: Boolean(active), kind });
  };

  // Default: keep process-online + any session (incl. latest idle Hermes after stop).
  const list = (agents || []).filter((a) => {
    if (includeIdle) return a.installed || a.alive || (a.pids || []).length || a.session_id;
    return (
      a.alive
      || a.process_alive
      || (a.pids || []).length
      || Boolean(a.session_id)
    );
  });

  for (const a of list) {
    const agentKey = String(a.agent || 'unknown').toLowerCase();
    const productLabel = a.label || a.agent || agentKey;
    const cliId = `cli:${agentKey}`;

    // Column 1: one CLI product node per agent family
    if (!nodes.has(cliId)) {
      nodes.set(cliId, {
        id: cliId,
        kind: 'cli',
        agentId: agentKey,
        label: productLabel,
        phase: 'idle',
        status: 'idle',
        alive: false,
        processAlive: false,
        title: null,
      });
    }
    const cli = nodes.get(cliId);
    if (a.alive) cli.alive = true;
    if (a.process_alive || (a.pids || []).length) cli.processAlive = true;
    if (ACTIVE_PHASES.has(a.phase)) {
      if (!ACTIVE_PHASES.has(cli.phase) || a.alive) {
        cli.phase = a.phase;
        cli.status = a.status || a.phase;
      }
    }

    // Column 2: agent / subagent session
    const agentNodeId = `agent:${a.agent}:${a.session_id || (a.pids || [])[0] || 'home'}`;
    if (!nodes.has(agentNodeId)) {
      nodes.set(agentNodeId, {
        id: agentNodeId,
        kind: 'agent',
        agentId: a.agent,
        cliId,
        label: productLabel,
        phase: a.phase || 'unknown',
        status: a.status || a.phase,
        alive: Boolean(a.alive),
        processAlive: Boolean(a.process_alive || (a.pids || []).length),
        title: a.title || null,
        sessionId: a.session_id || null,
        model: a.model || null,
        cwd: a.cwd || null,
        pids: Array.isArray(a.pids) ? a.pids : [],
        source: a.source || null,
        updatedAt: a.updated_at || null,
        installed: a.installed != null ? Boolean(a.installed) : null,
        thinking: a.thinking || null,
        currentTools: Array.isArray(a.current_tools) ? a.current_tools : [],
        recentTools: Array.isArray(a.recent_tools) ? a.recent_tools : [],
        detail: a.detail || a.last_action || null,
      });
    } else {
      const n = nodes.get(agentNodeId);
      if (a.alive) n.alive = true;
      if (a.process_alive || (a.pids || []).length) n.processAlive = true;
      if (ACTIVE_PHASES.has(a.phase)) {
        n.phase = a.phase;
        n.status = a.status || a.phase;
      }
      if (a.model) n.model = a.model;
      if (a.cwd) n.cwd = a.cwd;
      if (a.pids?.length) n.pids = a.pids;
      if (a.title) n.title = a.title;
      if (a.thinking) n.thinking = a.thinking;
      if (a.updated_at) n.updatedAt = a.updated_at;
      if (a.current_tools?.length) n.currentTools = a.current_tools;
      if (a.recent_tools?.length) n.recentTools = a.recent_tools;
      if (a.detail || a.last_action) n.detail = a.detail || a.last_action;
      n.cliId = cliId;
    }

    link(cliId, agentNodeId, 'agent', Boolean(a.alive || ACTIVE_PHASES.has(a.phase)));

    const conns = clean ? cleanConnectionsForNet(a) : deriveConnections(a);
    for (const c of conns) {
      if (!nodes.has(c.id)) {
        nodes.set(c.id, {
          id: c.id,
          kind: c.kind || 'tool',
          label: c.label || c.id,
          detail: c.detail || null,
          active: Boolean(c.active || c.now),
          // keep original connection meta for detail panel
          agentId: a.agent || null,
          ownerAgent: a.agent || null,
          ownerLabel: a.label || a.agent || null,
        });
      } else if (c.active || c.now) {
        nodes.get(c.id).active = true;
      }
      link(agentNodeId, c.id, c.kind || 'tool', Boolean(c.active || c.now));
    }
  }

  return {
    nodes: [...nodes.values()],
    edges,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Attach CLI references (MCP / skills / plugins / rules) onto the network map.
 * Keeps map readable: only enabled MCP + compact aggregate nodes for skills/plugins/rules.
 * @param {{ nodes: object[], edges: object[] }} network
 * @param {object|null} context from workerlab context --json
 */
export function enrichNetworkWithContext(network, context) {
  if (!network || !context) return network;
  const nodes = new Map((network.nodes || []).map((n) => [n.id, { ...n }]));
  const edges = [...(network.edges || [])];
  const edgeKey = (f, t) => `${f}=>${t}`;
  const edgeSet = new Set(edges.map((e) => edgeKey(e.from, e.to)));

  /** Prefer CLI product node for inventory; fall back to live agent session. */
  const pickAnchor = (agentId) => {
    const cli = nodes.get(`cli:${agentId}`);
    if (cli) return cli;
    const list = [...nodes.values()].filter(
      (n) => n.kind === 'agent' && String(n.agentId || '').toLowerCase() === agentId,
    );
    if (!list.length) return null;
    return list.find((n) => n.alive || ACTIVE_PHASES.has(n.phase)) || list[0];
  };

  /** Ensure column-1 CLI home (inventory attach point when no live session). */
  const ensureAgentHome = (agentId, label) => {
    let a = pickAnchor(agentId);
    if (a) return a;
    const id = `cli:${agentId}`;
    a = {
      id,
      kind: 'cli',
      agentId,
      label,
      phase: 'idle',
      alive: false,
      processAlive: false,
      title: 'config',
    };
    nodes.set(id, a);
    return a;
  };

  const link = (fromId, toId, kind, active = false) => {
    const k = edgeKey(fromId, toId);
    if (edgeSet.has(k)) return;
    edgeSet.add(k);
    edges.push({ from: fromId, to: toId, active: Boolean(active), kind });
  };

  const addNode = (id, kind, label, extra = {}) => {
    if (!nodes.has(id)) {
      nodes.set(id, {
        id,
        kind,
        label,
        active: Boolean(extra.active),
        detail: extra.detail || null,
        ...extra,
      });
    } else if (extra.active) {
      nodes.get(id).active = true;
    }
    return nodes.get(id);
  };

  // --- Grok: enabled MCP (individual) + skill/plugin/rule aggregates ---
  const grok = context.grok || {};
  const grokAnchor = ensureAgentHome('grok', grok.label || 'Grok CLI');
  const mcpOn = (grok.mcp || []).filter((m) => m && m.enabled);
  const mcpCap = 8;
  mcpOn.slice(0, mcpCap).forEach((m) => {
    const id = `mcp:${m.id}`;
    addNode(id, 'mcp', m.label || m.id, {
      active: true,
      detail: [m.transport, m.detail, m.command].filter(Boolean).join(' · '),
      ownerAgent: 'grok',
      ownerLabel: grokAnchor.label || 'Grok CLI',
      transport: m.transport || null,
      enabled: m.enabled !== false,
      items: [{
        id: m.id,
        label: m.label || m.id,
        scope: m.transport || null,
        path: m.detail || m.command || null,
      }],
    });
    link(grokAnchor.id, id, 'mcp', true);
  });
  if (mcpOn.length > mcpCap) {
    const id = 'mcp:__more__';
    const rest = mcpOn.slice(mcpCap);
    addNode(id, 'mcp', `MCP +${rest.length}`, {
      active: true,
      detail: 'more enabled MCP servers',
      ownerAgent: 'grok',
      ownerLabel: grokAnchor.label || 'Grok CLI',
      items: rest.map((m) => ({
        id: m.id,
        label: m.label || m.id,
        scope: m.transport || null,
        path: m.detail || m.command || null,
      })),
    });
    link(grokAnchor.id, id, 'mcp', true);
  }

  const cleanPluginName = (p) => {
    const raw = String(p.label || p.id || '').trim();
    // Hermes manifest lines: "enabled  user  1.0.0  name" → last token
    const parts = raw.split(/\s+/).filter(Boolean);
    const last = parts[parts.length - 1] || raw;
    return last.length > 18 ? `${last.slice(0, 17)}…` : last;
  };

  const itemLabel = (s) => String(s?.label || s?.id || s?.name || '').trim() || '—';
  const shortLab = (s, n = 16) => {
    const t = itemLabel(s);
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
  };

  /** Skills/rules inventory: clear owner + full list for detail; expand when few. */
  const attachInventory = (anchor, agentKey, kind, list, {
    labelPrefix,
    maxExpand = 8,
    idPrefix,
    extraDetail = '',
  }) => {
    if (!anchor || !list?.length) return;
    const ownerLabel = anchor.label || labelPrefix || agentKey;
    const names = list.map(itemLabel).filter(Boolean);
    if (list.length <= maxExpand) {
      for (const s of list) {
        const raw = itemLabel(s);
        const id = `${idPrefix}:${raw}`;
        addNode(id, kind, shortLab(s), {
          detail: [ownerLabel, s.scope, s.path, extraDetail].filter(Boolean).join(' · '),
          ownerAgent: agentKey,
          ownerLabel,
          filePath: s.path || null,
          items: [{
            id: s.id || raw,
            label: raw,
            scope: s.scope || null,
            path: s.path || null,
            source: s.source || null,
            hasSkillMd: s.hasSkillMd,
          }],
          count: 1,
          active: false,
        });
        link(anchor.id, id, kind, false);
      }
      return;
    }
    // Aggregate when large — still owned + full roster in items for detail panel
    const id = `${idPrefix}:${agentKey}`;
    addNode(id, kind, `${labelPrefix} · ${kind === 'skill' ? 'Skills' : 'Rules'} ×${list.length}`, {
      detail: [extraDetail, names.slice(0, 8).join(', ') + (names.length > 8 ? '…' : '')].filter(Boolean).join(' · '),
      ownerAgent: agentKey,
      ownerLabel,
      items: list.map((s) => ({
        id: s.id || itemLabel(s),
        label: itemLabel(s),
        scope: s.scope || null,
        path: s.path || null,
        source: s.source || null,
        hasSkillMd: s.hasSkillMd,
      })),
      count: list.length,
      active: false,
    });
    link(anchor.id, id, kind, false);
  };

  const skills = grok.skills || [];
  attachInventory(grokAnchor, 'grok', 'skill', skills, {
    labelPrefix: grok.label || 'Grok',
    maxExpand: 6,
    idPrefix: 'skill',
    extraDetail: `user ${(grok.skillsUser || []).length} / bundled ${(grok.skillsBundled || []).length}`,
  });

  const pluginsG = grok.plugins || [];
  const pluginGroup = (context.groups || []).find((g) => g.kind === 'plugin');
  const pluginsAll = pluginGroup?.items || pluginsG;
  if (pluginsAll.length) {
    const hermesAnchor = pickAnchor('hermes');
    if (pluginsAll.length <= 6) {
      for (const p of pluginsAll) {
        const name = cleanPluginName(p);
        const id = `plugin:${name}`;
        addNode(id, 'plugin', name, {
          detail: p.source || p.label || 'plugin',
          ownerAgent: hermesAnchor ? 'hermes' : 'grok',
          ownerLabel: (hermesAnchor || grokAnchor).label,
          filePath: p.path || (typeof p.source === 'string' && /[\\/]/.test(p.source) ? p.source : null),
          active: false,
        });
        link((hermesAnchor || grokAnchor).id, id, 'plugin', false);
      }
    } else {
      const id = 'plugin:all';
      addNode(id, 'plugin', `Plugins ×${pluginsAll.length}`, {
        detail: 'Grok + Hermes',
        items: pluginsAll.map((p) => ({ id: cleanPluginName(p), label: cleanPluginName(p) })),
      });
      link(grokAnchor.id, id, 'plugin', false);
      if (hermesAnchor) link(hermesAnchor.id, id, 'plugin', false);
    }
  }

  const rules = [...(grok.rulesGlobal || []), ...(grok.rulesProject || [])];
  attachInventory(grokAnchor, 'grok', 'rule', rules, {
    labelPrefix: grok.label || 'Grok',
    maxExpand: 8,
    idPrefix: 'rule',
    extraDetail: 'AGENTS / rules',
  });

  // --- Hermes skills (owned by Hermes agent) ---
  const hermes = context.hermes || {};
  const hermesSkills = hermes.skills || [];
  if (hermesSkills.length) {
    const hermesAnchor = ensureAgentHome('hermes', hermes.label || 'Hermes');
    attachInventory(hermesAnchor, 'hermes', 'skill', hermesSkills, {
      labelPrefix: hermes.label || 'Hermes',
      maxExpand: 6,
      idPrefix: 'skill',
      extraDetail: 'Hermes + custom',
    });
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

