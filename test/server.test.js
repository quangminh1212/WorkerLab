import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  ACTIVE_PHASES,
  isRunning,
  toWorkflow,
  buildWorkflows,
  buildSummary,
} from '../server.js';

test('dashboard assets exist and wire API routes', async () => {
  const [html, js, css] = await Promise.all([
    readFile(new URL('../public/index.html', import.meta.url), 'utf8'),
    readFile(new URL('../public/app.js', import.meta.url), 'utf8'),
    readFile(new URL('../public/style.css', import.meta.url), 'utf8'),
  ]);
  assert.match(html, /WorkerLab/);
  assert.match(html, /data-filter="working"/);
  assert.match(js, /api\/summary/);
  assert.match(js, /api\/agents/);
  assert.match(css, /data-theme="light"/);
  assert.match(css, /--radius-md/);
});

test('ACTIVE_PHASES covers dashboard vocabulary', () => {
  for (const p of ['thinking', 'tool_running', 'waiting_model', 'running', 'responding']) {
    assert.equal(ACTIVE_PHASES.has(p), true, p);
  }
  assert.equal(ACTIVE_PHASES.has('idle'), false);
});

test('isRunning requires alive + active phase + fresh updated_at', () => {
  const now = Date.parse('2026-07-25T12:00:00.000Z');
  assert.equal(
    isRunning({ alive: true, phase: 'tool_running', updated_at: '2026-07-25T11:59:30.000Z' }, now),
    true,
  );
  assert.equal(
    isRunning({ alive: true, phase: 'idle', updated_at: '2026-07-25T11:59:30.000Z' }, now),
    false,
  );
  assert.equal(
    isRunning({ alive: false, phase: 'running', updated_at: '2026-07-25T11:59:30.000Z' }, now),
    false,
  );
  assert.equal(
    isRunning({ alive: true, phase: 'responding', updated_at: '2026-07-25T11:50:00.000Z' }, now),
    false,
  );
  assert.equal(
    isRunning({ alive: true, phase: 'running' }, now),
    true,
  );
});

test('toWorkflow and buildWorkflows shape', () => {
  const agents = [
    {
      agent: 'grok',
      label: 'Grok CLI',
      alive: true,
      phase: 'tool_running',
      session_id: 's1',
      current_tools: ['read_file'],
      recent_tools: ['todo_write'],
      last_action: 'tool_call: read_file',
      title: 'demo',
      updated_at: new Date().toISOString(),
      pids: [123],
    },
    {
      agent: 'hermes',
      label: 'Hermes',
      alive: true,
      phase: 'idle',
      session_id: 's2',
      recent_tools: ['terminal'],
      updated_at: new Date().toISOString(),
    },
  ];
  const wf = toWorkflow(agents[0]);
  assert.equal(wf.id, 's1');
  assert.equal(wf.agent, 'Grok CLI');
  assert.deepEqual(wf.tools, ['read_file']);
  const flows = buildWorkflows(agents);
  assert.equal(flows.length, 1);
  assert.equal(flows[0].id, 's1');
});

test('buildSummary counts agents and tools', () => {
  const agents = [
    { agent: 'grok', alive: true, phase: 'responding', current_tools: ['a'], recent_tools: ['b'], updated_at: new Date().toISOString() },
    { agent: 'grok', alive: true, phase: 'idle', recent_tools: ['b', 'c'] },
    { agent: 'hermes', alive: false, phase: 'idle', recent_tools: [] },
  ];
  const summary = buildSummary(agents);
  assert.equal(summary.agentsDetected, 2);
  assert.equal(summary.sessionsOpen, 2);
  assert.equal(summary.working, 1);
  assert.equal(summary.toolsRecent, 3);
  assert.equal(summary.totalViews, 3);
});
