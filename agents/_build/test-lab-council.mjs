// node _build/test-lab-council.mjs [--no-browser]
// Part 1: pure model functions against hand-checked values. Part 2: Playwright smoke test of the dev page.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { caught, caughtWithOutsider, naiveIndependent, ceiling, binom, majority, singleVoter, majorityMix, majorityLimit } from '../labs/council.js';

const LAB = 'council';
const near = (x, y, tol = 5e-5, msg = '') => assert.ok(Math.abs(x - y) <= tol, `${msg} got ${x}, want ${y} (tol ${tol})`);
let checks = 0; const ok = (name, fn) => { fn(); checks += 1; console.log('ok  ' + name); };

ok('reviewers: s=0.3, q=0.5 gives 0.6125 (k=3), 0.65625 (k=4), 0.6993 (k=10)', () => {
  near(caught(3, 0.5, 0.3), 0.6125, 1e-12); near(caught(4, 0.5, 0.3), 0.65625, 1e-12); near(caught(10, 0.5, 0.3), 0.6993);
  for (let k = 1; k <= 10; k += 1) assert.ok(caught(k, 0.5, 0.3) < 0.7);       // never passes the ceiling 1 - s
  near(ceiling(0.3), 0.7, 1e-12); near(caught(1, 0.5, 0.3), 0.35, 1e-12);
});
ok('reviewers: outsider at k=4, q2=0.5 gives 0.7(1-0.5^3*0.5) + 0.3*0.5 = 0.80625', () => {
  near(caughtWithOutsider(4, 0.5, 0.3, 0.5), 0.80625, 1e-12);
  near(caughtWithOutsider(1, 0.5, 0.3, 0.4), 0.4, 1e-12);                       // the only reviewer is the outsider
  near(caughtWithOutsider(4, 0.5, 0, 0.5), caught(4, 0.5, 0), 1e-12);           // no blind spot and q2 = q: the swap changes nothing
  near(ceiling(0.3, 0.5), 0.85, 1e-12); near(caughtWithOutsider(60, 0.5, 0.3, 0.5), 0.85, 1e-9);
});
ok('reviewers: the independent-miss figure 1-(1-q(1-s))^k overstates the catch rate', () => {
  near(naiveIndependent(3, 0.5, 0.3), 1 - 0.65 ** 3, 1e-12); near(naiveIndependent(3, 0.5, 0.3), 0.7254);
  near(naiveIndependent(1, 0.5, 0.3), caught(1, 0.5, 0.3), 1e-12);              // one reviewer: the two agree
  for (const s of [0.1, 0.3, 0.6]) for (const q of [0.2, 0.5, 0.9]) for (let k = 2; k <= 10; k += 1) assert.ok(naiveIndependent(k, q, s) > caught(k, q, s));
});
ok('reviewers: closed forms agree with enumeration over defect type and reviewer outcomes', () => {
  for (const [k, q, s, q2] of [[3, 0.5, 0.3, 0.5], [4, 0.35, 0.45, 0.8], [5, 0.7, 0.1, 0.2]]) {
    let fam = 0, mix = 0;
    for (const [w, blind] of [[s, true], [1 - s, false]]) {
      for (let mask = 0; mask < (1 << k); mask += 1) {                          // bit i set: reviewer i would catch a visible defect
        let pf = 1, pm = 1, hitF = false, hitM = false;
        for (let i = 0; i < k; i += 1) {
          const hit = (mask >> i) & 1;
          pf *= hit ? q : 1 - q; if (hit && !blind) hitF = true;
          if (i === 0) { pm *= hit ? q2 : 1 - q2; if (hit) hitM = true; }       // seat 0 is the outsider: the blind spot does not apply
          else { pm *= hit ? q : 1 - q; if (hit && !blind) hitM = true; }
        }
        if (hitF) fam += w * pf; if (hitM) mix += w * pm;
      }
    }
    near(caught(k, q, s), fam, 1e-12); near(caughtWithOutsider(k, q, s, q2), mix, 1e-12);
  }
});
ok('voting: Condorcet B(3,0.7)=0.784, B(5,0.7)=0.83692, B(3,0.4)=0.352', () => {
  near(majority(3, 0.7), 0.784, 1e-12); near(majority(5, 0.7), 0.83692, 1e-12); near(majority(3, 0.4), 0.352, 1e-12);
  near(majority(1, 0.37), 0.37, 1e-12); near(majority(15, 0.5), 0.5, 1e-12);
  near(binom(5, 2, 0.3), 0.3087, 1e-12);
  let t = 0; for (let j = 0; j <= 15; j += 1) t += binom(15, j, 0.62); near(t, 1, 1e-12);
});
ok('voting: mix e=0.7, pe=0.9, ph=0.3, n=5 against a brute-force enumeration', () => {
  const e = 0.7, pe = 0.9, ph = 0.3;
  const brute = (n) => {
    let acc = 0;
    for (const [w, p] of [[e, pe], [1 - e, ph]]) for (let mask = 0; mask < (1 << n); mask += 1) {
      let pr = 1, right = 0;
      for (let i = 0; i < n; i += 1) { if ((mask >> i) & 1) { pr *= p; right += 1; } else pr *= 1 - p; }
      if (2 * right > n) acc += w * pr;
    }
    return acc;
  };
  near(majorityMix(5, e, pe, ph), brute(5), 1e-12);
  near(majorityMix(5, e, pe, ph), 0.742932, 1e-9);          // by hand: 0.7 * 0.99144 + 0.3 * 0.16308
  for (const n of [1, 3, 7, 9, 11]) near(majorityMix(n, e, pe, ph), brute(n), 1e-12);
  near(singleVoter(e, pe, ph), 0.72, 1e-12); near(majorityMix(1, e, pe, ph), 0.72, 1e-12);
  near(majorityLimit(e, pe, ph), 0.7, 1e-12); near(majorityMix(15, e, pe, ph), 0.7, 0.02);
  assert.ok(majorityMix(5, e, pe, ph) < majority(5, 0.72)); // the independent figure at the same average is higher
  near(majorityLimit(0.4, 0.8, 0.5), 0.4 + 0.6 * 0.5, 1e-12);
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
    { props: { k: 3, q: 0.5, s: 0.3 }, first: '0.6125', key: 'ArrowRight' },
    { props: { k: 4, q: 0.5, s: 0.3, outsider: true }, first: '0.8063', key: 'ArrowLeft' },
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
    await page.locator('.lab-body input[type="range"]').first().focus();   // catch rate q, driven from the keyboard
    for (let i = 0; i < 3; i += 1) await page.keyboard.press(c.key);
    const after = await value();
    assert.notEqual(after, before, `${tag}: main control changes the main readout`);
    await page.locator('.lab-body [data-stepper] button[data-step="up"]').click();
    assert.notEqual(await value(), after, `${tag}: k changes P(caught)`);
    const b4 = await value();
    await page.locator('.lab-body button.ToggleSwitch-track').focus();
    await page.keyboard.press('Space');
    assert.notEqual(await value(), b4, `${tag}: the outsider switch changes P(caught)`);
    assert.ok((await overflow()) <= 0, `${tag}: horizontal overflow after the switch`);
    await page.locator('.lab-body .SegmentedControl [aria-current="false"]').focus();
    await page.keyboard.press('Space');                                    // the voting view
    await page.waitForFunction(() => document.querySelector('.lab-body .SegmentedControl [aria-current="true"]').dataset.seg === 'voting');
    assert.equal(await value(), '0.7429', `${tag}: voting opens on 0.7429`);
    await page.locator('.lab-body [data-stepper] button[data-step="up"]').click();
    assert.notEqual(await value(), '0.7429', `${tag}: n changes majority accuracy`);
    assert.ok((await overflow()) <= 0, `${tag}: horizontal overflow on the voting view`);
    assert.deepEqual(errs, [], `${tag}: console errors`);
    pages += 1;
    await ctx.close();
  }
  console.log(`smoke: ${pages} page loads at 320, 360 and 1280 px, light and dark: no console errors, no horizontal overflow, controls change readouts`);
} finally {
  await browser.close();
  if (server) server.kill();
}
