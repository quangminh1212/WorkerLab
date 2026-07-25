/**
 * WorkerLab full local e2e probe (HTTP + static UI markers).
 * Run: node data/_full_e2e_test.mjs
 * Expects dashboard at BASE (default http://127.0.0.1:4173)
 */
import { createServer } from 'node:http';

const BASE = process.env.WORKERLAB_URL || 'http://127.0.0.1:4173';
const results = [];
let failed = 0;

function ok(name, pass, detail = '') {
  results.push({ name, pass: Boolean(pass), detail: String(detail || '') });
  if (!pass) failed += 1;
  const mark = pass ? 'PASS' : 'FAIL';
  console.log(`${mark}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function get(path, { expectStatus = 200, raw = false } = {}) {
  const res = await fetch(`${BASE}${path}`, { headers: { accept: '*/*' } });
  const text = await res.text();
  let json = null;
  if (!raw) {
    try { json = JSON.parse(text); } catch { /* not json */ }
  }
  return { res, text, json, status: res.status };
}

async function getMethod(path, method) {
  const res = await fetch(`${BASE}${path}`, { method });
  return res.status;
}

function isArray(v) { return Array.isArray(v); }
function hasKeys(obj, keys) {
  if (!obj || typeof obj !== 'object') return false;
  return keys.every((k) => Object.prototype.hasOwnProperty.call(obj, k));
}

async function main() {
  console.log(`WorkerLab e2e → ${BASE}\n`);

  // --- Health ---
  {
    const { status, json } = await get('/api/health');
    ok('GET /api/health 200', status === 200, `status=${status}`);
    ok('health.ok true', json?.ok === true, JSON.stringify(json?.ok));
    ok('health.service name', json?.service === 'workerlab-dashboard', json?.service);
    ok('health.version present', Boolean(json?.version), json?.version);
    ok('health.python true', json?.python === true, String(json?.python));
    ok('health.agentViews number', typeof json?.agentViews === 'number' && json.agentViews >= 0, String(json?.agentViews));
  }

  // --- Agents ---
  {
    const { status, json } = await get('/api/agents?fresh=1');
    ok('GET /api/agents 200', status === 200);
    ok('agents is array', isArray(json), typeof json);
    if (isArray(json) && json.length) {
      const a = json[0];
      ok('agent has agent+phase', Boolean(a.agent) && Boolean(a.phase), `${a.agent}/${a.phase}`);
      const blob = JSON.stringify(json);
      ok('agents redaction (no thinking field leak raw path)', !/"thinking"\s*:\s*"[^[]/.test(blob) || blob.includes('[redacted]'), 'checked');
    } else {
      ok('agent has agent+phase', true, 'empty list skip shape');
      ok('agents redaction', true, 'empty');
    }
  }

  // --- Workflows ---
  {
    const { status, json } = await get('/api/workflows?fresh=1');
    ok('GET /api/workflows 200', status === 200);
    ok('workflows is array', isArray(json), typeof json);
  }

  // --- Summary ---
  {
    const { status, json } = await get('/api/summary?fresh=1');
    ok('GET /api/summary 200', status === 200);
    ok('summary has summary/workflows/network/timeline', hasKeys(json, ['summary', 'workflows', 'network', 'timeline']), Object.keys(json || {}).join(','));
    ok('summary.summary counts', hasKeys(json?.summary || {}, ['agentsDetected', 'sessionsOpen', 'working', 'toolsRecent']) || hasKeys(json?.summary || {}, ['agentsDetected']), JSON.stringify(json?.summary));
    ok('summary.network.nodes array', isArray(json?.network?.nodes), String(json?.network?.nodes?.length));
    ok('summary.network.edges array', isArray(json?.network?.edges), String(json?.network?.edges?.length));
    ok('summary.timeline array', isArray(json?.timeline), String(json?.timeline?.length));
    const kinds = new Set((json?.network?.nodes || []).map((n) => n.kind));
    ok('network has agent nodes (or empty ok)', kinds.size === 0 || kinds.has('agent'), [...kinds].join(','));
  }

  // --- Summary all=1 ---
  {
    const { status, json } = await get('/api/summary?fresh=1&all=1');
    ok('GET /api/summary?all=1 200', status === 200);
    ok('summary all network nodes array', isArray(json?.network?.nodes));
  }

  // --- Timeline ---
  {
    const { status, json } = await get('/api/timeline?fresh=1&limit=20');
    ok('GET /api/timeline 200', status === 200);
    ok('timeline is array', isArray(json));
    ok('timeline respects limit', !isArray(json) || json.length <= 20, String(json?.length));
    if (isArray(json) && json.length >= 2) {
      const t0 = Date.parse(json[0].at || json[0].ts || 0);
      const t1 = Date.parse(json[1].at || json[1].ts || 0);
      ok('timeline newest-first (when timestamps exist)', !t0 || !t1 || t0 >= t1, `${json[0].at} >= ${json[1].at}`);
    } else {
      ok('timeline newest-first (when timestamps exist)', true, 'skip short list');
    }
  }

  // --- Timeline limit clamp ---
  {
    const { status, json } = await get('/api/timeline?limit=9999');
    ok('timeline limit clamp 200', status === 200);
    ok('timeline limit <= 500', !isArray(json) || json.length <= 500, String(json?.length));
  }

  // --- Context ---
  {
    const { status, json } = await get('/api/context?fresh=1');
    ok('GET /api/context 200', status === 200);
    ok('context object', json && typeof json === 'object');
    // shape varies; accept summary or agents/groups
    const hasInventory = Boolean(json?.summary || json?.agents || json?.groups || json?.mcp || json?.skills);
    ok('context has inventory shape', hasInventory, Object.keys(json || {}).slice(0, 8).join(','));
  }

  // --- Network ---
  {
    const { status, json } = await get('/api/network?fresh=1');
    ok('GET /api/network 200', status === 200);
    ok('network.nodes/edges', isArray(json?.nodes) && isArray(json?.edges), `n=${json?.nodes?.length} e=${json?.edges?.length}`);
  }

  // --- Security / methods ---
  {
    const post = await getMethod('/api/health', 'POST');
    ok('POST /api/health rejected (405/404)', post === 405 || post === 404, String(post));
    const put = await getMethod('/api/agents', 'PUT');
    ok('PUT /api/agents rejected', put === 405 || put === 404, String(put));
  }

  // --- Static UI shell ---
  {
    const { status, text } = await get('/', { raw: true });
    ok('GET / dashboard 200', status === 200);
    ok('HTML has moduleBoard', text.includes('id="moduleBoard"'));
    ok('HTML has layoutToggle', text.includes('id="layoutToggle"'));
    ok('HTML has 5 modules', ['mod-flow', 'mod-board', 'mod-net', 'mod-history', 'mod-context'].every((id) => text.includes(`id="${id}"`)));
    ok('HTML has mod-resize handles', text.includes('mod-resize'));
    ok('HTML has filters', text.includes('id="filters"'));
    ok('HTML has mainTabs', text.includes('id="mainTabs"'));
    ok('HTML loads app.js', /app\.js\?v=/.test(text));
    ok('HTML loads style.css', /style\.css(\?v=)?/.test(text));
    ok('HTML has net module + legend + zoom', text.includes('id="mod-net"') && text.includes('net-legend') && text.includes('netZoomIn'));
  }

  // --- Static assets ---
  const assets = [
    '/style.css?v=mods4',
    '/app.js?v=mods4',
    '/modules/asw/dashboard.js',
    '/modules/services/state.js',
    '/modules/services/icons.js',
    '/modules/services/api.js',
    '/modules/bsw/dom.js',
    '/i18n.js',
  ];
  for (const a of assets) {
    const { status, text, res } = await get(a, { raw: true });
    ok(`asset ${a}`, status === 200 && text.length > 20, `status=${status} len=${text.length}`);
    const cc = res.headers.get('cache-control') || '';
    ok(`cache-control ${a}`, /no-store|no-cache/i.test(cc), cc);
  }

  // --- Dashboard JS features ---
  {
    const { text } = await get('/modules/asw/dashboard.js', { raw: true });
    ok('JS initModuleLayout', text.includes('initModuleLayout'));
    ok('JS setModViewMode', text.includes('setModViewMode'));
    ok('JS mode-screen/layout', text.includes('mode-screen') || text.includes("modViewMode === 'layout'"));
    ok('JS free-grid layout save', text.includes('workerlab-mod-layout'));
    ok('JS no in-map column labels', !text.includes("class: 'net-col-label") && text.includes('No in-map column bands'));
    ok('JS renderNetwork/renderFlow/renderCards', text.includes('renderNetwork') && text.includes('renderFlow') && text.includes('renderCards'));
    ok('JS filters working/alive/all', text.includes("'working'") && text.includes("'alive'"));
  }

  // --- CSS features ---
  {
    const { text } = await get('/style.css?v=mods4', { raw: true });
    ok('CSS mode-screen', text.includes('.module-board.mode-screen'));
    ok('CSS mode-layout', text.includes('.module-board.mode-layout'));
    ok('CSS mod-resize', text.includes('.mod-resize'));
    ok('CSS map lane colors soft', text.includes('--map-agent'));
  }

  // --- i18n ---
  {
    const { text } = await get('/i18n.js', { raw: true });
    ok('i18n has vi+en', text.includes('vi:') && text.includes('en:'));
    ok('i18n mod_layout', text.includes('mod_layout'));
  }

  // --- Security headers on HTML ---
  {
    const res = await fetch(BASE + '/');
    const csp = res.headers.get('content-security-policy') || '';
    const xfo = res.headers.get('x-frame-options') || '';
    ok('CSP present', csp.includes("default-src 'self'"), csp.slice(0, 60));
    ok('X-Frame-Options DENY', /deny/i.test(xfo), xfo);
  }

  // --- 404 ---
  {
    const { status } = await get('/no-such-file-xyz.js', { raw: true });
    ok('unknown static 404', status === 404, String(status));
  }

  console.log('\n========== SUMMARY ==========');
  const pass = results.filter((r) => r.pass).length;
  console.log(`pass=${pass} fail=${failed} total=${results.length}`);
  if (failed) {
    console.log('\nFAILED:');
    for (const r of results.filter((x) => !x.pass)) console.log(` - ${r.name}: ${r.detail}`);
    process.exitCode = 1;
  } else {
    console.log('ALL E2E CHECKS PASSED');
  }
}

main().catch((err) => {
  console.error('E2E crashed', err);
  process.exit(1);
});
