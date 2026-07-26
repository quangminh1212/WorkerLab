/**
 * WorkerLab local process logger.
 * - Dir: %LOCALAPPDATA%\WorkerLab\logs\ (Windows) or ~/.local/state/WorkerLab/logs
 * - One file per process name: server.log, http.log, python-live.log, …
 * - Per-file rotate when size ≥ maxFileBytes; drop oldest rotated beyond keepRotated
 * - Total dir cap: delete oldest files until under maxTotalBytes
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const DEFAULT_MAX_FILE = 5 * 1024 * 1024; // 5 MiB per active log
const DEFAULT_MAX_TOTAL = 50 * 1024 * 1024; // 50 MiB whole logs dir
const DEFAULT_KEEP_ROTATED = 3;

function envInt(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(raw)) return fallback;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}

export function getLogDir() {
  if (process.env.WORKERLAB_LOG_DIR) return process.env.WORKERLAB_LOG_DIR;
  const base = process.env.LOCALAPPDATA
    || process.env.XDG_STATE_HOME
    || join(homedir(), '.local', 'state');
  return join(base, 'WorkerLab', 'logs');
}

function safeName(processName) {
  const s = String(processName || 'app').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return s.slice(0, 48) || 'app';
}

function ensureDir(dir) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

function fileSize(path) {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}

function listLogFiles(dir) {
  try {
    return readdirSync(dir)
      .filter((n) => n.endsWith('.log'))
      .map((name) => {
        const path = join(dir, name);
        let st;
        try {
          st = statSync(path);
        } catch {
          return null;
        }
        return { name, path, size: st.size, mtimeMs: st.mtimeMs };
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** Delete oldest log files until total size ≤ maxTotalBytes. */
export function pruneLogDir(dir, maxTotalBytes = DEFAULT_MAX_TOTAL) {
  ensureDir(dir);
  const files = listLogFiles(dir).sort((a, b) => a.mtimeMs - b.mtimeMs);
  let total = files.reduce((s, f) => s + f.size, 0);
  for (const f of files) {
    if (total <= maxTotalBytes) break;
    try {
      unlinkSync(f.path);
      total -= f.size;
    } catch {
      /* ignore */
    }
  }
  return total;
}

/**
 * Rotate active log: name.log → name.1.log → … → delete beyond keepRotated.
 */
export function rotateLogFile(activePath, keepRotated = DEFAULT_KEEP_ROTATED) {
  if (!existsSync(activePath)) return;
  const base = activePath.replace(/\.log$/i, '');
  // drop oldest
  const drop = `${base}.${keepRotated}.log`;
  if (existsSync(drop)) {
    try { unlinkSync(drop); } catch { /* ignore */ }
  }
  for (let i = keepRotated - 1; i >= 1; i -= 1) {
    const from = `${base}.${i}.log`;
    const to = `${base}.${i + 1}.log`;
    if (existsSync(from)) {
      try { renameSync(from, to); } catch { /* ignore */ }
    }
  }
  try {
    renameSync(activePath, `${base}.1.log`);
  } catch {
    /* ignore */
  }
}

function formatLine(level, processName, message, meta) {
  const ts = new Date().toISOString();
  const pid = process.pid;
  let extra = '';
  if (meta !== undefined && meta !== null) {
    try {
      extra = ` ${typeof meta === 'string' ? meta : JSON.stringify(meta)}`;
    } catch {
      extra = ` ${String(meta)}`;
    }
  }
  const msg = String(message ?? '').replace(/\r?\n/g, ' ');
  return `${ts} pid=${pid} [${processName}] ${level} ${msg}${extra}\n`;
}

const writers = new Map();

/**
 * @param {string} processName e.g. server | http | python-live | python-context | error
 * @param {{ maxFileBytes?: number, maxTotalBytes?: number, keepRotated?: number, logDir?: string }} [opts]
 */
export function createLogger(processName, opts = {}) {
  const name = safeName(processName);
  const logDir = opts.logDir || getLogDir();
  const maxFileBytes = opts.maxFileBytes ?? envInt('WORKERLAB_LOG_MAX_FILE', DEFAULT_MAX_FILE);
  const maxTotalBytes = opts.maxTotalBytes ?? envInt('WORKERLAB_LOG_MAX_TOTAL', DEFAULT_MAX_TOTAL);
  const keepRotated = opts.keepRotated ?? envInt('WORKERLAB_LOG_KEEP', DEFAULT_KEEP_ROTATED);
  ensureDir(logDir);
  const activePath = join(logDir, `${name}.log`);

  const write = (level, message, meta) => {
    try {
      ensureDir(logDir);
      if (fileSize(activePath) >= maxFileBytes) {
        rotateLogFile(activePath, keepRotated);
      }
      appendFileSync(activePath, formatLine(level, name, message, meta), 'utf8');
      // occasional total prune (cheap check every write if over soft threshold)
      const files = listLogFiles(logDir);
      const total = files.reduce((s, f) => s + f.size, 0);
      if (total > maxTotalBytes) pruneLogDir(logDir, maxTotalBytes);
    } catch {
      // never throw from logger
    }
  };

  const api = {
    processName: name,
    path: activePath,
    dir: logDir,
    info: (message, meta) => write('INFO', message, meta),
    warn: (message, meta) => write('WARN', message, meta),
    error: (message, meta) => write('ERROR', message, meta),
    debug: (message, meta) => {
      if (process.env.WORKERLAB_LOG_DEBUG === '1') write('DEBUG', message, meta);
    },
    child: (suffix) => createLogger(`${name}-${safeName(suffix)}`, opts),
  };
  writers.set(name, api);
  return api;
}

/** Bootstrap root logger + write a marker line. */
export function initLogging(opts = {}) {
  const dir = opts.logDir || getLogDir();
  ensureDir(dir);
  pruneLogDir(dir, opts.maxTotalBytes ?? envInt('WORKERLAB_LOG_MAX_TOTAL', DEFAULT_MAX_TOTAL));
  const server = createLogger('server', { ...opts, logDir: dir });
  const http = createLogger('http', { ...opts, logDir: dir });
  const error = createLogger('error', { ...opts, logDir: dir });
  const pythonLive = createLogger('python-live', { ...opts, logDir: dir });
  const pythonContext = createLogger('python-context', { ...opts, logDir: dir });
  server.info('logging initialized', {
    dir,
    maxFileBytes: opts.maxFileBytes ?? envInt('WORKERLAB_LOG_MAX_FILE', DEFAULT_MAX_FILE),
    maxTotalBytes: opts.maxTotalBytes ?? envInt('WORKERLAB_LOG_MAX_TOTAL', DEFAULT_MAX_TOTAL),
    keepRotated: opts.keepRotated ?? envInt('WORKERLAB_LOG_KEEP', DEFAULT_KEEP_ROTATED),
    pid: process.pid,
    node: process.version,
  });
  // small README for humans
  try {
    const readme = join(dir, 'README.txt');
    if (!existsSync(readme)) {
      writeFileSync(
        readme,
        [
          'WorkerLab process logs',
          '',
          'Files:',
          '  server.log          - dashboard process lifecycle',
          '  http.log            - HTTP requests',
          '  python-live.log     - python -m workerlab live',
          '  python-context.log  - python -m workerlab context',
          '  error.log           - errors / uncaught',
          '',
          'Rotation: each file rotates at WORKERLAB_LOG_MAX_FILE (default 5MB).',
          'Directory pruned at WORKERLAB_LOG_MAX_TOTAL (default 50MB).',
          '',
        ].join('\n'),
        'utf8',
      );
    }
  } catch {
    /* ignore */
  }
  return { dir, server, http, error, pythonLive, pythonContext };
}

export const LOG_DEFAULTS = {
  maxFileBytes: DEFAULT_MAX_FILE,
  maxTotalBytes: DEFAULT_MAX_TOTAL,
  keepRotated: DEFAULT_KEEP_ROTATED,
};
