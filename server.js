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
const publicDir = join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const STATIC_FILES = new Set(['index.html', 'app.js', 'style.css']);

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
export function toWorkflow(a) {
  const tools = Array.isArray(a.current_tools) && a.current_tools.length
    ? a.current_tools
    : Array.isArray(a.recent_tools)
      ? a.recent_tools
      : [];
  return {
    id: a.session_id || `${a.agent}-${(a.pids || []).join('-') || '0'}`,
    agent: a.label || a.agent || 'unknown',
    agentId: a.agent || null,
    title: a.title || a.cwd || 'Phiên đang chạy',
    status: a.phase || 'unknown',
    tools,
    action: a.last_action || a.thinking || a.detail || '',
    thinking: a.thinking || null,
    cwd: a.cwd || null,
    model: a.model || null,
    pids: Array.isArray(a.pids) ? a.pids : [],
    updatedAt: a.updated_at || null,
    alive: Boolean(a.alive),
    source: a.source || null,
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
    working: flows.length,
    toolsRecent: tools.size,
    totalViews: list.length,
    updatedAt: new Date().toISOString(),
  };
}

// --- snapshot cache -------------------------------------------------------

let cache = { at: 0, data: null, error: null, inflight: null };

export function clearSnapshotCache() {
  cache = { at: 0, data: null, error: null, inflight: null };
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
        version: '0.4.0',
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
      return sendJson(res, 200, {
        summary: buildSummary(agents, workflows),
        workflows,
      });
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
