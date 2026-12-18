// node _build/test-lab-context.mjs   (pure-function hand checks, then a Playwright smoke test of the dev page)
import assert from 'node:assert/strict';
import { contextByTurn, runTokens, runCost, overflowTurn, fixedParts, DEFAULTS, PRICES } from '../labs/context.js';
const LAB = 'context';
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

// Example from the brief: F = 10,000, g = 2,000 (400 output + 1,600 result), T = 30, no policies.
const ex = { system: 10000, nTools: 0, nSkills: 0, files: 0, output: 400, result: 1600, turns: 30, window: 200000 };
const F = 10000, g = 2000, T = 30;
assert.equal(fixedParts(ex).total, F);
assert.equal(runTokens(ex).input, T * F + g * T * (T - 1) / 2);
assert.equal(runTokens(ex).input, 1170000);
contextByTurn(ex).forEach((r, i) => assert.equal(r.context, F + i * g));
assert.equal(runTokens(ex).fresh, F + g * (T - 1));               // each token is new exactly once
near(runTokens(ex).rereadShare, 1 - (F + g * 29) / 1170000);

// Cost. Uncached: input and output at list price. Cached: turn 1 is all written; turn t reads context(t-1), writes g.
const out = T * 400;
near(runCost(ex, PRICES).uncached, (1170000 * 3 + out * 15) / 1e6);
for (const [read, write] of [[0.1, 1.25], [0.5, 1.25], [0.25, 2], [0, 1]]) {
  let cached = write * F;
  for (let t = 2; t <= T; t++) cached += read * (F + (t - 2) * g) + write * g;
  near(runCost(ex, { input: 3, output: 15, read, write }).cached, (cached * 3 + out * 15) / 1e6, 1e-9);
}
// Caching never increases cost in this example for T >= 3 at the default write multiplier and read multipliers up to 0.8.
for (let turns = 3; turns <= 60; turns++) for (const read of [0, 0.1, 0.25, 0.5, 0.8]) {
  const c = runCost({ ...ex, turns }, { ...PRICES, read });
  assert.ok(c.cached <= c.uncached + 1e-12, `caching costs more at T=${turns}, read=${read}`);
}
assert.ok(runCost({ ...ex, turns: 1 }, PRICES).cached > runCost({ ...ex, turns: 1 }, PRICES).uncached);  // one turn: a write and no read
// (A read multiplier just below 1 can still lose: break-even at T = 3 is read = 1 - 3,500 / 22,000 = 0.841.)
assert.ok(runCost({ ...ex, turns: 3 }, { ...PRICES, read: 0.9 }).cached > runCost({ ...ex, turns: 3 }, PRICES).uncached);

// Overflow turn against the direct calculation: smallest t with F + (t-1) g > W.
for (const [W, FF, r] of [[200000, 10000, 1600], [32000, 10000, 1600], [200000, 10900, 2500], [50000, 3000, 24600]]) {
  const s = { ...ex, system: FF, result: r, window: W }, gg = 400 + r;
  const direct = Math.floor((W - FF) / gg) + 2;
  assert.equal(overflowTurn(s), direct);
  const rt = runTokens({ ...s, turns: direct + 5 });
  assert.equal(rt.failedAt, direct); assert.equal(rt.turnsCompleted, direct - 1);
  assert.equal(runTokens({ ...s, turns: direct - 1 }).failedAt, null);
}
assert.equal(overflowTurn(ex), 97);

// Clearing with m results bounds the context by F + m * result + all outputs so far.
for (const m of [1, 3, 5]) {
  const s = { ...ex, turns: 150, clearing: true, keep: m };
  for (const r of contextByTurn(s)) {
    assert.ok(r.context <= F + m * 1600 + (r.turn - 1) * 400);
    assert.equal(r.context, F + Math.min(r.turn - 1, m) * 1600 + (r.turn - 1) * 400);
  }
  assert.equal(runTokens(s).failedAt, null);                       // the same run overflows at turn 97 without clearing
}
// Clearing every turn rewrites the tail, so the cache only ever covers F plus older outputs.
{ const rows = contextByTurn({ ...ex, clearing: true, keep: 2 }); assert.equal(rows[9].read, F + 7 * 400); }

// Compaction keeps a long run inside the window; history restarts from the summary.
{
  const s = { ...ex, turns: 150, compaction: true, threshold: 0.8, summary: 3000 }, rows = contextByTurn(s);
  assert.equal(runTokens(s).failedAt, null);
  assert.ok(rows.every(r => r.context <= 0.8 * 200000));
  const first = rows.find(r => r.compact);
  assert.equal(first.turn, Math.floor((160000 - F) / g) + 2);      // first t with F + (t-1) g > 160,000
  assert.equal(first.context, F + 3000); assert.equal(first.read, F); assert.equal(first.write, 3000);
  assert.equal(first.compact.context, F + (first.turn - 1) * g);
}
// Isolation: T turns in total, the last one in the main agent, subagents start from F.
{
  const s = { ...ex, isolation: true, share: 0.5 }, rows = contextByTurn(s);
  assert.equal(rows.length, 30); assert.equal(rows.filter(r => r.agent === 'sub').length, 15);
  assert.equal(rows[29].agent, 'main');
  assert.equal(rows.find(r => r.agent === 'sub').context, F);
  assert.ok(runTokens(s).input < runTokens(ex).input);
  assert.equal(rows[29].parts.summary, 3 * DEFAULTS.subSummary);
}
assert.equal(runTokens({}).toolDefsRun, 5 * 300 * 30);
console.log('ok  context: pure functions');

const PROPS = [{ window: 200000 }, { focus: 'tools' }, { focus: 'cost' }, { turns: 200, result: 25000, isolation: true, compaction: true, clearing: true, caching: true }];
async function interact(page, props, tag) {
  const status = () => page.textContent('.lk-status');
  const before = await status();
  if (props.focus === 'tools') {
    assert.match(await page.textContent('[data-out="toolline"]'), /1,500 tokens on every turn, 45,000 over this run/);
    assert.equal(await page.evaluate(() => document.querySelector('.lk-cols > .lk-stack:nth-child(2) .lk-panel-head b').textContent), 'Tool definitions');
  }
  if (props.focus === 'cost') assert.ok(await page.isChecked('input[value="cost"]'), 'cost focus opens on dollars');
  await page.focus('[data-key="turns"]'); for (let i = 0; i < 5; i++) await page.keyboard.press(props.turns ? 'ArrowLeft' : 'ArrowRight');
  const after = await status();
  assert.notEqual(after, before, tag + ': the turns slider changes the readout');
  if (!props.turns && !props.focus) {
    assert.match(after, /35 turns/);
    assert.match(await page.textContent('[data-out="main"]'), new RegExp(runTokens({ turns: 35 }).input.toLocaleString('en-US')));
    await page.check('[data-policy="caching"]', { force: true });
    assert.match(await status(), /with caching/);
    await page.fill('[data-key="turns"]', '200');
    assert.match(await status(), /Context overflow at turn 67/);
  }
}

// ---- browser smoke test: dev page at two sizes, both themes
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const PORT = process.env.LAB_PORT || '8774';
const ROOT = new URL('..', import.meta.url).pathname;
const base = `http://localhost:${PORT}/labs/_dev.html`;
let server = null;
const up = async () => { try { return (await fetch(base)).ok; } catch { return false; } };
if (!(await up())) {
  server = spawn('python3', ['-m', 'http.server', PORT, '--directory', ROOT], { stdio: 'ignore' });
  for (let i = 0; i < 40 && !(await up()); i++) await new Promise(r => setTimeout(r, 100));
}
const { chromium } = createRequire('/opt/npm-tools/node_modules/')('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }).catch(() => chromium.launch({ args: ['--no-sandbox'] }));
try {
  for (const [w, h] of [[360, 740], [1280, 800], [320, 640]]) for (const theme of ['light', 'dark']) for (const props of PROPS) {
    const c = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: theme, reducedMotion: 'reduce' });
    const page = await c.newPage(); const errs = [];
    page.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    page.on('response', r => { if (r.status() >= 400 && /\/labs\//.test(r.url())) errs.push(r.status() + ' ' + r.url()); });
    await page.goto(`${base}?lab=${LAB}&predict=&theme=${theme}&props=${encodeURIComponent(JSON.stringify(props))}`, { waitUntil: 'load' });
    await page.waitForSelector(`.lab-body.lab-${LAB} .lk-status`);
    const tag = `${LAB} ${w}px ${theme} ${JSON.stringify(props)}`;
    await interact(page, props, tag);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.equal(over, 0, tag + ': horizontal overflow ' + over);
    const wide = await page.evaluate(() => { const b = document.querySelector('.lab-body'); return [...b.querySelectorAll('*')].filter(e => !e.closest('.lk-scroll') && e.getBoundingClientRect().right > b.getBoundingClientRect().right + 1).length; });
    assert.equal(wide, 0, tag + ': elements wider than the lab body');
    assert.deepEqual(errs, [], tag + ': console errors');
    await c.close();
  }
  console.log(`ok  ${LAB}: browser smoke at 360, 1280 and 320 px, light and dark`);
} finally { await browser.close(); if (server) server.kill(); }
