// Tests for labs/loop.js. Run: node _build/test-lab-loop.mjs [--port=8765] [--no-browser]
import assert from 'node:assert/strict';
import { createRequire } from 'module';
import { script, contextAfter, cost, account, requestAt, finalState, FAULTS, WINDOW, SYS_PROMPT, TOOL_SPECS, TASK }
  from '../labs/loop.js';

const near = (a, b, eps = 1e-12) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
let n = 0; const ok = name => { n++; console.log('ok', n, name); };

// cost: hand-checked. (1000*3 + 2000*0.3 + 100*15) / 1e6 = 5100 / 1e6
near(cost(1000, 2000, 100, 3), 0.0051);
near(cost(1000, 2000, 100, { input: 3, cached: 0.3, output: 15 }), 0.0051);
near(cost(1000, 2000, 100, 0), 0);
near(cost(1e6, 0, 0, 2.5), 2.5);
ok('cost formula');

// watch: seven model calls, hand-summed. base = 70 + 1410 + 220 = 1700
const w = script('watch');
assert.equal(SYS_PROMPT + TOOL_SPECS + TASK, 1700);
assert.deepEqual(w.map(s => s.tool), ['list_dir', 'read_file', 'run_tests', 'read_file', 'write_file', 'run_tests', null]);
const aw = account(w, 3);
assert.deepEqual(aw.map(r => r.sent), [1700, 1778, 3256, 3906, 5142, 6406, 6510]);
assert.deepEqual(aw.map(r => r.cached), [0, 1700, 1778, 3256, 3906, 5142, 6406]);
assert.deepEqual(aw.map(r => r.input), [1700, 78, 1478, 650, 1236, 1264, 104]);
near(aw[0].cost, 0.00582);      // (1700*3 + 48*15) / 1e6
near(aw[1].cost, 0.001614);     // (78*3 + 1700*0.3 + 58*15) / 1e6
assert.equal(aw[6].cumTokens, 30252);   // 28,698 sent + 1,554 output
assert.equal(contextAfter(w).total, 6582);
assert.equal(finalState(w).stop, 'done');
assert.ok(finalState(w).accepted && finalState(w).correct);
ok('watch script and hand-summed tokens');

// every script: totals are the sum of the parts at every step and phase; cumulative = sum of steps
const all = [['watch', 'none', false], ...FAULTS.map(f => ['faults', f, false]), ['verify', 'none', false], ['verify', 'none', true]];
for (const [mode, fault, v] of all) {
  const s = script(mode, fault, v), a = account(s, 3);
  let cumT = 0, cumC = 0, hist = 0;
  s.forEach((st, i) => {
    for (let ph = 0; ph <= 5; ph++) {
      const c = contextAfter(s.slice(0, i + 1), ph);
      assert.equal(c.total, c.system + c.task + c.history + c.added);
      assert.equal(c.history, hist);
      assert.equal(c.added, (ph >= 1 ? st.out : 0) + (ph >= 4 ? st.obs : 0));
      assert.equal(c.free, WINDOW - c.total);
      assert.ok(c.total <= WINDOW, 'fits the window');
    }
    const r = a[i];
    assert.equal(r.sent, 1700 + hist);
    assert.equal(r.tokens, r.input + r.cached + r.output);
    assert.equal(r.input + r.cached, r.sent);
    near(r.cost, cost(r.input, r.cached, r.output, 3));
    cumT += r.tokens; cumC += r.cost;
    assert.equal(r.cumTokens, cumT); near(r.cumCost, cumC);
    const q = requestAt(s, i);
    assert.equal(q.total, r.sent, 'raw request sizes sum to the tokens sent');
    assert.equal(q.messages[0].role, 'system'); assert.equal(q.messages[1].role, 'user');
    hist += st.out + st.obs;
    assert.equal(st.n, i + 1);
    assert.equal(!!st.stop, i === s.length - 1, 'only the last step stops');
  });
  near(finalState(s, 3).cost, cumC); assert.equal(finalState(s).tokens, cumT);
}
ok('token totals equal the sum of parts; cumulative cost equals the sum of step costs');

// faults: expected stop reason or recovery
const F = f => script('faults', f), base = finalState(F('none'));
assert.deepEqual(F('none').map(s => s.call), w.map(s => s.call));
let f = F('timeout'), fs = finalState(f);
assert.equal(fs.stop, 'done'); assert.ok(fs.correct); assert.equal(fs.steps, 7);
assert.equal(f[4].attempts, 2); assert.equal(f[4].applied, 1); assert.equal(fs.applied, 1);
assert.equal(fs.tokens, base.tokens, 'a ledger no-op adds no tokens');
f = F('malformed'); fs = finalState(f);
assert.equal(fs.stop, 'done'); assert.ok(fs.correct); assert.equal(fs.steps, 8); assert.equal(fs.badCalls, 1);
assert.equal(f[3].policy, 'bad'); assert.equal(f[3].ran, false); assert.match(f[3].result, /^error: /);
assert.equal(f[4].call, 'read_file("shortlink/api.py")');
assert.equal(fs.tokens - base.tokens, 3906 + 54 + 92 * 4, 'one extra call (3,906 sent + 54 out), then 92 more tokens in each of 4 later requests');
f = F('http429'); fs = finalState(f);
assert.equal(fs.stop, 'done'); assert.equal(f[2].retries, 2); assert.equal(f[2].waitMs, 3000);
assert.equal(fs.tokens, base.tokens, 'a 429 bills no tokens');
f = F('denial'); fs = finalState(f);
assert.equal(fs.stop, 'done'); assert.ok(fs.correct); assert.equal(fs.denials, 1); assert.equal(fs.steps, 8);
assert.equal(f[4].policy, 'deny'); assert.equal(f[4].ran, false); assert.match(f[4].result, /^denied: /);
assert.match(f[4].call, /tests\//); assert.equal(f[5].fix, 'right');
f = F('stepcap'); fs = finalState(f);
assert.equal(fs.stop, 'step_cap'); assert.equal(fs.steps, 4); assert.ok(!fs.accepted && !fs.correct);
assert.equal(script('faults', 'bogus').fault, 'none');
assert.equal(script('watch', 'stepcap').length, 7, 'faults apply only in faults mode');
ok('each fault gives the expected stop reason or recovery');

// verify: off = accepted but wrong; on = accepted and correct, with more tokens
const off = finalState(script('verify', 'none', false)), on = finalState(script('verify', 'none', true));
assert.ok(off.accepted && !off.correct); assert.equal(off.stop, 'done'); assert.equal(off.steps, 8); assert.equal(off.denials, 1);
assert.ok(on.accepted && on.correct); assert.equal(on.stop, 'done'); assert.equal(on.steps, 11);
assert.ok(on.tokens > off.tokens && on.cost > off.cost);
const von = script('verify', 'none', true);
assert.equal(von[7].verify, 'fail'); assert.equal(von[10].verify, 'pass'); assert.equal(von[7].stop, null);
assert.equal(requestAt(von, 8).messages.at(-1).role, 'user', 'the failed verdict returns as a user message');
ok('verify off is accepted-but-wrong, on is accepted-and-correct and costs more');

// ---- browser smoke test ----------------------------------------------------
if (!process.argv.includes('--no-browser')) {
  const port = (process.argv.find(a => a.startsWith('--port=')) || '--port=8765').slice(7);
  const require = createRequire('/opt/npm-tools/node_modules/');
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }).catch(() => chromium.launch({ args: ['--no-sandbox'] }));
  for (const [wd, ht] of [[360, 740], [1280, 800], [320, 640]]) for (const theme of ['light', 'dark']) for (const mode of ['watch', 'faults', 'verify']) {
    const page = await (await browser.newContext({ viewport: { width: wd, height: ht } })).newPage();
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    // a failed resource is reported through its response, so a 404 outside the lab (the app's favicon) is not ours
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    page.on('response', r => { if (r.status() >= 400 && /\/labs\/|labkit|\/js\//.test(r.url())) errs.push(r.status() + ' ' + r.url()); });
    const props = encodeURIComponent(JSON.stringify({ scenario: 'fix-test', mode, junk: 1 }));
    await page.goto(`http://localhost:${port}/labs/_dev.html?lab=loop&props=${props}&predict=&theme=${theme}${wd < 600 ? '&width=' + wd : ''}`, { waitUntil: 'load' });
    await page.waitForSelector('.lab-body .lk-controls');
    const read = () => page.$eval('.lab-body [data-el="meterRead"]', e => e.textContent);
    const before = await read();
    const stepBtn = page.locator('.lab-body .btn-primary');
    await stepBtn.click(); await stepBtn.click();
    assert.notEqual(await read(), before, 'Step changes the context readout');
    if (mode === 'faults') {
      await page.selectOption('.lab-body select', 'stepcap');
      for (let i = 0; i < 30 && !(await stepBtn.isDisabled()); i++) await stepBtn.click();
      assert.match(await page.textContent('.lab-body .lk-status'), /step_cap/);
      await page.click('.lab-body summary');
    } else {
      if (mode === 'verify') await page.locator('.lab-body .ToggleSwitch-track').click();
      for (let i = 0; i < 80 && !(await stepBtn.isDisabled()); i++) await stepBtn.click();
      assert.match(await page.textContent('.lab-body .lk-status'), /Stopped: done/);
      if (mode === 'verify') assert.match(await page.textContent('.lab-body [data-el="end"]:not([hidden])'), /Accepted and correct/);
    }
    await page.waitForTimeout(150);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(over <= 0, `horizontal overflow ${over}px at ${wd} ${theme} ${mode}`);
    assert.deepEqual(errs, [], `console errors at ${wd} ${theme} ${mode}`);
    await page.context().close();
  }
  await browser.close();
  ok('browser smoke: 360, 1280 and 320 wide, light and dark, three modes');
}
console.log(`loop: all ${n} groups passed`);
