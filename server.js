/**
 * WorkerLab local dashboard server.
 * Serves static UI + JSON APIs backed by `python -m workerlab live --json`.
 * No npm dependencies — Node 20+ only.
 */
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve, relative, isAbsolute, extname, basename } from 'node:path';
import { homedir } from 'node:os';
import { initLogging, getLogDir } from './server/logger.js';

const exec = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));

/** Per-process loggers under %LOCALAPPDATA%\WorkerLab\logs */
const logs = initLogging();
const log = logs.server;
const logHttp = logs.http;
const logErr = logs.error;
const logLive = logs.pythonLive;
const logCtx = logs.pythonContext;

function integerEnv(name, fallback, { min, max }) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(raw)) throw new Error(`${name} must be an integer from ${min} to ${max}`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max}`);
  }
  return value;
}

export function assertLoopbackHost(value) {
  if (!['127.0.0.1', '::1', 'localhost'].includes(value)) {
    throw new Error('HOST must be localhost, 127.0.0.1, or ::1');
  }
  return value;
}

const host = assertLoopbackHost(process.env.HOST || '127.0.0.1');
const port = integerEnv('PORT', 4173, { min: 1, max: 65535 });
const pythonBin = process.env.WORKERLAB_PYTHON || 'python';
const cacheTtlMs = integerEnv('WORKERLAB_CACHE_MS', 1500, { min: 0, max: 60_000 });
const contextCacheTtlMs = integerEnv('WORKERLAB_CONTEXT_CACHE_MS', 8000, { min: 0, max: 300_000 });
const publicDir = join(__dirname, 'public');
const MAX_TIMELINE_LIMIT = 500;

const SECURITY_HEADERS = {
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};

const PRIVATE_KEYS = new Set(['thinking', 'content', 'excerpt', 'cwd', 'home', 'homedir']);
export function sanitizeForApi(value) {
  if (Array.isArray(value)) return value.map(sanitizeForApi);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key,
    PRIVATE_KEYS.has(key.toLowerCase()) ? '[redacted]' : sanitizeForApi(item),
  ]));
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const STATIC_OK = new Set(['.html', '.css', '.js', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.ico', '.map']);
/** @param {string} name path relative to public/ */
function isStaticAllowed(name) {
  if (!name || name.includes('..') || name.includes('\\') || name.startsWith('/')) return false;
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.')) : '';
  return STATIC_OK.has(ext);
}


// Domain layer (pure) — import for local use + re-export for tests
import {
  ACTIVE_PHASES,
  MAX_ACTIVITY_AGE_MS,
  isRunning,
  cleanConnectionsForNet,
  toWorkflow,
  buildToolTimeline,
  buildNetwork,
  enrichNetworkWithContext,
  buildWorkflows,
  buildSummary,
} from './server/domain.js';

export {
  ACTIVE_PHASES,
  MAX_ACTIVITY_AGE_MS,
  isRunning,
  cleanConnectionsForNet,
  toWorkflow,
  buildToolTimeline,
  buildNetwork,
  enrichNetworkWithContext,
  buildWorkflows,
  buildSummary,
};

/** @type {{ at: number, data: any, error: any, inflight: Promise<any>|null }} */
let cache = { at: 0, data: null, error: null, inflight: null };
/** @type {{ at: number, data: any, error: any, inflight: Promise<any>|null }} */
let contextCache = { at: 0, data: null, error: null, inflight: null };

export function clearSnapshotCache() {
  cache = { at: 0, data: null, error: null, inflight: null };
  contextCache = { at: 0, data: null, error: null, inflight: null };
}

async function runContextJson() {
  const t0 = Date.now();
  logCtx.info('spawn', { cmd: pythonBin, args: ['-m', 'workerlab', 'context', '--json'] });
  try {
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
    if (stderr?.trim()) logCtx.warn('stderr', { text: String(stderr).slice(0, 2000) });
    const text = String(stdout || '').trim();
    if (!text) throw new Error(stderr?.trim() || 'workerlab context returned empty');
    const start = text.indexOf('{');
    const payload = start >= 0 ? text.slice(start) : text;
    const data = JSON.parse(payload);
    if (!data || typeof data !== 'object') throw new Error('context json not an object');
    logCtx.info('ok', { ms: Date.now() - t0, bytes: Buffer.byteLength(text) });
    return data;
  } catch (err) {
    logCtx.error('fail', { ms: Date.now() - t0, message: err?.message || String(err) });
    logErr.error('python-context', { message: err?.message || String(err) });
    throw err;
  }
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
  const t0 = Date.now();
  logLive.info('spawn', { cmd: pythonBin, args: ['-m', 'workerlab', 'live', '--json'] });
  try {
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
    if (stderr?.trim()) logLive.warn('stderr', { text: String(stderr).slice(0, 2000) });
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
    logLive.info('ok', { ms: Date.now() - t0, agents: data.length, bytes: Buffer.byteLength(text) });
    return data;
  } catch (err) {
    logLive.error('fail', { ms: Date.now() - t0, message: err?.message || String(err) });
    logErr.error('python-live', { message: err?.message || String(err) });
    throw err;
  }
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
  const payload = JSON.stringify(sanitizeForApi(body));
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

/** Max preview size for local rule/skill files shown in map detail. */
export const MAX_LOCAL_FILE_BYTES = 96 * 1024;
const LOCAL_FILE_EXTS = new Set([
  '.md', '.markdown', '.txt', '.json', '.yaml', '.yml', '.toml', '.ini', '.cfg', '.rhai',
]);
const DIR_FALLBACK_NAMES = ['SKILL.md', 'skill.md', 'README.md', 'readme.md', 'AGENTS.md', 'rule.md'];

function pathUnderRoot(fileAbs, rootAbs) {
  // Windows: compare case-insensitively so C:\Users\.. matches c:\users\..
  const file = process.platform === 'win32' ? resolve(fileAbs).toLowerCase() : resolve(fileAbs);
  const root = process.platform === 'win32' ? resolve(rootAbs).toLowerCase() : resolve(rootAbs);
  if (file === root) return true;
  const rel = relative(root, file);
  return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel);
}

/** Fixed roots for local agent config (loopback dashboard only). */
export function localFileRoots() {
  const home = homedir();
  const roots = [
    join(home, '.grok'),
    join(home, '.agent'),
    join(home, 'AppData', 'Local', 'hermes'),
    process.env.HERMES_HOME,
    process.env.GROK_HOME,
    process.env.WORKERLAB_FILE_ROOT,
  ].filter(Boolean);
  return [...new Set(roots.map((p) => resolve(p)))];
}

function collectPathsFromContext(ctx, out = new Set()) {
  if (!ctx || typeof ctx !== 'object') return out;
  if (Array.isArray(ctx)) {
    for (const item of ctx) collectPathsFromContext(item, out);
    return out;
  }
  if (typeof ctx.path === 'string' && ctx.path) out.add(resolve(ctx.path));
  for (const v of Object.values(ctx)) {
    if (v && typeof v === 'object') collectPathsFromContext(v, out);
  }
  return out;
}

export function isLocalFileAllowed(absPath, contextPaths = null) {
  const abs = resolve(absPath);
  for (const root of localFileRoots()) {
    if (abs === root || pathUnderRoot(abs, root)) return true;
  }
  if (contextPaths) {
    for (const p of contextPaths) {
      if (abs === p || pathUnderRoot(abs, p) || pathUnderRoot(p, abs)) return true;
    }
  }
  return false;
}

/**
 * Read a local text config file (or skill dir → SKILL.md) for map detail preview.
 * @param {string} rawPath
 * @param {{ context?: object|null }} [opts]
 * @returns {Promise<{ name: string, path: string, bytes: number, truncated: boolean, text: string }>}
 */
export async function readLocalFilePreview(rawPath, { context = null } = {}) {
  if (!rawPath || typeof rawPath !== 'string') {
    const err = new Error('path required');
    err.status = 400;
    throw err;
  }
  if (rawPath.includes('\0') || rawPath.length > 1024) {
    const err = new Error('Invalid path');
    err.status = 400;
    throw err;
  }
  let abs = resolve(rawPath);
  const ctxPaths = context ? collectPathsFromContext(context) : null;
  if (!isLocalFileAllowed(abs, ctxPaths)) {
    const err = new Error('Path not allowed');
    err.status = 403;
    throw err;
  }

  let st;
  try {
    st = await stat(abs);
  } catch {
    const err = new Error('File not found');
    err.status = 404;
    throw err;
  }

  if (st.isDirectory()) {
    let found = null;
    for (const name of DIR_FALLBACK_NAMES) {
      const cand = join(abs, name);
      try {
        const cs = await stat(cand);
        if (cs.isFile()) {
          found = { abs: cand, st: cs };
          break;
        }
      } catch {
        /* try next */
      }
    }
    if (!found) {
      const err = new Error('No readable file in directory');
      err.status = 404;
      throw err;
    }
    abs = found.abs;
    st = found.st;
    if (!isLocalFileAllowed(abs, ctxPaths)) {
      const err = new Error('Path not allowed');
      err.status = 403;
      throw err;
    }
  }

  const ext = extname(abs).toLowerCase();
  if (!LOCAL_FILE_EXTS.has(ext)) {
    const err = new Error('Unsupported file type');
    err.status = 415;
    throw err;
  }

  const buf = await readFile(abs);
  const truncated = buf.length > MAX_LOCAL_FILE_BYTES;
  const slice = truncated ? buf.subarray(0, MAX_LOCAL_FILE_BYTES) : buf;
  if (slice.includes(0)) {
    const err = new Error('Binary file');
    err.status = 415;
    throw err;
  }
  // Use key "text" (not "content") — sanitizeForApi redacts content
  return {
    name: basename(abs),
    path: abs,
    bytes: st.size,
    truncated,
    text: slice.toString('utf8').replace(/^\uFEFF/, ''),
  };
}

async function serveStatic(res, name) {
  if (!isStaticAllowed(name)) {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.')) : '';
  const filePath = join(publicDir, name);
  // prevent escape from publicDir
  if (!resolve(filePath).startsWith(resolve(publicDir))) {
    sendJson(res, 400, { error: 'Bad path' });
    return;
  }
  let data;
  try {
    data = await readFile(filePath);
  } catch {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'content-type': MIME[ext] || 'application/octet-stream',
    // Always revalidate UI assets so map/module tweaks show without stale cache
    'cache-control': 'no-store, max-age=0, must-revalidate',
    'content-length': data.length,
  });
  res.end(data);
}

export async function handleRequest(req, res) {
  const t0 = Date.now();
  let statusForLog = 500;
  const originalWriteHead = res.writeHead.bind(res);
  res.writeHead = (code, ...rest) => {
    statusForLog = Number(code) || statusForLog;
    return originalWriteHead(code, ...rest);
  };
  const done = () => {
    try {
      const url = req.url || '/';
      const pathOnly = String(url).split('?')[0];
      // skip noisy static poll spam at debug level only
      const isStatic = !pathOnly.startsWith('/api/');
      if (isStatic && statusForLog < 400) {
        logHttp.debug('req', { method: req.method, path: pathOnly, status: statusForLog, ms: Date.now() - t0 });
      } else {
        logHttp.info('req', { method: req.method, path: pathOnly, status: statusForLog, ms: Date.now() - t0 });
      }
    } catch {
      /* ignore */
    }
  };
  if (typeof res.on === 'function') {
    res.on('finish', done);
    res.on('close', done);
  }

  try {
    const url = new URL(req.url || '/', 'http://localhost');
    const path = url.pathname;

    if (req.method === 'GET' && path === '/api/health') {
      let pythonOk = false;
      let agentViews = 0;

      try {
        const snaps = await getSnapshots();
        pythonOk = true;
        agentViews = snaps.length;
      } catch (err) {
        log.warn('health python unavailable', { message: err?.message || String(err) });
      }
      return sendJson(res, pythonOk ? 200 : 503, {
        ok: pythonOk,
        service: 'workerlab-dashboard',
        version: '0.4.3',
        python: pythonOk,
        agentViews,
        cacheAgeMs: cache.data ? Date.now() - cache.at : null,
        error: pythonOk ? null : 'Upstream unavailable',
        logDir: getLogDir(),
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
      const force = url.searchParams.get('fresh') === '1';
      const agents = await getSnapshots({ force });
      const workflows = buildWorkflows(agents);
      const includeIdle = url.searchParams.get('all') === '1';
      let network = buildNetwork(agents, { includeIdle });
      try {
        const ctx = await getContext({ force });
        network = enrichNetworkWithContext(network, ctx);
      } catch {
        /* context optional — keep live network */
      }
      return sendJson(res, 200, {
        summary: buildSummary(agents, workflows),
        workflows,
        network,
        timeline: buildToolTimeline(agents, 80),
      });
    }

    if (req.method === 'GET' && path === '/api/timeline') {
      const agents = await getSnapshots({ force: url.searchParams.get('fresh') === '1' });
      const requested = url.searchParams.get('limit');
      const lim = requested && /^\d+$/.test(requested) ? Number(requested) : 80;
      return sendJson(res, 200, buildToolTimeline(agents, Math.min(Math.max(lim, 1), MAX_TIMELINE_LIMIT)));
    }

    if (req.method === 'GET' && path === '/api/context') {
      const ctx = await getContext({ force: url.searchParams.get('fresh') === '1' });
      return sendJson(res, 200, ctx);
    }

    if (req.method === 'GET' && path === '/api/network') {
      const force = url.searchParams.get('fresh') === '1';
      const agents = await getSnapshots({ force });
      const includeIdle = url.searchParams.get('all') === '1';
      let network = buildNetwork(agents, { includeIdle });
      try {
        const ctx = await getContext({ force });
        network = enrichNetworkWithContext(network, ctx);
      } catch {
        /* optional */
      }
      return sendJson(res, 200, network);
    }

    // Local rule/skill file preview for map detail (loopback + allowlist only)
    if (req.method === 'GET' && path === '/api/local-file') {
      const filePath = url.searchParams.get('path') || '';
      let context = null;
      try {
        context = await getContext({ force: false });
      } catch {
        /* roots still apply without context */
      }
      try {
        const preview = await readLocalFilePreview(filePath, { context });
        return sendJson(res, 200, preview);
      } catch (err) {
        const status = Number(err?.status) || 500;
        return sendJson(res, status, { error: err?.message || 'Read failed' });
      }
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { error: 'Method not allowed' });
    }

    const name = path === '/' ? 'index.html' : path.replace(/^\/+/, '');
    if (name.includes('..') || name.includes('\\')) {
      return sendJson(res, 400, { error: 'Bad path' });
    }
    return await serveStatic(res, name);
  } catch (err) {
    logErr.error('handleRequest', { message: err?.message || String(err), stack: err?.stack });
    sendJson(res, 500, { error: 'Internal server error' });
  }
}

export function startServer(listenPort = port, listenHost = host) {
  assertLoopbackHost(listenHost);
  const server = createServer((req, res) => {
    handleRequest(req, res);
  });
  return new Promise((resolve, reject) => {
    server.on('error', (err) => {
      logErr.error('server listen error', { message: err?.message || String(err) });
      reject(err);
    });
    server.listen(listenPort, listenHost, () => {
      const url = `http://${listenHost}:${listenPort}`;
      log.info('listening', { url, logDir: getLogDir(), pid: process.pid });
      console.log(`WorkerLab dashboard: ${url}`);
      console.log(`WorkerLab logs: ${getLogDir()}`);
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
  // Keep dashboard alive: log fatal errors but do not hard-exit the process
  // (exit killed headless service → browser got HTML without CSS/JS = "unstyled" UI).
  process.on('uncaughtException', (err) => {
    logErr.error('uncaughtException', { message: err?.message || String(err), stack: err?.stack });
    console.error(err);
  });
  process.on('unhandledRejection', (reason) => {
    logErr.error('unhandledRejection', {
      message: reason instanceof Error ? reason.message : String(reason),
      stack: reason instanceof Error ? reason.stack : undefined,
    });
  });
  startServer().catch((err) => {
    logErr.error('startServer failed', { message: err?.message || String(err) });
    console.error(err);
    process.exit(1);
  });
}
