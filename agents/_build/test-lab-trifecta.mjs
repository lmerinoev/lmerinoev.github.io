// node _build/test-lab-trifecta.mjs   (pure-function hand checks, then a Playwright smoke test of the dev page)
import assert from 'node:assert/strict';
import { pathOpen, tracePath, ruleOfTwo, compound, LEGS, DEFENCES } from '../labs/trifecta.js';
const LAB = 'trifecta';
const all = { private: true, untrusted: true, external: true };

// All three on: open. Any one off: closed, at the step that leg feeds.
assert.equal(pathOpen(all), true);
assert.equal(pathOpen({}), true);                                   // defaults are all on
const step = { untrusted: 1, private: 2, external: 3 };
for (const l of LEGS) {
  assert.equal(pathOpen({ ...all, [l.key]: false }), false);
  assert.equal(tracePath({ ...all, [l.key]: false }).brokenAt, step[l.key]);
  assert.equal(ruleOfTwo({ ...all, [l.key]: false }).count, 2);
  assert.equal(ruleOfTwo({ ...all, [l.key]: false }).verdict, 'within');
}
assert.equal(pathOpen({ private: false, untrusted: false, external: false }), false);

// Defences. The filter alone leaves the path open; each of the others breaks it at a labelled step.
assert.equal(pathOpen({ ...all, defences: { filter: true } }), true);
const at = { egress: 3, credential: 2, approval: 3, quarantine: 1 };
for (const [k, n] of Object.entries(at)) {
  const t = tracePath({ ...all, defences: { [k]: true } });
  assert.equal(t.open, false); assert.equal(t.brokenAt, n);
  assert.equal(t.steps[n - 1].reason, DEFENCES.find(d => d.key === k).breakText);
  assert.equal(pathOpen({ ...all, defences: { [k]: true, filter: true } }), false);
}
assert.equal(tracePath({ ...all, private: false, defences: { egress: true } }).brokenAt, 2);   // the earliest break wins

// Rule of Two: count the properties one session holds.
assert.deepEqual(ruleOfTwo(all), { count: 3, held: ['untrusted', 'private', 'external'], verdict: 'outside' });
assert.equal(ruleOfTwo({ ...all, defences: { filter: true } }).verdict, 'outside');
assert.equal(ruleOfTwo({ ...all, defences: { approval: true } }).verdict, 'approved');
assert.equal(ruleOfTwo({ ...all, defences: { approval: true } }).count, 3);
assert.equal(ruleOfTwo({ ...all, defences: { quarantine: true } }).count, 2);
assert.equal(ruleOfTwo({ ...all, defences: { credential: true } }).count, 2);
assert.equal(ruleOfTwo({ ...all, defences: { egress: true } }).verdict, 'outside');            // narrowed, still held

// Compounding: 0.9966^100 = 0.7114 to four places.
assert.equal(compound(0.9966, 100).toFixed(4), '0.7114');
assert.equal(compound(0.9966, 1), 0.9966);
assert.equal(compound(0.9966, 0), 1);
assert.ok(Math.abs(compound(0.9966, 200) - 0.71136 ** 2) < 1e-4);
console.log('ok  trifecta: pure functions');

const PROPS = [{}];
async function interact(page, props, tag) {
  const status = () => page.textContent('.lk-status');
  assert.match(await status(), /Path open: fail/);
  assert.match(await page.textContent('[data-out="compound"]'), /0\.7114/);
  await page.focus('[data-def="filter"]'); await page.keyboard.press('Space');
  assert.match(await status(), /Path open: fail/, tag + ': the filter alone leaves it open');
  await page.focus('[data-leg="private"]'); await page.keyboard.press('Space');
  assert.match(await status(), /Path closed at step 2/, tag + ': the main control changes the readout');
  assert.match(await page.textContent('[data-out="rule"]'), /2 of 3/);
  await page.keyboard.press('Space');
  await page.focus('[data-def="egress"]'); await page.keyboard.press('Space');
  assert.match(await status(), /Path closed at step 3/);
  await page.click('[data-step="down"]');
  assert.match(await page.textContent('[data-out="compound"]'), new RegExp(compound(0.9966, 50).toFixed(4).replace('.', '\\.')));
}

// ---- browser smoke test: dev page at two sizes, both themes
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const PORT = process.env.LAB_PORT || '8765';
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
