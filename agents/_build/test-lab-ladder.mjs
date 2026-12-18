// node _build/test-lab-ladder.mjs   (pure-function hand checks, then a Playwright smoke test of the dev page)
import assert from 'node:assert/strict';
import { recommend, nextQuestion, RUNGS, QUESTIONS, CHIPS } from '../labs/ladder.js';
const LAB = 'ladder';

assert.deepEqual(RUNGS.map(r => r.name), ['No model', 'Single call', 'Chain', 'Router', 'Parallel calls',
  'Orchestrator-workers', 'Evaluator-optimizer', 'Agent loop', 'Multi-agent']);
assert.equal(QUESTIONS.length, 6);

// The four chips.
const byChip = CHIPS.map(c => recommend(c.answers).key);
assert.equal(byChip[0], 'none');                                    // expand a short code
assert.ok(['single', 'router'].includes(byChip[1]));                // classify an issue
assert.equal(byChip[2], 'loop');                                    // fix issue #3
assert.ok(['orchestrator', 'multi'].includes(byChip[3]));           // ship issue #7
assert.deepEqual(byChip, ['none', 'single', 'loop', 'orchestrator']);

// "A fixed rule can do it" always returns no model, whatever the other five answers are.
for (let m = 0; m < 32; m++) {
  const a = { rule: true };
  QUESTIONS.slice(1).forEach((q, i) => { a[q.key] = !!(m >> i & 1); });
  assert.equal(recommend(a).key, 'none'); assert.equal(recommend(a).rung, 1);
}
// Every complete answer set gets a rung, a reason and an example; every rung is reachable.
const seen = new Set();
for (let m = 0; m < 32; m++) {
  const a = { rule: false };
  QUESTIONS.slice(1).forEach((q, i) => { a[q.key] = !!(m >> i & 1); });
  const r = recommend(a);
  assert.ok(r && r.why && r.example && RUNGS[r.index].key === r.key);
  seen.add(r.key);
}
assert.equal(seen.size, 8);
// The table, row by row.
const T = true, F = false;
assert.equal(recommend({ rule: F, samePath: T, parallel: T }).key, 'parallel');
assert.equal(recommend({ rule: F, samePath: T, parallel: F, fits: F }).key, 'chain');
assert.equal(recommend({ rule: F, samePath: F, toolDep: F, parallel: T }).key, 'orchestrator');
assert.equal(recommend({ rule: F, samePath: F, toolDep: F, parallel: F, check: T }).key, 'evaluator');
assert.equal(recommend({ rule: F, samePath: F, toolDep: F, parallel: F, check: F }).key, 'router');
assert.equal(recommend({ rule: F, samePath: F, toolDep: T, parallel: T, fits: F }).key, 'multi');
assert.equal(recommend({ rule: F, samePath: F, toolDep: T, parallel: F }).key, 'loop');
// Missing answers: no recommendation yet, and the next question is named.
assert.equal(recommend({}), null); assert.equal(nextQuestion({}), 'rule');
assert.equal(nextQuestion({ rule: F }), 'samePath');
assert.equal(nextQuestion({ rule: F, samePath: T }), 'parallel');   // a fixed path cannot depend on tool results
assert.equal(recommend({ rule: F, samePath: F, toolDep: T }), null);
console.log('ok  ladder: pure functions');

const PROPS = [{}];
async function interact(page, props, tag) {
  const value = () => page.textContent('[data-out="result"]');
  const want = ['No model', 'Single call', 'Agent loop', 'Orchestrator-workers'];
  for (let i = 0; i < 4; i++) {
    await page.click(`[data-chip="${i}"]`);
    assert.equal(await page.textContent('[data-out="result"] [data-value]'), want[i], tag + ': chip ' + i);
    assert.equal(await page.textContent('.lab-ladder-rungs .is-chosen span:nth-child(2)'), want[i]);
  }
  assert.equal(await page.locator('.lab-ladder-rungs .is-above').count(), 3);
  await page.click('[data-act="clear"]');
  assert.match(await value(), /Answer the question/);
  for (const key of ['No', 'No', 'Yes', 'No']) {                    // keyboard only: rule, samePath, toolDep, parallel
    await page.locator('[data-out="qs"] .lab-ladder-q:last-child input').first().focus();
    if (key === 'No') await page.keyboard.press('ArrowRight'); else await page.keyboard.press('Space');
  }
  assert.equal(await page.textContent('[data-out="result"] [data-value]'), 'Agent loop', tag + ': answering by keyboard');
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
