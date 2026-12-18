// node _build/test-lab-reliability.mjs [--no-browser]
// Part 1: pure model functions against hand-checked values. Part 2: Playwright smoke test of the dev page.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { taskSuccess, halfLife, firstBelowHalf, geomSum, attempt, retry, retryLimit } from '../labs/reliability.js';

const LAB = 'reliability';
const near = (x, y, tol = 5e-5, msg = '') => assert.ok(Math.abs(x - y) <= tol, `${msg} got ${x}, want ${y} (tol ${tol})`);
let checks = 0; const ok = (name, fn) => { fn(); checks += 1; console.log('ok  ' + name); };

ok('chain: 0.95^20 = 0.3585, 0.99^20 = 0.8179, 0.98^30 = 0.5455', () => {
  near(taskSuccess(0.95, 20), 0.3585); near(taskSuccess(0.99, 20), 0.8179); near(taskSuccess(0.98, 30), 0.5455);
  near(taskSuccess(0.99, 50), 0.6050); assert.equal(taskSuccess(0.9, 0), 1);
});
ok('chain: half-life ln 0.5 / ln p, and the first whole n below 0.5', () => {
  near(halfLife(0.95), 13.5134, 1e-4); assert.equal(firstBelowHalf(0.95), 14);
  near(halfLife(0.99), 68.9676, 1e-4); assert.equal(firstBelowHalf(0.99), 69);
  assert.equal(halfLife(1), Infinity); assert.equal(firstBelowHalf(1), Infinity);
  assert.equal(firstBelowHalf(Math.SQRT1_2), 3);            // p^2 = 0.5 exactly (to rounding) is not below 0.5
  for (const p of [0.8, 0.873, 0.9, 0.95, 0.999]) {
    const n = firstBelowHalf(p);
    assert.ok(taskSuccess(p, n) < 0.5 && taskSuccess(p, n - 1) >= 0.5, `first below half at p=${p}`);
  }
});
ok('retry: pi=0.5, p=0.6, a=0.1, b=0: precision 0.8108 at k=1, 0.46875 and completion 1 in the limit', () => {
  const s = { p: 0.6, pi: 0.5, a: 0.1, b: 0 };
  const r1 = retry({ ...s, k: 1 });
  near(r1.precision, 0.8108); near(r1.precision, 0.3 / 0.37, 1e-12); near(r1.completion, 0.37, 1e-12); near(r1.attempts, 1, 1e-12);
  const lim = retryLimit(s);
  near(lim.precision, 0.46875, 1e-12); near(lim.completion, 1, 1e-12);
  const big = retry({ ...s, k: 2000 });
  near(big.precision, lim.precision, 1e-9); near(big.completion, lim.completion, 1e-9);
  let prev = Infinity;                                       // precision falls monotonically in k
  for (let k = 1; k <= 20; k += 1) { const pr = retry({ ...s, k }).precision; assert.ok(pr < prev); prev = pr; }
  // the m07 preset, k = 5, by hand: 0.5*(0.6/0.64)(1-0.36^5) = 0.46592; wrong 0.5*(0.04/0.64)(1-0.36^5) = 0.03106;
  // unsolvable 0.5*(1-0.9^5) = 0.20476; completion 0.70173; precision 0.46592/0.70173 = 0.6640
  near(retry({ ...s, k: 5 }).precision, 0.6640); near(retry({ ...s, k: 5 }).completion, 0.7017);
});
ok('retry: pi=1, p=0.6, a=0.1, b=0: precision 0.9375 at every k', () => {
  for (let k = 1; k <= 20; k += 1) near(retry({ p: 0.6, pi: 1, a: 0.1, b: 0, k }).precision, 0.9375, 1e-12);
  near(retryLimit({ p: 0.6, pi: 1, a: 0.1, b: 0 }).precision, 0.9375, 1e-12);
});
ok('retry: a = 0 gives precision 1 and completion pi(1-(1-p)^k)', () => {
  for (const pi of [0.3, 0.5, 1]) for (const p of [0.2, 0.6, 0.95]) for (const k of [1, 3, 20]) {
    const r = retry({ p, pi, a: 0, b: 0, k });
    near(r.precision, 1, 1e-12); near(r.completion, pi * (1 - (1 - p) ** k), 1e-12);
    near(r.attempts, pi * (1 - (1 - p) ** k) / p + (1 - pi) * k, 1e-12);    // unsolvable tasks burn all k attempts
  }
});
ok('retry: formula pieces, expected attempts and edge cases', () => {
  const { c, w, h } = attempt(0.6, 0.1, 0.2);
  near(c, 0.48, 1e-12); near(w, 0.04, 1e-12); near(h, 0.52, 1e-12);
  near(geomSum(0.5, 3), 1.75, 1e-12); assert.equal(geomSum(0, 7), 7); near(geomSum(1, 9), 1, 1e-12);
  const none = retry({ p: 0.6, pi: 0, a: 0, b: 0, k: 4 });   // nothing is ever accepted
  assert.equal(none.completion, 0); assert.ok(Number.isNaN(none.precision)); assert.equal(none.attempts, 4);
  const lim0 = retryLimit({ p: 0.6, pi: 0.5, a: 0, b: 0 });  // unsolvable tasks never accept when a = 0
  near(lim0.completion, 0.5, 1e-12); near(lim0.precision, 1, 1e-12);
});
ok('retry: closed form agrees with a direct walk over the attempt tree', () => {
  for (const s of [{ p: 0.6, pi: 0.5, a: 0.1, b: 0 }, { p: 0.35, pi: 0.8, a: 0.25, b: 0.15 }, { p: 0.9, pi: 0.2, a: 0.05, b: 0.3 }]) {
    for (const k of [1, 2, 5, 13]) {
      let ac = 0, aw = 0, att = 0;
      for (const [weight, p] of [[s.pi, s.p], [1 - s.pi, 0]]) {
        let alive = 1;                                       // P(no accept so far)
        for (let j = 1; j <= k; j += 1) {
          att += weight * alive;                             // attempt j happens iff no accept before it
          ac += weight * alive * p * (1 - s.b); aw += weight * alive * (1 - p) * s.a;
          alive *= 1 - p * (1 - s.b) - (1 - p) * s.a;
        }
      }
      const r = retry({ ...s, k });
      near(r.acceptedCorrect, ac, 1e-12); near(r.acceptedWrong, aw, 1e-12); near(r.attempts, att, 1e-12);
      near(r.completion, ac + aw, 1e-12);
    }
  }
});
console.log(`${checks} model checks passed`);

/* ---------- browser smoke test ---------- */
if (process.argv.includes('--no-browser')) process.exit(0);
const PORT = Number(process.env.LAB_PORT || 8772);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = `http://127.0.0.1:${PORT}/labs/_dev.html`;
const up = () => fetch(base).then((r) => r.ok, () => false);
let server = null;
if (!(await up())) {
  server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  for (let i = 0; i < 40 && !(await up()); i += 1) await new Promise((r) => setTimeout(r, 150));
}
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }).catch(() => chromium.launch({ args: ['--no-sandbox'] }));
let pages = 0;
try {
  const cases = [
    { props: { p: 0.95, n: 20 }, first: '0.3585', key: 'ArrowRight' },
    { props: { p: 0.6, n: 1, a: 0.1, k: 5 }, first: null, key: 'ArrowLeft' },
    { props: { p: 0.99, n: 50 }, first: '0.6050', key: 'ArrowLeft' },
  ];
  for (const [w, h] of [[320, 740], [360, 740], [1280, 800]]) for (const theme of ['light', 'dark']) for (const c of cases) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: theme, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    const errs = [];
    // 404s for files outside labs/ (favicon, app icons) belong to the dev page, not to this lab
    page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && (!/status of 404/.test(m.text()) || /\/labs\//.test(m.location().url))) errs.push('CONSOLE ' + m.text() + ' ' + m.location().url); });
    await page.goto(`${base}?lab=${LAB}&props=${encodeURIComponent(JSON.stringify(c.props))}&predict=&theme=${theme}&width=${Math.min(w, 880)}`, { waitUntil: 'load' });
    await page.waitForSelector('.lab-body [data-value]');
    const tag = `${w}px ${theme} ${JSON.stringify(c.props)}`;
    const value = () => page.locator('.lab-body [data-value]').first().textContent();
    const overflow = () => page.evaluate(() => {
      const body = document.querySelector('.lab-body'); let worst = document.documentElement.scrollWidth - window.innerWidth;
      const edge = body.getBoundingClientRect().right;
      body.querySelectorAll('*').forEach((el) => { if (!el.closest('.lk-scroll') || el.classList.contains('lk-scroll')) worst = Math.max(worst, el.getBoundingClientRect().right - edge); });
      return Math.round(worst);
    });
    const before = await value();
    if (c.first) assert.equal(before, c.first, `${tag}: opening readout`);
    assert.ok((await overflow()) <= 0, `${tag}: horizontal overflow ${await overflow()}px`);
    const panel = await page.locator('.lab-body .SegmentedControl [aria-current="true"]').getAttribute('data-seg');
    assert.equal(panel, c.props.a > 0 || c.props.k > 1 ? 'retry' : 'chain', `${tag}: opening panel`);
    await page.locator('.lab-body input[type="range"]').first().focus();   // the main control, driven from the keyboard
    for (let i = 0; i < 5; i += 1) await page.keyboard.press(c.key);
    const after = await value();
    assert.notEqual(after, before, `${tag}: main control changes the main readout`);
    await page.locator('.lab-body .SegmentedControl [aria-current="false"]').focus();
    await page.keyboard.press('Space');                                    // the other panel
    await page.waitForFunction((p) => document.querySelector('.lab-body .SegmentedControl [aria-current="true"]').dataset.seg !== p, panel);
    assert.ok((await overflow()) <= 0, `${tag}: horizontal overflow on the second panel`);
    if (panel === 'chain') {                                               // now on retry: the stepper works
      const b4 = await value();
      await page.locator('.lab-body [data-stepper] button[data-step="up"]').click();
      assert.notEqual(await value(), b4, `${tag}: attempt cap changes completion`);
    }
    assert.deepEqual(errs, [], `${tag}: console errors`);
    pages += 1;
    await ctx.close();
  }
  console.log(`smoke: ${pages} page loads at 320, 360 and 1280 px, light and dark: no console errors, no horizontal overflow, controls change readouts`);
} finally {
  await browser.close();
  if (server) server.kill();
}
