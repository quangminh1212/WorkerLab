#!/usr/bin/env node
/**
 * WorkerLab dashboard CLI (local npm package).
 *
 *   workerlab-dash start [--headless] [--port 4173] [--open]
 *   workerlab-dash stop
 *   workerlab-dash status
 *   workerlab-dash install     # npm link + Windows logon auto-start
 *   workerlab-dash uninstall
 *   workerlab-dash logs
 */
import { spawn, execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  unlinkSync,
  openSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { createConnection } from 'node:net';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const SERVER_JS = join(ROOT, 'server.js');
const TASK_NAME = 'WorkerLabDashboard';
const STATE_DIR = process.env.LOCALAPPDATA
  ? join(process.env.LOCALAPPDATA, 'WorkerLab')
  : join(homedir(), '.local', 'state', 'WorkerLab');
const PID_FILE = join(STATE_DIR, 'dashboard.pid');
const DEFAULT_PORT = Number(process.env.PORT || 4173);
const DEFAULT_HOST = process.env.HOST || '127.0.0.1';

function ensureStateDir() {
  if (!existsSync(STATE_DIR)) mkdirSync(STATE_DIR, { recursive: true });
}

function logDir() {
  return process.env.WORKERLAB_LOG_DIR
    || (process.env.LOCALAPPDATA
      ? join(process.env.LOCALAPPDATA, 'WorkerLab', 'logs')
      : join(homedir(), '.local', 'state', 'WorkerLab', 'logs'));
}

function readPid() {
  try {
    if (!existsSync(PID_FILE)) return null;
    const n = Number(String(readFileSync(PID_FILE, 'utf8')).trim());
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

function writePid(pid) {
  ensureStateDir();
  writeFileSync(PID_FILE, String(pid), 'utf8');
}

function clearPid() {
  try {
    if (existsSync(PID_FILE)) unlinkSync(PID_FILE);
  } catch {
    /* ignore */
  }
}

function isPidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM = process exists but access denied (still running)
    return err && err.code === 'EPERM';
  }
}

/** Escape single-quoted PowerShell string literals. */
function psQuote(s) {
  return `'${String(s).replace(/'/g, "''")}'`;
}

/**
 * Windows: Start-Process breaks away from Job Objects so the dashboard
 * survives after the CLI / shell that launched it exits.
 */
function spawnDetachedWindows({ port, host, headless }) {
  const node = process.execPath;
  const ps = [
    `$env:HOST=${psQuote(host)}`,
    `$env:PORT=${psQuote(String(port))}`,
    `$env:WORKERLAB_HEADLESS=${psQuote(headless ? '1' : '0')}`,
    `$p = Start-Process -FilePath ${psQuote(node)} -ArgumentList ${psQuote(SERVER_JS)} -WorkingDirectory ${psQuote(ROOT)} -WindowStyle Hidden -PassThru`,
    `Write-Output $p.Id`,
  ].join('; ');
  const out = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps],
    { encoding: 'utf8', windowsHide: true },
  );
  const pid = Number(String(out).trim().split(/\r?\n/).filter(Boolean).pop());
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    throw new Error(`Start-Process failed to return pid: ${JSON.stringify(out)}`);
  }
  return pid;
}

function spawnDetachedUnix({ port, host, headless, outFd, errFd }) {
  const child = spawn(process.execPath, [SERVER_JS], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', outFd, errFd],
    env: {
      ...process.env,
      HOST: host,
      PORT: String(port),
      WORKERLAB_HEADLESS: headless ? '1' : '0',
    },
  });
  child.unref();
  return child.pid;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function portOpen(port, host = DEFAULT_HOST, timeoutMs = 800) {
  return new Promise((resolvePromise) => {
    const sock = createConnection({ port, host });
    const t = setTimeout(() => {
      sock.destroy();
      resolvePromise(false);
    }, timeoutMs);
    sock.once('connect', () => {
      clearTimeout(t);
      sock.end();
      resolvePromise(true);
    });
    sock.once('error', () => {
      clearTimeout(t);
      resolvePromise(false);
    });
  });
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const cmd = args[0] || 'help';
  const flags = new Set(args.slice(1).filter((a) => a.startsWith('--') && !a.includes('=')));
  const get = (name, fallback) => {
    const i = args.indexOf(name);
    if (i >= 0 && args[i + 1] && !args[i + 1].startsWith('--')) return args[i + 1];
    return fallback;
  };
  const headless = flags.has('--headless') || process.env.WORKERLAB_HEADLESS === '1';
  const open = flags.has('--open') || (!headless && process.env.WORKERLAB_HEADLESS !== '1');
  return {
    cmd,
    headless,
    open: open && !headless,
    port: Number(get('--port', DEFAULT_PORT)) || DEFAULT_PORT,
    host: get('--host', DEFAULT_HOST),
  };
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    /* ignore */
  }
}

function ensurePythonPackage() {
  try {
    execFileSync('python', ['-c', 'import workerlab'], {
      stdio: 'ignore',
      windowsHide: true,
      cwd: ROOT,
    });
    return;
  } catch {
    /* install */
  }
  console.log('Installing workerlab Python package (editable)…');
  try {
    execFileSync('python', ['-m', 'pip', 'install', '-q', '-e', '.'], {
      stdio: 'inherit',
      windowsHide: true,
      cwd: ROOT,
    });
  } catch {
    console.warn('Warning: python workerlab not installed — live probes may fail.');
  }
}

async function cmdStatus(port, host) {
  const pid = readPid();
  const alive = isPidAlive(pid);
  const listening = await portOpen(port, host);
  console.log('WorkerLab dashboard status');
  console.log(`  root:      ${ROOT}`);
  console.log(`  url:       http://${host}:${port}`);
  console.log(`  pid file:  ${PID_FILE}${pid ? ` (pid=${pid}${alive ? ', alive' : ', stale'})` : ' (none)'}`);
  console.log(`  listening: ${listening ? 'yes' : 'no'}`);
  console.log(`  logs:      ${logDir()}`);
  return listening || alive ? 0 : 1;
}

async function cmdStop() {
  const pid = readPid();
  if (!pid) {
    console.log('No pid file — nothing to stop.');
    return 0;
  }
  if (!isPidAlive(pid)) {
    clearPid();
    console.log(`Stale pid ${pid} cleared.`);
    return 0;
  }
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else {
      process.kill(pid, 'SIGTERM');
    }
  } catch (err) {
    console.error(`Stop failed: ${err.message}`);
    return 1;
  }
  clearPid();
  console.log(`Stopped WorkerLab dashboard (pid ${pid}).`);
  return 0;
}

async function cmdStart({ headless, port, host, open }) {
  if (await portOpen(port, host)) {
    const pid = readPid();
    console.log(`Already running on http://${host}:${port}${pid ? ` (pid ${pid})` : ''}`);
    return 0;
  }
  const prev = readPid();
  if (prev && isPidAlive(prev)) {
    console.log(`Process ${prev} alive but port closed — restarting.`);
    clearPid();
  }

  ensurePythonPackage();
  ensureStateDir();
  const headlessMode = Boolean(headless || !open);
  let pid;
  try {
    if (process.platform === 'win32') {
      pid = spawnDetachedWindows({ port, host, headless: headlessMode });
    } else {
      const outLog = join(STATE_DIR, 'dashboard.out.log');
      const errLog = join(STATE_DIR, 'dashboard.err.log');
      const outFd = openSync(outLog, 'a');
      const errFd = openSync(errLog, 'a');
      pid = spawnDetachedUnix({
        port,
        host,
        headless: headlessMode,
        outFd,
        errFd,
      });
    }
  } catch (err) {
    console.error(`Start failed: ${err.message}`);
    return 1;
  }
  writePid(pid);

  console.log(`Started WorkerLab dashboard (pid ${pid})`);
  console.log(`  url:  http://${host}:${port}`);
  console.log(`  mode: ${headlessMode ? 'headless' : 'interactive'}`);
  console.log(`  logs: ${logDir()}`);

  for (let i = 0; i < 40; i += 1) {
    if (await portOpen(port, host, 400)) break;
    await sleep(200);
  }
  if (!(await portOpen(port, host))) {
    console.warn('Warning: port not open yet — check LocalAppData WorkerLab logs');
  }
  if (open && !headlessMode) openBrowser(`http://${host}:${port}`);
  return 0;
}

async function cmdInstall() {
  console.log('== WorkerLab local npm install + auto-start ==');
  console.log(`Root: ${ROOT}`);

  try {
    execFileSync('npm', ['link', '--omit=dev'], {
      cwd: ROOT,
      stdio: 'inherit',
      windowsHide: true,
      shell: process.platform === 'win32',
    });
  } catch (err) {
    console.error('npm link failed:', err.message);
    return 1;
  }

  if (process.platform === 'win32') {
    const node = process.execPath;
    const script = join(ROOT, 'bin', 'workerlab-dash.mjs');
    const tr = `"${node}" "${script}" start --headless`;
    try {
      try {
        execFileSync('schtasks', ['/Delete', '/TN', TASK_NAME, '/F'], {
          stdio: 'ignore',
          windowsHide: true,
        });
      } catch {
        /* none */
      }
      execFileSync(
        'schtasks',
        ['/Create', '/TN', TASK_NAME, '/TR', tr, '/SC', 'ONLOGON', '/RL', 'LIMITED', '/F'],
        { stdio: 'inherit', windowsHide: true },
      );
      console.log(`Scheduled task: ${TASK_NAME} (ONLOGON, headless)`);
    } catch {
      console.warn('schtasks failed — using Startup folder');
      try {
        const startup = join(
          process.env.APPDATA,
          'Microsoft',
          'Windows',
          'Start Menu',
          'Programs',
          'Startup',
        );
        mkdirSync(startup, { recursive: true });
        const bat = join(startup, 'WorkerLab-Dashboard.bat');
        // CLI uses Start-Process so dashboard survives bat exit
        writeFileSync(
          bat,
          `@echo off\r\n"${node}" "${script}" start --headless\r\n`,
          'utf8',
        );
        console.log(`Startup script: ${bat}`);
      } catch (e2) {
        console.error('Startup fallback failed:', e2.message);
      }
    }
  }

  console.log('');
  console.log('CLI: workerlab-dash start|stop|status|logs');
  return cmdStart({
    headless: true,
    port: DEFAULT_PORT,
    host: DEFAULT_HOST,
    open: false,
  });
}

async function cmdUninstall() {
  console.log('== WorkerLab uninstall auto-start ==');
  if (process.platform === 'win32') {
    try {
      execFileSync('schtasks', ['/Delete', '/TN', TASK_NAME, '/F'], {
        stdio: 'inherit',
        windowsHide: true,
      });
    } catch {
      console.log('No scheduled task (or already removed).');
    }
    try {
      const bat = join(
        process.env.APPDATA,
        'Microsoft',
        'Windows',
        'Start Menu',
        'Programs',
        'Startup',
        'WorkerLab-Dashboard.bat',
      );
      if (existsSync(bat)) unlinkSync(bat);
    } catch {
      /* ignore */
    }
  }
  try {
    execFileSync('npm', ['unlink', '-g', 'workerlab-dashboard'], {
      stdio: 'inherit',
      windowsHide: true,
      shell: process.platform === 'win32',
    });
  } catch {
    console.log('npm unlink skipped (ok if not linked).');
  }
  return cmdStop();
}

function cmdLogs() {
  const dir = logDir();
  console.log(dir);
  if (!existsSync(dir)) {
    console.log('(dir not created yet — start the dashboard once)');
    return 0;
  }
  try {
    if (process.platform === 'win32') {
      spawn('explorer', [dir], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } else {
      spawn('xdg-open', [dir], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    /* ignore */
  }
  return 0;
}

function help() {
  console.log(`WorkerLab dashboard CLI

Usage:
  workerlab-dash start [--headless] [--port 4173] [--open]
  workerlab-dash stop
  workerlab-dash status
  workerlab-dash install     # npm link + Windows auto-start (logon, headless)
  workerlab-dash uninstall
  workerlab-dash logs

Env:
  PORT / HOST / WORKERLAB_HEADLESS=1
  WORKERLAB_LOG_DIR / WORKERLAB_LOG_MAX_FILE / WORKERLAB_LOG_MAX_TOTAL
`);
  return 0;
}

async function main() {
  const opts = parseArgs(process.argv);
  switch (opts.cmd) {
    case 'start':
      return cmdStart(opts);
    case 'stop':
      return cmdStop();
    case 'status':
      return cmdStatus(opts.port, opts.host);
    case 'install':
      return cmdInstall();
    case 'uninstall':
      return cmdUninstall();
    case 'logs':
      return cmdLogs();
    case 'help':
    case '-h':
    case '--help':
      return help();
    default:
      console.error(`Unknown command: ${opts.cmd}`);
      help();
      return 1;
  }
}

process.exit(await main() ?? 0);
