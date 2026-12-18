// node _build/test-lab-evalstats.mjs [--no-browser]
// Part 1: pure model functions against hand-checked values. Part 2: Playwright smoke test of the dev page.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  Z95, Z80, rng, drawPasses, se, wald, wilson, ruleOfThree, exactZeroBound, unpairedSE, pairedSE, rhoBounds,
  nPerArm, nPaired, mixMean, passPowK, passAtK,
} from '../labs/evalstats.js';

const LAB = 'evalstats';
const near = (x, y, tol = 5e-5, msg = '') => assert.ok(Math.abs(x - y) <= tol, `${msg} got ${x}, want ${y} (tol ${tol})`);
let checks = 0; const ok = (name, fn) => { fn(); checks += 1; console.log('ok  ' + name); };

ok('interval: 18 of 20 gives Wilson [0.6990, 0.9721] and Wald [0.7685, 1.0315], clipped to 1', () => {
  const wi = wilson(18, 20), w = wald(18, 20);
  near(wi.lo, 0.6990); near(wi.hi, 0.9721);
  near(w.lo, 0.7685); near(w.hi, 1.0315); assert.equal(w.ch, 1); near(w.cl, 0.7685); assert.equal(w.clipped, true);
  near(w.phat, 0.9, 1e-12); near(w.se, Math.sqrt(0.09 / 20), 1e-12);
  assert.equal(wald(14, 20).clipped, false);
});
ok('interval: Wilson bounds solve the score equation |p-hat - p| = z sqrt(p(1-p)/n)', () => {
  for (const [x, n] of [[18, 20], [14, 20], [0, 30], [30, 30], [44, 66], [1, 7]]) {
    const wi = wilson(x, n), ph = x / n;
    for (const b of [wi.lo, wi.hi]) near(Math.abs(ph - b), Z95 * Math.sqrt((b * (1 - b)) / n), 1e-9, `x=${x} n=${n}`);
  }
  assert.equal(wilson(0, 30).lo, 0); assert.equal(wilson(30, 30).hi, 1);
});
ok('interval: SE(0.673, 66) = 0.0577', () => { near(se(0.673, 66), 0.0577); near(se(0.5, 100), 0.05, 1e-12); });
ok('interval: rule of three at n = 30 is 0.10, exact bound 1 - 0.05^(1/30) = 0.0950', () => {
  near(ruleOfThree(30), 0.1, 1e-12); near(exactZeroBound(30), 0.0950);
  near((1 - exactZeroBound(30)) ** 30, 0.05, 1e-12);        // P(0 events in 30 | rate = bound) = 0.05
  near(wald(0, 30).se, 0, 1e-12);                            // Wald collapses to zero width at x = 0
});
ok('compare: 0.673 vs 0.658 on 66 tasks: unpaired SE 0.0821 and z 0.18; paired at rho 0.5 SE 0.0581 and z 0.26', () => {
  const su = unpairedSE(0.673, 0.658, 66), sp = pairedSE(0.673, 0.658, 66, 0.5);
  // By hand: (0.220071 + 0.225036) / 66 = 0.00674405; sqrt = 0.08212. The assignment sheet prints 0.0822;
  // the formula gives 0.0821 to four places (0.082 to three, as the syllabus says).
  near(su, 0.08212, 1e-5); near(su, 0.082, 5e-4); near(0.015 / su, 0.18, 5e-3);
  // By hand: vA = 0.220071, vB = 0.225036, sqrt(vA vB) = 0.222540; (0.445107 - 0.222540) / 66 = 0.00337223; sqrt = 0.05807.
  // The assignment sheet prints 0.0582 for this; the formula gives 0.0581 to four places. z rounds to 0.26 either way.
  near(sp, 0.05807, 1e-5); near(0.015 / sp, 0.26, 5e-3);
  near(pairedSE(0.673, 0.658, 66, 0), su, 1e-12);            // rho = 0 is the unpaired case
  near(pairedSE(0.6, 0.6, 50, 1), 0, 1e-9);                  // identical outcomes: no variance in the difference
});
ok('compare: paired SE matches the variance of per-task differences from a joint table', () => {
  const pA = 0.7, pB = 0.6, n = 40;
  for (const p11 of [0.42, 0.5, 0.58]) {                     // P(both pass); the rest of the 2 x 2 table follows
    const p10 = pA - p11, p01 = pB - p11, rho = (p11 - pA * pB) / Math.sqrt(pA * (1 - pA) * pB * (1 - pB));
    const varD = p10 + p01 - (p10 - p01) ** 2;               // Var(A_i - B_i), outcomes in {-1, 0, 1}
    near(pairedSE(pA, pB, n, rho), Math.sqrt(varD / n), 1e-12);
  }
  const rb = rhoBounds(0.7, 0.6);                            // P11 between 0.3 and 0.6
  near(rb.hi, (0.6 - 0.42) / Math.sqrt(0.21 * 0.24), 1e-12); near(rb.lo, (0.3 - 0.42) / Math.sqrt(0.21 * 0.24), 1e-12);
  near(rhoBounds(0.5, 0.5).hi, 1, 1e-12);
});
ok('compare: 0.70 vs 0.75 needs about 1,248 tasks per arm unpaired', () => {
  near(Z95 + Z80, 2.8016, 1e-12);
  near(nPerArm(0.7, 0.75), 1247.98, 0.01); assert.equal(Math.ceil(nPerArm(0.7, 0.75)), 1248);
  near(nPaired(0.7, 0.75, 0), nPerArm(0.7, 0.75), 1e-9); assert.ok(nPaired(0.7, 0.75, 0.5) < 0.52 * nPerArm(0.7, 0.75));
  assert.equal(nPerArm(0.7, 0.7), Infinity);
});
ok('repeat: p = 0.9, k = 8 gives pass^k 0.4305; mixing raises pass^k and lowers pass@k', () => {
  near(passPowK(1, 0.9, 0.2, 8), 0.4305); near(passAtK(1, 0.9, 0.2, 8), 1 - 0.1 ** 8, 1e-12);
  // By hand, m = 0.5, easy 0.95, hard 0.45, k = 2: pass^2 = 0.5*0.9025 + 0.5*0.2025 = 0.5525; pass@2 = 1 - (0.5*0.0025 + 0.5*0.3025) = 0.8475
  near(mixMean(0.5, 0.95, 0.45), 0.7, 1e-12); near(passPowK(0.5, 0.95, 0.45, 2), 0.5525, 1e-12); near(passAtK(0.5, 0.95, 0.45, 2), 0.8475, 1e-12);
  for (let k = 2; k <= 20; k += 1) {
    assert.ok(passPowK(0.5, 0.95, 0.45, k) > 0.7 ** k); assert.ok(passAtK(0.5, 0.95, 0.45, k) < 1 - 0.3 ** k);
  }
  near(passPowK(0.3, 0.8, 0.4, 1), mixMean(0.3, 0.8, 0.4), 1e-12); near(passAtK(0.3, 0.8, 0.4, 1), mixMean(0.3, 0.8, 0.4), 1e-12);
});
ok('rng(seed) is deterministic, uniform on [0, 1), and seeds differ', () => {
  const a = rng(42), b = rng(42), c = rng(43);
  const A = Array.from({ length: 1000 }, a), B = Array.from({ length: 1000 }, b), C = Array.from({ length: 1000 }, c);
  assert.deepEqual(A, B); assert.notDeepEqual(A, C);
  assert.ok(A.every((u) => u >= 0 && u < 1));
  near(A.reduce((s, u) => s + u, 0) / 1000, 0.5, 0.03);
  assert.equal(drawPasses(rng(7), 20, 0.7), drawPasses(rng(7), 20, 0.7));
  assert.equal(drawPasses(rng(7), 20, 1), 20); assert.equal(drawPasses(rng(7), 20, 0), 0);
  const g = rng(20261217); let hits = 0;                     // coverage of the Wilson interval over 2,000 seeded draws of n = 20 at p = 0.7
  for (let i = 0; i < 2000; i += 1) { const wi = wilson(drawPasses(g, 20, 0.7), 20); if (wi.lo <= 0.7 && 0.7 <= wi.hi) hits += 1; }
  assert.ok(hits / 2000 > 0.92 && hits / 2000 < 0.99, `Wilson coverage ${hits / 2000}`);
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
    { props: { p: 0.7, n: 20 }, first: '0.7000', view: 'interval' },
    { props: { p: 0.7, n: 66, mode: 'compare' }, first: '-0.050', view: 'compare' },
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
    assert.equal(await page.locator('.lab-body .SegmentedControl [aria-current="true"]').getAttribute('data-seg'), c.view, `${tag}: opening view`);
    const text = () => page.locator('.lab-body [data-out]').textContent();
    const go = async (v) => { await page.locator(`.lab-body .SegmentedControl [data-seg="${v}"]`).click(); await page.waitForSelector(`.lab-body .SegmentedControl [data-seg="${v}"][aria-current="true"]`); };
    // interval: steppers, then the primary action
    await go('interval');
    const n = c.props.n;
    await page.locator('.lab-body [data-stepper][data-k="x"] button[data-step="up"]').focus();
    await page.keyboard.press('Enter');
    assert.equal(await value(), ((Math.round(0.7 * n) + 1) / n).toFixed(4), `${tag}: the passes stepper changes the estimate`);
    const seq = [];
    for (let i = 0; i < 22; i += 1) { await page.locator('.lab-body button[data-act="draw"]').click(); seq.push(await value()); }
    assert.ok(new Set(seq).size > 3, `${tag}: draws move the estimate`);
    assert.equal(await page.locator('.lab-body [data-plot] svg path.chart-whisker').count(), 20, `${tag}: the last 20 draws are kept`);
    assert.ok((await overflow()) <= 0, `${tag}: horizontal overflow after draws`);
    await page.locator('.lab-body button[data-act="clear"]').click();
    const again = [];
    for (let i = 0; i < 22; i += 1) { await page.locator('.lab-body button[data-act="draw"]').click(); again.push(await value()); }
    assert.deepEqual(again, seq, `${tag}: the seeded generator replays the same draws`);
    for (let i = 0; i < n + 2; i += 1) { const up = page.locator('.lab-body [data-stepper][data-k="x"] button[data-step="up"]'); if (await up.isDisabled()) break; await up.click(); }
    assert.match(await text(), /Rule of three/, `${tag}: rule of three at x = n`);
    assert.ok((await overflow()) <= 0, `${tag}: horizontal overflow with the notes shown`);
    // compare: presets and a slider
    await go('compare');
    await page.locator('.lab-body button[data-act="pre1"]').click();
    assert.match(await text(), /1,248/, `${tag}: 0.70 vs 0.75 needs 1,248 per arm`);
    await page.locator('.lab-body button[data-act="pre2"]').click();
    const t2 = await text();
    assert.ok(t2.includes('0.0821') && t2.includes('0.18') && t2.includes('0.0581') && t2.includes('0.26'), `${tag}: the 66-task worked case`);
    const b4 = await value();
    await page.locator('.lab-body input[data-k="pA"]').focus();
    for (let i = 0; i < 5; i += 1) await page.keyboard.press('ArrowRight');
    assert.notEqual(await value(), b4, `${tag}: a pass-rate slider changes the difference`);
    assert.ok((await overflow()) <= 0, `${tag}: horizontal overflow on compare`);
    // repeat
    await go('repeat');
    const b5 = await value();
    await page.locator('.lab-body [data-stepper][data-k="k"] button[data-step="up"]').click();
    assert.notEqual(await value(), b5, `${tag}: k changes pass^k`);
    assert.ok((await overflow()) <= 0, `${tag}: horizontal overflow on repeat`);
    assert.deepEqual(errs, [], `${tag}: console errors`);
    pages += 1;
    await ctx.close();
  }
  console.log(`smoke: ${pages} page loads at 320, 360 and 1280 px, light and dark: no console errors, no horizontal overflow, controls change readouts`);
} finally {
  await browser.close();
  if (server) server.kill();
}
