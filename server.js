/**
 * WorkerLab local dashboard server.
 * Serves static UI + JSON APIs backed by `python -m workerlab live --json`.
 * No npm dependencies — Node 20+ only.
 */
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const exec = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4173);
const pythonBin = process.env.WORKERLAB_PYTHON || 'python';
const cacheTtlMs = Number(process.env.WORKERLAB_CACHE_MS || 1500);
const contextCacheTtlMs = Number(process.env.WORKERLAB_CONTEXT_CACHE_MS || 8000);
const publicDir = join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const STATIC_FILES = new Set(['index.html', 'app.js', 'style.css', 'i18n.js']);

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

export function clearSnapshotCache() {
  cache = { at: 0, data: null, error: null, inflight: null };
  contextCache = { at: 0, data: null, error: null, inflight: null };
}

async function runContextJson() {
  const { stdout, stderr } = await exec(
    pythonBin,
    ['-m', 'workerlab', 'context', '--json'],
    {
      cwd: __dirname,
      timeout: 25_000,
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
    },
  );
  const text = String(stdout || '').trim();
  if (!text) throw new Error(stderr?.trim() || 'workerlab context returned empty');
  const start = text.indexOf('{');
  const payload = start >= 0 ? text.slice(start) : text;
  const data = JSON.parse(payload);
  if (!data || typeof data !== 'object') throw new Error('context json not an object');
  return data;
}

export async function getContext({ force = false } = {}) {
  const now = Date.now();
  if (!force && contextCache.data && now - contextCache.at < contextCacheTtlMs) {
    return contextCache.data;
  }
  if (contextCache.inflight) return contextCache.inflight;
  contextCache.inflight = runContextJson()
    .then((data) => {
      contextCache = { at: Date.now(), data, error: null, inflight: null };
      return data;
    })
    .catch((err) => {
      contextCache.inflight = null;
      contextCache.error = err;
      if (contextCache.data && now - contextCache.at < 60_000) return contextCache.data;
      throw err;
    });
  return contextCache.inflight;
}

async function runLiveJson() {
  const { stdout, stderr } = await exec(
    pythonBin,
    ['-m', 'workerlab', 'live', '--json'],
    {
      cwd: __dirname,
      timeout: 20_000,
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
    },
  );
  const text = String(stdout || '').trim();
  if (!text) {
    throw new Error(stderr?.trim() || 'workerlab live returned empty output');
  }
  // tolerate stray log lines before JSON array
  const start = text.indexOf('[');
  const payload = start >= 0 ? text.slice(start) : text;
  const data = JSON.parse(payload);
  if (!Array.isArray(data)) {
    throw new Error('workerlab live --json did not return an array');
  }
  return data;
}

export async function getSnapshots({ force = false } = {}) {
  const now = Date.now();
  if (!force && cache.data && now - cache.at < cacheTtlMs) {
    return cache.data;
  }
  if (cache.inflight) return cache.inflight;

  cache.inflight = runLiveJson()
    .then((data) => {
      cache = { at: Date.now(), data, error: null, inflight: null };
      return data;
    })
    .catch((err) => {
      cache.inflight = null;
      cache.error = err;
      // serve stale briefly if we have it
      if (cache.data && now - cache.at < 30_000) return cache.data;
      throw err;
    });

  return cache.inflight;
}

// --- HTTP -----------------------------------------------------------------

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

async function serveStatic(res, name) {
  if (!STATIC_FILES.has(name)) {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }
  const ext = name.slice(name.lastIndexOf('.'));
  const data = await readFile(join(publicDir, name));
  res.writeHead(200, {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': 'no-cache',
    'content-length': data.length,
  });
  res.end(data);
}

export async function handleRequest(req, res) {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || `${host}:${port}`}`);
    const path = url.pathname;

    if (req.method === 'GET' && path === '/api/health') {
      let pythonOk = false;
      let agentViews = 0;
      let err = null;
      try {
        const snaps = await getSnapshots();
        pythonOk = true;
        agentViews = snaps.length;
      } catch (e) {
        err = e.message;
      }
      return sendJson(res, pythonOk ? 200 : 503, {
        ok: pythonOk,
        service: 'workerlab-dashboard',
        version: '0.4.1',
        python: pythonOk,
        agentViews,
        cacheAgeMs: cache.data ? Date.now() - cache.at : null,
        error: err,
      });
    }

    if (req.method === 'GET' && path === '/api/agents') {
      const agents = await getSnapshots({ force: url.searchParams.get('fresh') === '1' });
      return sendJson(res, 200, agents);
    }

    if (req.method === 'GET' && path === '/api/workflows') {
      const agents = await getSnapshots({ force: url.searchParams.get('fresh') === '1' });
      return sendJson(res, 200, buildWorkflows(agents));
    }

    if (req.method === 'GET' && path === '/api/summary') {
      const agents = await getSnapshots({ force: url.searchParams.get('fresh') === '1' });
      const workflows = buildWorkflows(agents);
      const includeIdle = url.searchParams.get('all') === '1';
      return sendJson(res, 200, {
        summary: buildSummary(agents, workflows),
        workflows,
        network: buildNetwork(agents, { includeIdle }),
        timeline: buildToolTimeline(agents, 80),
      });
    }

    if (req.method === 'GET' && path === '/api/timeline') {
      const agents = await getSnapshots({ force: url.searchParams.get('fresh') === '1' });
      const lim = Number(url.searchParams.get('limit') || 80);
      return sendJson(res, 200, buildToolTimeline(agents, Number.isFinite(lim) ? lim : 80));
    }

    if (req.method === 'GET' && path === '/api/context') {
      const ctx = await getContext({ force: url.searchParams.get('fresh') === '1' });
      return sendJson(res, 200, ctx);
    }

    if (req.method === 'GET' && path === '/api/network') {
      const agents = await getSnapshots({ force: url.searchParams.get('fresh') === '1' });
      const includeIdle = url.searchParams.get('all') === '1';
      return sendJson(res, 200, buildNetwork(agents, { includeIdle }));
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { error: 'Method not allowed' });
    }

    const name = path === '/' ? 'index.html' : path.replace(/^\/+/, '');
    if (name.includes('..') || name.includes('\\')) {
      return sendJson(res, 400, { error: 'Bad path' });
    }
    return await serveStatic(res, name);
  } catch (error) {
    sendJson(res, 500, { error: error.message || String(error) });
  }
}

export function startServer(listenPort = port, listenHost = host) {
  const server = createServer((req, res) => {
    handleRequest(req, res);
  });
  return new Promise((resolve) => {
    server.listen(listenPort, listenHost, () => {
      console.log(`WorkerLab dashboard: http://${listenHost}:${listenPort}`);
      resolve(server);
    });
  });
}

function isMainModule() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return resolve(fileURLToPath(import.meta.url)) === resolve(entry);
  } catch {
    try {
      return import.meta.url === pathToFileURL(entry).href;
    } catch {
      return false;
    }
  }
}

if (isMainModule()) {
  startServer().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
