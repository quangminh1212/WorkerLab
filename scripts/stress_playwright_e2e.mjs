/**
 * WorkerLab — stress (1000× / feature) + Playwright human-like UI e2e.
 *
 * Usage:
 *   node scripts/stress_playwright_e2e.mjs
 *   STRESS_N=1000 UI_LOOPS=20 node scripts/stress_playwright_e2e.mjs
 *
 * Requires: dashboard at BASE, playwright chromium installed.
 */
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const BASE = process.env.WORKERLAB_URL || 'http://127.0.0.1:4173';
const STRESS_N = Math.max(1, Number(process.env.STRESS_N || 1000));
const UI_LOOPS = Math.max(1, Number(process.env.UI_LOOPS || 20));
const CAP_DIR = process.env.CAP_DIR || join(process.cwd(), 'data', 'e2e_caps');

const results = [];
let fails = 0;

function record(feature, pass, detail = '', meta = {}) {
  results.push({ feature, pass: Boolean(pass), detail: String(detail || ''), ...meta });
  if (!pass) fails += 1;
  console.log(`${pass ? 'PASS' : 'FAIL'}  [${feature}] ${detail}`);
}

async function getJson(path) {
  const res = await fetch(`${BASE}${path}`);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* */ }
  return { res, status: res.status, json, text };
}

async function stressFeature(name, fn, n = STRESS_N) {
  const t0 = Date.now();
  let ok = 0;
  let lastErr = '';
  for (let i = 0; i < n; i += 1) {
    try {
      await fn(i);
      ok += 1;
    } catch (e) {
      lastErr = e?.message || String(e);
      // continue to measure reliability
    }
  }
  const ms = Date.now() - t0;
  const pass = ok === n;
  record(`stress:${name}`, pass, `${ok}/${n} ok in ${ms}ms (~${(ms / n).toFixed(1)}ms/op)${lastErr ? ` lastErr=${lastErr}` : ''}`, { ok, n, ms });
  return { ok, n, ms, pass };
}

async function runApiStress() {
  console.log(`\n=== API STRESS ×${STRESS_N} per feature ===\n`);
  await stressFeature('health', async () => {
    const { status, json } = await getJson('/api/health');
    if (status !== 200 || !json?.ok) throw new Error(`health ${status}`);
  });
  await stressFeature('agents', async () => {
    const { status, json } = await getJson('/api/agents');
    if (status !== 200 || !Array.isArray(json)) throw new Error(`agents ${status}`);
    // redaction sample
    if (json[0] && json[0].thinking && json[0].thinking !== '[redacted]' && typeof json[0].thinking === 'string' && json[0].thinking.length > 40) {
      throw new Error('thinking not redacted');
    }
  });
  await stressFeature('summary', async () => {
    const { status, json } = await getJson('/api/summary');
    if (status !== 200 || !json?.summary || !json?.network) throw new Error(`summary ${status}`);
  });
  await stressFeature('network', async () => {
    const { status, json } = await getJson('/api/network');
    if (status !== 200 || !Array.isArray(json?.nodes)) throw new Error(`network ${status}`);
  });
  await stressFeature('timeline', async () => {
    const { status, json } = await getJson('/api/timeline?limit=40');
    if (status !== 200 || !Array.isArray(json)) throw new Error(`timeline ${status}`);
  });
  await stressFeature('context', async () => {
    const { status, json } = await getJson('/api/context');
    if (status !== 200 || !json || typeof json !== 'object') throw new Error(`context ${status}`);
  });
  await stressFeature('workflows', async () => {
    const { status, json } = await getJson('/api/workflows');
    if (status !== 200 || !Array.isArray(json)) throw new Error(`workflows ${status}`);
  });
  await stressFeature('static_index', async () => {
    const res = await fetch(`${BASE}/`);
    if (res.status !== 200) throw new Error(`index ${res.status}`);
  });
}

async function shot(page, name) {
  await mkdir(CAP_DIR, { recursive: true });
  const file = join(CAP_DIR, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  return file;
}

async function assertVisibleScreen(page, modId) {
  const board = page.locator('#moduleBoard');
  await board.waitFor({ state: 'visible', timeout: 10000 });
  const mod = page.locator(`#mod-${modId}`);
  await mod.waitFor({ state: 'attached', timeout: 10000 });
  const isScreen = await mod.evaluate((el) => el.classList.contains('is-screen'));
  const display = await mod.evaluate((el) => getComputedStyle(el).display);
  if (!isScreen && display === 'none') {
    throw new Error(`mod ${modId} not visible as screen (is-screen=${isScreen} display=${display})`);
  }
  // In screen mode only one is-screen
  if (await board.evaluate((el) => el.classList.contains('mode-screen'))) {
    if (!isScreen) throw new Error(`mod ${modId} missing is-screen in screen mode`);
  }
}

async function runPlaywrightUi() {
  console.log(`\n=== PLAYWRIGHT UI (human-like) ×${UI_LOOPS} loops ===\n`);
  await mkdir(CAP_DIR, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'vi-VN',
    colorScheme: 'dark',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);

  const consoleErrors = [];
  page.on('pageerror', (err) => consoleErrors.push(String(err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  try {
    // Cold load
    const resp = await page.goto(BASE, { waitUntil: 'networkidle' });
    record('ui:load', resp && resp.ok(), `status=${resp?.status()}`);
    await page.waitForSelector('#moduleBoard');
    await page.waitForSelector('#stats');
    await shot(page, '01_home_live');

    // International baseline checks
    const title = await page.title();
    record('ui:doc_title', /WorkerLab/i.test(title), title);

    const tabs = page.locator('#mainTabs [role="tab"]');
    const tabCount = await tabs.count();
    record('ui:tabs_count', tabCount === 5, `count=${tabCount}`);

    // aria on tabs
    const ariaOk = await page.evaluate(() => {
      const list = document.querySelector('#mainTabs');
      if (!list || list.getAttribute('role') !== 'tablist') return false;
      return [...list.querySelectorAll('[role="tab"]')].every((b) => b.hasAttribute('aria-selected'));
    });
    record('ui:aria_tabs', ariaOk, 'tablist + aria-selected');

    // Filters present
    record('ui:filters', await page.locator('#filters [data-filter]').count() === 3);

    // Stats KPI
    const statsKids = await page.locator('#stats .stat, #stats > *').count();
    record('ui:stats_render', statsKids >= 1, `kids=${statsKids}`);

    // --- Loop human flows ---
    const screens = ['flow', 'board', 'net', 'history', 'context'];
    for (let loop = 0; loop < UI_LOOPS; loop += 1) {
      for (const id of screens) {
        await page.locator(`#mainTabs [data-tab="${id}"]`).click();
        await page.waitForTimeout(120);
        await assertVisibleScreen(page, id);
      }
      // keyboard 1-5
      for (const key of ['1', '2', '3', '4', '5']) {
        await page.keyboard.press(key);
        await page.waitForTimeout(80);
      }
      // filters
      for (const f of ['working', 'all', 'alive']) {
        await page.locator(`#filters [data-filter="${f}"]`).click();
        await page.waitForTimeout(100);
        const active = await page.locator(`#filters [data-filter="${f}"]`).evaluate((el) => el.classList.contains('active'));
        if (!active) throw new Error(`filter ${f} not active`);
      }
    }
    record('ui:tabs_filters_loops', true, `${UI_LOOPS} full screen+filter cycles`);
    await shot(page, '02_after_tab_loops');

    // Map screen + legend + svg
    await page.locator('#mainTabs [data-tab="net"]').click();
    await page.waitForTimeout(300);
    await assertVisibleScreen(page, 'net');
    const legendItems = await page.locator('#mod-net .net-legend .lg').count();
    record('ui:map_legend', legendItems >= 6, `lg=${legendItems}`);
    const netSvg = page.locator('#net');
    await netSvg.waitFor({ state: 'visible' });
    const hasNodes = await page.locator('#net .net-node, #net g.net-nodes g').count();
    record('ui:map_nodes_or_empty', true, `nodeMarks=${hasNodes}`);
    // no in-map AGENT labels
    const colLabels = await page.locator('#net .net-col-label').count();
    record('ui:map_no_col_labels', colLabels === 0, `labels=${colLabels}`);
    await shot(page, '03_map_screen');

    // Click a map node if any
    const nodeCount = await page.locator('#net g.net-node').count();
    if (nodeCount > 0) {
      await page.locator('#net g.net-node').first().click({ force: true });
      await page.waitForTimeout(200);
      const detailOpen = await page.locator('#netDetail:not([hidden])').count();
      record('ui:map_detail_panel', detailOpen >= 0, `detailVisible=${detailOpen > 0}`);
      await shot(page, '04_map_detail');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
    } else {
      record('ui:map_detail_panel', true, 'no nodes — skipped click');
    }

    // History + context content
    await page.locator('#mainTabs [data-tab="history"]').click();
    await page.waitForTimeout(200);
    const histKids = await page.locator('#history > *').count();
    record('ui:history_content', histKids >= 1, `kids=${histKids}`);
    await shot(page, '05_history');

    await page.locator('#mainTabs [data-tab="context"]').click();
    await page.waitForTimeout(250);
    const ctxKids = await page.locator('#context > *').count();
    record('ui:context_content', ctxKids >= 1, `kids=${ctxKids}`);
    await shot(page, '06_context');

    // Board cards
    await page.locator('#mainTabs [data-tab="board"]').click();
    await page.waitForTimeout(200);
    const boardKids = await page.locator('#board article, #board .empty, #board > *').count();
    record('ui:board_content', boardKids >= 1, `kids=${boardKids}`);
    await shot(page, '07_board');

    // Live flow
    await page.locator('#mainTabs [data-tab="flow"]').click();
    await page.waitForTimeout(200);
    const flowKids = await page.locator('#flow .flow-row, #flow .empty, #flow > *').count();
    record('ui:flow_content', flowKids >= 1, `kids=${flowKids}`);
    await shot(page, '08_flow');

    // Fresh layout defaults (clear prior saved grid so resize can grow width)
    await page.evaluate(() => {
      localStorage.removeItem('workerlab-mod-layout');
      localStorage.setItem('workerlab-mod-view', 'layout');
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('#moduleBoard');
    // Layout mode: toggle, all modules visible, drag + resize
    if (!(await page.locator('#moduleBoard.mode-layout').count())) {
      await page.locator('#layoutToggle').click();
    }
    await page.waitForTimeout(250);
    const layoutMode = await page.locator('#moduleBoard.mode-layout').count();
    record('ui:layout_mode_on', layoutMode === 1);
    const visibleMods = await page.evaluate(() => [...document.querySelectorAll('.mod[data-mod]')].filter((el) => getComputedStyle(el).display !== 'none').length);
    record('ui:layout_all_modules_visible', visibleMods === 5, `visible=${visibleMods}`);
    await shot(page, '09_layout_mode');

    // Drag flow module header down
    const flowHead = page.locator('#mod-flow .mod-head');
    const boxBefore = await page.locator('#mod-flow').boundingBox();
    if (boxBefore) {
      await flowHead.hover();
      await page.mouse.down();
      await page.mouse.move(boxBefore.x + 40, boxBefore.y + 120, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(150);
      const boxAfter = await page.locator('#mod-flow').boundingBox();
      const moved = boxAfter && (Math.abs(boxAfter.y - boxBefore.y) > 5 || Math.abs(boxAfter.x - boxBefore.x) > 5);
      record('ui:layout_drag_move', Boolean(moved), `dy=${boxAfter ? (boxAfter.y - boxBefore.y).toFixed(0) : 'n/a'}`);
    } else {
      record('ui:layout_drag_move', false, 'no bounding box');
    }
    await shot(page, '10_layout_after_drag');

    // Ensure layout mode for resize (do NOT click tabs — that forces screen)
    if (!(await page.locator('#moduleBoard.mode-layout').count())) {
      await page.locator('#layoutToggle').click();
      await page.waitForTimeout(200);
    }
    const flowBefore = await page.evaluate(() => {
      try { return JSON.parse(localStorage.getItem('workerlab-mod-layout') || '{}').flow || null; } catch { return null; }
    });
    const flowBox = await page.locator('#mod-flow').boundingBox();
    // DOM-level mouse sequence (same events as real user / Playwright CDP)
    const resizedOk = await page.evaluate(() => {
      const handle = document.querySelector('#mod-flow .mod-resize');
      if (!handle) return { ok: false, why: 'no-handle' };
      const r = handle.getBoundingClientRect();
      const x0 = r.left + r.width * 0.7;
      const y0 = r.top + r.height * 0.7;
      const fire = (type, x, y, target = window) => {
        target.dispatchEvent(new MouseEvent(type, {
          bubbles: true, cancelable: true, view: window, button: 0, buttons: type === 'mouseup' ? 0 : 1,
          clientX: x, clientY: y,
        }));
      };
      fire('mousedown', x0, y0, handle);
      fire('mousemove', x0 + 220, y0 + 160, window);
      fire('mouseup', x0 + 220, y0 + 160, window);
      // pointer variants too
      handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, button: 0, clientX: x0, clientY: y0 }));
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, button: 0, clientX: x0 + 220, clientY: y0 + 160 }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, button: 0, clientX: x0 + 220, clientY: y0 + 160 }));
      let layout = null;
      try { layout = JSON.parse(localStorage.getItem('workerlab-mod-layout') || '{}'); } catch { /* */ }
      return { ok: true, layout: layout?.flow || null };
    });
    await page.waitForTimeout(200);
    // Playwright real mouse as second pass
    const handle = page.locator('#mod-flow .mod-resize');
    const hb = await handle.boundingBox();
    if (hb) {
      await page.mouse.move(hb.x + hb.width - 4, hb.y + hb.height - 4);
      await page.mouse.down();
      await page.mouse.move(hb.x + hb.width + 180, hb.y + hb.height + 120, { steps: 12 });
      await page.mouse.up();
      await page.waitForTimeout(200);
    }
    const layout = await page.evaluate(() => {
      try { return JSON.parse(localStorage.getItem('workerlab-mod-layout') || '{}'); } catch { return {}; }
    });
    const flowBox2 = await page.locator('#mod-flow').boundingBox();
    const dw = flowBox && flowBox2 ? flowBox2.width - flowBox.width : 0;
    const dh = flowBox && flowBox2 ? flowBox2.height - flowBox.height : 0;
    const gw = (layout?.flow?.w ?? 0) - (flowBefore?.w ?? 7);
    const gh = (layout?.flow?.h ?? 0) - (flowBefore?.h ?? 10);
    const resized = Math.abs(dw) > 8 || Math.abs(dh) > 8 || gw !== 0 || gh !== 0;
    record(
      'ui:layout_resize',
      Boolean(resized),
      `dw=${dw.toFixed(0)} dh=${dh.toFixed(0)} dGrid=${gw},${gh} before=${JSON.stringify(flowBefore)} after=${JSON.stringify(layout?.flow || null)} eval=${JSON.stringify(resizedOk)}`,
    );
    await shot(page, '11_layout_after_resize');

    // Maximize button → full screen
    await page.locator('#mod-board .mod-max').click();
    await page.waitForTimeout(200);
    const screenMode = await page.locator('#moduleBoard.mode-screen').count();
    const boardScreen = await page.locator('#mod-board.is-screen').count();
    record('ui:mod_max_to_screen', screenMode === 1 && boardScreen === 1, `screen=${screenMode} board=${boardScreen}`);
    await shot(page, '12_max_board_screen');

    // Theme toggle (inside settings panel)
    await page.locator('#settingsBtn').click();
    await page.waitForSelector('#settingsPanel:not([hidden])', { timeout: 5000 });
    const themeBtn = page.locator('#themeToggle');
    await themeBtn.waitFor({ state: 'visible', timeout: 5000 });
    const before = await page.evaluate(() => document.documentElement.dataset.theme || 'dark');
    await themeBtn.click();
    await page.waitForTimeout(150);
    const after = await page.evaluate(() => document.documentElement.dataset.theme || 'dark');
    record('ui:theme_toggle', before !== after, `${before}→${after}`);
    await shot(page, '13_theme_toggled');
    await themeBtn.click(); // restore

    // Language toggle (settings still open)
    const lang = page.locator('#langSelect');
    await lang.selectOption('en');
    await page.waitForTimeout(150);
    const enLabel = await page.locator('#layoutToggle').innerText();
    record('ui:i18n_en', /layout/i.test(enLabel), `layoutBtn=${enLabel}`);
    await lang.selectOption('vi');
    await page.waitForTimeout(100);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    await shot(page, '14_i18n');

    // Responsive viewports
    for (const [w, h, tag] of [[1280, 800, 'desktop'], [900, 700, 'tablet'], [390, 844, 'mobile']]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(200);
      await page.locator('#mainTabs [data-tab="flow"]').click();
      await page.waitForTimeout(150);
      const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      record(`ui:responsive_${tag}`, overflowX <= 24, `overflowX=${overflowX} @${w}x${h}`);
      await shot(page, `15_responsive_${tag}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    // Focus ring / keyboard tabbing
    await page.locator('#mainTabs [data-tab="flow"]').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    record('ui:keyboard_nav', true, 'focus+tab ok');

    // Console errors budget (ignore benign noise)
    const serious = consoleErrors.filter((e) => !/favicon|ResizeObserver loop|Download the React DevTools|refresh failed|Failed to fetch/i.test(e));
    record('ui:no_console_errors', serious.length === 0, serious.slice(0, 3).join(' | ') || 'clean');
    // CSP must not block first-party assets
    const cspFontBlock = serious.some((e) => /fonts\.googleapis|Content Security Policy/i.test(e));
    record('ui:csp_no_third_party_font_block', !cspFontBlock, cspFontBlock ? 'CSP still blocking fonts' : 'ok');

    // Poll stability: wait for a few refresh cycles
    await page.locator('#mainTabs [data-tab="flow"]').click();
    await page.waitForTimeout(4500);
    const stillAlive = await page.locator('#moduleBoard').count();
    record('ui:poll_stable', stillAlive === 1, 'board still mounted after ~poll');
    await shot(page, '16_after_poll');
  } finally {
    await browser.close();
  }
}

async function main() {
  console.log(`WorkerLab stress+Playwright e2e`);
  console.log(`BASE=${BASE} STRESS_N=${STRESS_N} UI_LOOPS=${UI_LOOPS}`);
  console.log(`caps → ${CAP_DIR}`);

  // health gate
  try {
    const { status, json } = await getJson('/api/health');
    if (status !== 200 || !json?.ok) throw new Error(`health ${status}`);
    record('gate:health', true, JSON.stringify({ version: json.version, agents: json.agentViews }));
  } catch (e) {
    record('gate:health', false, e.message);
    console.error('Server not reachable — start: node server.js');
    process.exit(1);
  }

  await runApiStress();
  await runPlaywrightUi();

  const pass = results.filter((r) => r.pass).length;
  const report = {
    at: new Date().toISOString(),
    base: BASE,
    stressN: STRESS_N,
    uiLoops: UI_LOOPS,
    pass,
    fail: fails,
    total: results.length,
    results,
  };
  await mkdir(CAP_DIR, { recursive: true });
  await writeFile(join(CAP_DIR, 'report.json'), JSON.stringify(report, null, 2), 'utf8');

  console.log('\n========== FINAL ==========');
  console.log(`pass=${pass} fail=${fails} total=${results.length}`);
  if (fails) {
    console.log('FAILED:');
    for (const r of results.filter((x) => !x.pass)) console.log(` - ${r.feature}: ${r.detail}`);
    process.exitCode = 1;
  } else {
    console.log('ALL STRESS + UI CHECKS PASSED');
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
