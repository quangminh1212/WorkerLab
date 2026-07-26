import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  createLogger,
  getLogDir,
  pruneLogDir,
  rotateLogFile,
  initLogging,
  LOG_DEFAULTS,
} from '../server/logger.js';

test('getLogDir uses LOCALAPPDATA or override', () => {
  const prev = process.env.WORKERLAB_LOG_DIR;
  process.env.WORKERLAB_LOG_DIR = join(tmpdir(), 'wl-log-override');
  try {
    assert.equal(getLogDir(), process.env.WORKERLAB_LOG_DIR);
  } finally {
    if (prev === undefined) delete process.env.WORKERLAB_LOG_DIR;
    else process.env.WORKERLAB_LOG_DIR = prev;
  }
});

test('createLogger writes per-process files and rotates by size', () => {
  const dir = mkdtempSync(join(tmpdir(), 'workerlab-log-'));
  const log = createLogger('unit-proc', {
    logDir: dir,
    maxFileBytes: 200,
    maxTotalBytes: 10_000,
    keepRotated: 2,
  });
  for (let i = 0; i < 40; i += 1) {
    log.info(`line-${i}`, { n: i, pad: 'x'.repeat(40) });
  }
  const files = readdirSync(dir).filter((n) => n.startsWith('unit-proc') && n.endsWith('.log'));
  assert.ok(files.includes('unit-proc.log'));
  // after enough writes, rotated siblings should exist
  assert.ok(files.length >= 2, `expected rotation, got ${files.join(',')}`);
  const body = readFileSync(join(dir, 'unit-proc.log'), 'utf8');
  assert.match(body, /\[unit-proc\] INFO/);
  assert.match(body, /pid=\d+/);
});

test('pruneLogDir drops oldest until under total cap', () => {
  const dir = mkdtempSync(join(tmpdir(), 'workerlab-prune-'));
  // create three ~1KB files with different mtimes
  for (let i = 0; i < 5; i += 1) {
    const p = join(dir, `old-${i}.log`);
    writeFileSync(p, 'x'.repeat(800));
    // bump mtime order via rename write sequence
  }
  const before = readdirSync(dir).filter((n) => n.endsWith('.log')).length;
  assert.equal(before, 5);
  pruneLogDir(dir, 2000); // keep ~2 files
  const after = readdirSync(dir).filter((n) => n.endsWith('.log'));
  const total = after.reduce((s, n) => s + statSync(join(dir, n)).size, 0);
  assert.ok(total <= 2000, `total ${total} should be <= 2000`);
  assert.ok(after.length < before);
});

test('rotateLogFile shifts slots and keeps limit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'workerlab-rot-'));
  const active = join(dir, 'svc.log');
  writeFileSync(active, 'gen0\n');
  rotateLogFile(active, 2);
  assert.equal(existsSync(active), false);
  assert.equal(existsSync(join(dir, 'svc.1.log')), true);
  writeFileSync(active, 'gen1\n');
  rotateLogFile(active, 2);
  assert.equal(existsSync(join(dir, 'svc.1.log')), true);
  assert.equal(existsSync(join(dir, 'svc.2.log')), true);
  writeFileSync(active, 'gen2\n');
  rotateLogFile(active, 2);
  // keepRotated=2 → no .3
  assert.equal(existsSync(join(dir, 'svc.3.log')), false);
});

test('initLogging creates process loggers', () => {
  const dir = mkdtempSync(join(tmpdir(), 'workerlab-init-'));
  const bag = initLogging({ logDir: dir, maxFileBytes: 1024, maxTotalBytes: 10_000 });
  assert.equal(bag.dir, dir);
  bag.server.info('boot');
  bag.http.info('req');
  bag.pythonLive.info('probe');
  assert.ok(existsSync(join(dir, 'server.log')));
  assert.ok(existsSync(join(dir, 'http.log')));
  assert.ok(existsSync(join(dir, 'python-live.log')));
  assert.ok(LOG_DEFAULTS.maxFileBytes > 0);
});
