import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import {
  ACTIVE_PHASES,
  isRunning,
  toWorkflow,
  buildWorkflows,
  buildSummary,
  buildNetwork,
  enrichNetworkWithContext,
  buildToolTimeline,
  assertLoopbackHost,
  sanitizeForApi,
  handleRequest,
  isLocalFileAllowed,
  readLocalFilePreview,
} from '../server.js';

function responseCapture() {
  let resolve;
  const done = new Promise((r) => { resolve = r; });
  const listeners = { finish: [], close: [] };
  return { done, res: {
    writeHead(status, headers) { this.status = status; this.headers = headers; },
    on(ev, fn) { if (listeners[ev]) listeners[ev].push(fn); },
    end(body) {
      this.body = body;
      for (const fn of listeners.finish) fn();
      for (const fn of listeners.close) fn();
      resolve(this);
    },
  } };
}

test('HTTP boundary rejects public bind and redacts private fields', () => {
  assert.equal(assertLoopbackHost('127.0.0.1'), '127.0.0.1');
  assert.equal(assertLoopbackHost('::1'), '::1');
  assert.throws(() => assertLoopbackHost('0.0.0.0'), /HOST must be localhost/);
  assert.deepEqual(sanitizeForApi({ cwd: 'C:/secret', nested: { thinking: 'token', ok: 1 } }), {
    cwd: '[redacted]', nested: { thinking: '[redacted]', ok: 1 },
  });
});

test('HTTP ignores Host, sets security headers, hides internal errors', async () => {
  const capture = responseCapture();
  await handleRequest({ method: 'GET', url: '/', headers: { host: 'evil.example' } }, capture.res);
  const served = await capture.done;
  assert.equal(served.status, 200);
  assert.equal(served.headers['x-content-type-options'], 'nosniff');
  assert.equal(served.headers['x-frame-options'], 'DENY');
  assert.match(served.headers['content-security-policy'], /default-src 'self'/);

  const broken = responseCapture();
  await handleRequest({ method: 'GET', url: 'http://[invalid', headers: {} }, broken.res);
  const failed = await broken.done;
  assert.equal(failed.status, 500);
  assert.deepEqual(JSON.parse(failed.body), { error: 'Internal server error' });
});

test('dashboard assets exist and wire API routes', async () => {
  const [html, boot, dash, css] = await Promise.all([
    readFile(new URL('../public/index.html', import.meta.url), 'utf8'),
    readFile(new URL('../public/app.js', import.meta.url), 'utf8'),
    readFile(new URL('../public/modules/asw/dashboard.js', import.meta.url), 'utf8'),
    readFile(new URL('../public/style.css', import.meta.url), 'utf8'),
  ]);
  assert.match(html, /WorkerLab/);
  assert.match(html, /images\/logos\/xlab-mark\.png|brand-logo/);
  assert.match(html, /Mạng nhện|net-svg|id="net"/);
  assert.match(html, /Lịch sử tool|id="history"/);
  assert.match(html, /mainTabs|data-tab|class="app"/);
  assert.match(html, /Hoạt động|Lịch sử tool|tab-count/);
  assert.match(html, /id="context"|data-tab="more"|tab_more|live-split/);
  // layered modules (AUTOSAR-inspired ASW/BSW/Services)
  assert.match(boot, /modules\/asw\/dashboard/);
  assert.match(dash, /api\/summary/);
  assert.match(dash, /api\/agents/);
  assert.match(dash, /api\/context/);
  assert.match(dash, /renderNetwork/);
  assert.match(dash, /renderHistory|lastTimeline/);
  assert.match(dash, /renderContext|lastContext/);
  assert.match(dash, /setTab|workerlab-tab|fpNet|refreshBusy/);
  assert.match(dash, /\.\.\/bsw\/|\.\.\/services\//);
  assert.match(dash, /api\/local-file|mountFilePreview|filePathForNode|mountSkillPick|enrichSkillInventory|openContextItemDetail/);
  assert.match(css, /data-theme="light"/);
  assert.match(css, /net-edge/);
  assert.match(css, /\.history-row|history-section|\.history\b/);
  assert.match(css, /\.context-board|ctx-chip|\.app\b|100dvh|overflow:\s*hidden/);
  assert.match(css, /net-detail-pre/);
  // no enter-fade on poll (flicker)
  assert.match(css, /No enter-fade|animation:\s*none/);
});

test('local-file preview allowlist blocks system paths and allows .grok rules', async () => {
  assert.equal(isLocalFileAllowed('C:\\Windows\\System32\\drivers\\etc\\hosts'), false);

  const blocked = responseCapture();
  await handleRequest(
    { method: 'GET', url: '/api/local-file?path=C%3A%5CWindows%5Cwin.ini', headers: {} },
    blocked.res,
  );
  const denied = await blocked.done;
  assert.equal(denied.status, 403);

  const agentsPath = join(homedir(), '.grok', 'AGENTS.md');
  try {
    const preview = await readLocalFilePreview(agentsPath);
    assert.ok(preview.text && preview.text.length > 0);
    assert.equal(preview.name, 'AGENTS.md');
    assert.equal(typeof preview.bytes, 'number');

    const ok = responseCapture();
    await handleRequest(
      { method: 'GET', url: `/api/local-file?path=${encodeURIComponent(agentsPath)}`, headers: {} },
      ok.res,
    );
    const served = await ok.done;
    assert.equal(served.status, 200);
    const body = JSON.parse(served.body);
    assert.ok(body.text && body.text.length > 0);
    // sanitize must not wipe preview body (uses "text", not "content")
    assert.notEqual(body.text, '[redacted]');
  } catch (err) {
    if (err?.status === 404) {
      // machine without ~/.grok/AGENTS.md — allowlist path still accepted as under root
      assert.equal(isLocalFileAllowed(agentsPath), true);
      return;
    }
    throw err;
  }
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

test('buildNetwork spider edges agent→model/workspace/tool', () => {
  const agents = [
    {
      agent: 'grok',
      label: 'Grok CLI',
      alive: true,
      phase: 'tool_running',
      session_id: 's1',
      model: 'grok-4.5',
      cwd: 'C:\\\\Dev\\\\WorkerLab',
      current_tools: ['read_file'],
      recent_tools: ['todo_write', 'grep', 'write', 'patch'],
      tool_history: [
        { tool: 'run_terminal_command', at: '2026-07-26T10:00:00.000Z' },
        { tool: 'search_replace', at: '2026-07-26T10:01:00.000Z' },
      ],
      pids: [42, 99, 100],
      status: 'Đang gọi read_file',
      updated_at: new Date().toISOString(),
    },
  ];
  const net = buildNetwork(agents);
  const kinds = new Set(net.nodes.map((n) => n.kind));
  const labels = net.nodes.map((n) => n.label);
  assert.equal(kinds.has('cli'), true);
  assert.equal(kinds.has('agent'), true);
  assert.equal(kinds.has('model'), true);
  assert.equal(kinds.has('workspace'), true);
  assert.equal(kinds.has('tool') || kinds.has('file'), true);
  // CLI product → agent session → satellites
  assert.ok(net.edges.some((e) => e.from === 'cli:grok' && String(e.to).startsWith('agent:')));
  assert.ok(net.edges.length >= 4);
  // Full session tools (current + recent + history), not only "đang dùng"
  assert.ok(labels.includes('todo_write'));
  assert.ok(labels.includes('grep'));
  assert.ok(labels.includes('run_terminal_command') || labels.includes('search_replace'));
  assert.ok(labels.some((l) => String(l).includes('read_file')));
  // process label short
  assert.ok(labels.some((l) => String(l).startsWith('PID')));
  const wf = toWorkflow(agents[0]);
  assert.ok(wf.connections.length >= 3);
  assert.equal(wf.statusText, 'Đang gọi read_file');
});

test('enrichNetworkWithContext adds enabled MCP and skill aggregates', () => {
  const agents = [
    {
      agent: 'grok',
      label: 'Grok CLI',
      alive: true,
      phase: 'idle',
      session_id: 's1',
      model: 'grok-4.5',
      cwd: 'C:\\\\Dev\\\\AgentLab',
      pids: [1],
      updated_at: new Date().toISOString(),
    },
  ];
  const net = buildNetwork(agents);
  const ctx = {
    grok: {
      label: 'Grok CLI',
      mcp: [
        { id: 'context7', label: 'context7', enabled: true, transport: 'http' },
        { id: 'drawio', label: 'drawio', enabled: false },
        { id: 'git', label: 'git', enabled: true, transport: 'stdio' },
      ],
      skills: [{ id: 'a' }, { id: 'b' }],
      skillsUser: [{ id: 'a' }],
      skillsBundled: [{ id: 'b' }],
      plugins: [],
      rulesGlobal: [{ id: 'AGENTS.md', label: 'AGENTS.md', path: 'C:\\\\Users\\\\me\\\\.grok\\\\AGENTS.md' }],
      rulesProject: [],
    },
    hermes: { label: 'Hermes', skills: [{ id: 'h1' }] },
    groups: [],
  };
  const rich = enrichNetworkWithContext(net, ctx);
  const kinds = new Set(rich.nodes.map((n) => n.kind));
  assert.equal(kinds.has('mcp'), true);
  assert.equal(kinds.has('skill'), true);
  assert.equal(kinds.has('rule'), true);
  // only enabled MCP
  assert.ok(rich.nodes.some((n) => n.label === 'context7'));
  assert.ok(rich.nodes.some((n) => n.label === 'git'));
  assert.equal(rich.nodes.some((n) => n.label === 'drawio'), false);
  // Skills/rules owned by agent (individual when few, or owner-labeled aggregate)
  assert.ok(rich.nodes.some((n) => n.kind === 'skill' && (n.ownerAgent === 'grok' || /skill/i.test(n.id))));
  assert.ok(rich.edges.some((e) => e.kind === 'skill'));
  assert.ok(rich.nodes.some((n) => n.kind === 'rule'));
  assert.ok(rich.nodes.some((n) => n.kind === 'rule' && n.filePath));
  assert.ok(rich.edges.some((e) => e.kind === 'rule' || e.kind === 'mcp'));
  assert.ok(rich.edges.some((e) => e.kind === 'mcp'));
  // Hermes skills linked to hermes, not mixed as anonymous "Skills xN"
  assert.ok(rich.nodes.some((n) => n.kind === 'skill' && (n.ownerAgent === 'hermes' || String(n.id).includes('hermes'))));
});

test('buildToolTimeline sorts newest first with timestamps', () => {
  const agents = [
    {
      agent: 'grok',
      label: 'Grok CLI',
      session_id: 's1',
      title: 'demo',
      updated_at: '2026-07-25T12:00:00.000Z',
      tool_history: [
        { tool: 'read_file', at: '2026-07-25T11:59:00.000Z', ms: 12, ok: true, event: 'done' },
        { tool: 'run_terminal_command', at: '2026-07-25T12:00:00.000Z', ms: 400, ok: true, event: 'done' },
      ],
    },
    {
      agent: 'hermes',
      label: 'Hermes',
      session_id: 'h1',
      recent_tools: ['patch'],
      updated_at: '2026-07-25T11:50:00.000Z',
    },
  ];
  const tl = buildToolTimeline(agents, 10);
  assert.ok(tl.length >= 3);
  assert.equal(tl[0].tool, 'run_terminal_command');
  assert.equal(tl[0].agent, 'Grok CLI');
  assert.equal(tl[0].ms, 400);
  assert.ok(tl.some((r) => r.tool === 'patch' && r.agent === 'Hermes'));
  const wf = toWorkflow(agents[0]);
  assert.equal(wf.toolHistory.length, 2);
});
