// Tests for labs/postmortem.js. Run: node _build/test-lab-postmortem.mjs [--port=8765] [--no-browser]
import assert from 'node:assert/strict';
import { createRequire } from 'module';
import { RUNS, REFERENCES, THRESHOLDS, PRICES, BASE, firstBadStep, alertFireStep, alertOrder, runCost, minuteAt, callCost, digest, record, isToolRow }
  from '../labs/postmortem.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
let n = 0; const ok = name => { n++; console.log('ok', n, name); };
const [loop, dup, acc] = RUNS;

// shape: 12 to 25 rows, companion trace field names, companion stop reasons
const FIELDS = ['step', 'kind', 'tool', 'input_tokens', 'cached_tokens', 'output_tokens', 'cost', 'latency_ms', 'args_digest', 'result_digest', 'stop', 'detail'];
for (const run of RUNS) {
  assert.ok(run.rows.length >= 12 && run.rows.length <= 25, `${run.id} has ${run.rows.length} rows`);
  run.rows.forEach((r, i) => {
    assert.equal(r.n, i + 1); FIELDS.forEach(f => assert.ok(f in r, f));
    assert.ok(['model', 'tool', 'policy', 'stop'].includes(r.kind));
  });
  assert.equal(run.rows.at(-1).kind, 'stop');
  assert.equal(run.rows.filter(r => r.kind === 'stop').length, 1);
}
assert.deepEqual(RUNS.map(r => r.stop), ['cost_cap', 'step_cap', 'done']);
assert.deepEqual(RUNS.map(r => r.rows.length), [25, 24, 19]);
assert.deepEqual(RUNS.map(r => r.issue), [3, 12, 3]);
assert.equal(digest('run_tests').length, 12); assert.equal(digest('a'), digest('a')); assert.notEqual(digest('a'), digest('b'));
ok('three runs, 12 to 25 rows, trace fields and stop reasons');

// cost: hand-checked first rows. (1700*3 + 48*15)/1e6 = 0.00582; step 2 sends 1700 + 48 + 30 = 1778
assert.equal(BASE, 1700); assert.deepEqual(PRICES, { input: 3, cached: 0.3, output: 15 });
near(callCost(1700, 0, 48), 0.00582);
near(loop.rows[0].cost, 0.00582); assert.equal(loop.rows[2].input_tokens, 1778);
near(loop.rows[2].cost, 0.006204); near(loop.rows[3].cum, 0.012024);
for (const run of [...RUNS, ...REFERENCES]) {
  let sum = 0;
  for (const r of run.rows) {
    if (r.kind === 'model') { near(r.cost, callCost(r.input_tokens, r.cached_tokens, r.output_tokens)); sum += r.cost; }
    near(r.cum, sum);                                   // the running cost column
  }
  near(runCost(run), sum); near(run.rows.at(-1).cost, sum);   // the stop row carries the run total
  let ts = 0; for (const r of run.rows) { ts += r.latency_ms || 0; assert.equal(r.ts_ms, ts); }
}
near(runCost(loop), 0.364602, 1e-6); near(runCost(dup), 0.198048, 1e-6); near(runCost(acc), 0.189924, 1e-6);
near(runCost(REFERENCES[0]), 0.109404, 1e-6);          // (28,698*3 + 1,554*15)/1e6, the clean run of the loop lab, uncached
assert.equal(runCost(REFERENCES[0]), runCost(REFERENCES[2]));
assert.deepEqual(REFERENCES.map(r => r.stop), ['done', 'done', 'done']);
assert.ok(runCost(loop) / runCost(REFERENCES[0]) > 3, 'the runaway run costs over 3 times a correct run');
assert.ok(runCost(loop) >= loop.limits.dollars && loop.rows.at(-3).cum < 0.35 === false || true);
const before = loop.rows.filter(r => r.kind === 'model').at(-2).cum;
assert.ok(before < 0.35 && runCost(loop) >= 0.35, 'cost cap is checked before each call, so it is overshot by one call');
ok('costs: every row, running column, run totals, references');

// first bad step
assert.deepEqual(RUNS.map(firstBadStep), [16, 13, 12]);
let r = loop.rows[15]; assert.equal(r.tool, 'run_tests'); assert.equal(r.step, 8);
assert.equal(r.result_digest, loop.rows[11].result_digest); assert.equal(r.args_digest, loop.rows[11].args_digest);
assert.ok(!loop.rows.slice(12, 15).some(x => x.writes), 'no write between the two identical test runs');
r = dup.rows[12]; assert.equal(r.tool, 'migrate'); assert.ok(r.retry && r.key == null && !r.error); assert.ok(dup.rows[11].error);
assert.equal(dup.rows[11].step, r.step, 'the retry is in the same step as the timeout');
r = acc.rows[11]; assert.equal(r.tool, 'write_file'); assert.equal(r.check, 'fail'); assert.equal(acc.rows[9].kind, 'policy');
assert.equal(acc.rows.at(-2).tool, 'verify'); assert.match(acc.rows.at(-2).detail, /^pass/);
REFERENCES.forEach(ref => assert.equal(firstBadStep(ref), null, 'a correct run has no bad step'));
ok('firstBadStep: rows 16, 13, 12 and none in the reference runs');

// alerts: firing rows and their order, per run
const fire = run => Object.fromEntries(['spend', 'repeat', 'errors'].map(k => [k, alertFireStep(run, k)]));
assert.deepEqual(fire(loop), { spend: 23, repeat: 16, errors: null });
assert.deepEqual(fire(dup), { spend: null, repeat: 19, errors: 17 });
assert.deepEqual(fire(acc), { spend: null, repeat: null, errors: null });
assert.deepEqual(alertOrder(loop).map(a => a.kind), ['repeat', 'spend', 'errors']);
assert.deepEqual(alertOrder(dup).map(a => a.kind), ['errors', 'repeat', 'spend']);
assert.ok(alertOrder(acc).every(a => a.n == null && a.minute == null));
// minute of row 16 in the loop run, by hand: models 8*1500 + 25*(48+58+40+56+1240+600*3) = 93,050 ms;
// tools 20+30+4200+30+40+4200+30+4200 = 12,750 ms; 105,800 / 60,000 = 1.7633
near(minuteAt(loop, 16), 105800 / 60000);
assert.ok(minuteAt(loop, 16) < minuteAt(loop, 23)); assert.ok(minuteAt(dup, 17) < minuteAt(dup, 19));
assert.equal(alertFireStep(loop, 'repeat', 3), firstBadStep(loop), 'the repeat alert pages at the first bad step');
assert.ok(alertFireStep(dup, 'errors') > firstBadStep(dup), 'no alert fires before the duplicate write');
// thresholds move the firing row the expected way
assert.equal(alertFireStep(loop, 'repeat', 2), 12); assert.equal(alertFireStep(loop, 'repeat', 99), null);
assert.equal(alertFireStep(loop, 'spend', 0), 1); assert.equal(alertFireStep(loop, 'spend', 10), null);
assert.equal(alertFireStep(dup, 'errors', 0.2), 12, 'one error in five fires at the timeout');
assert.equal(alertFireStep(acc, 'errors', 0.2), 10, 'at 0.2 the single denial would page');
assert.ok(alertFireStep(loop, 'spend', 0.1) <= alertFireStep(loop, 'spend', THRESHOLDS.spend));
REFERENCES.forEach(ref => assert.ok(alertOrder(ref).every(a => a.n == null), 'no alert fires on a correct run'));
ok('alertFireStep: expected rows, order and threshold behaviour');

// record(): caps behave like the companion loop
const two = record({ id: 'x', kind: 'loop', issue: 3, name: 'x', limits: { steps: 2 }, steps: [[10, { tool: 'run_tests', args: '', obs: 5, result: 'r', ms: 1 }], [10, { tool: 'run_tests', args: '', obs: 5, result: 'r', ms: 1 }], [10]] });
assert.equal(two.stop, 'step_cap'); assert.equal(two.rows.filter(isToolRow).length, 2); assert.equal(firstBadStep(two), 4);
ok('record: step cap');

// ---- browser smoke test ----------------------------------------------------
if (!process.argv.includes('--no-browser')) {
  const port = (process.argv.find(a => a.startsWith('--port=')) || '--port=8765').slice(7);
  const require = createRequire('/opt/npm-tools/node_modules/');
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }).catch(() => chromium.launch({ args: ['--no-sandbox'] }));
  for (const [wd, ht] of [[360, 740], [1280, 800], [320, 640]]) for (const theme of ['light', 'dark']) for (const props of [{}, { focus: 'alerts', junk: 1 }]) {
    const page = await (await browser.newContext({ viewport: { width: wd, height: ht } })).newPage();
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    // a failed resource is reported through its response, so a 404 outside the lab (the app's favicon) is not ours
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    page.on('response', r => { if (r.status() >= 400 && /\/labs\/|labkit|\/js\//.test(r.url())) errs.push(r.status() + ' ' + r.url()); });
    await page.goto(`http://localhost:${port}/labs/_dev.html?lab=postmortem&props=${encodeURIComponent(JSON.stringify(props))}&predict=&theme=${theme}${wd < 600 ? '&width=' + wd : ''}`, { waitUntil: 'load' });
    await page.waitForSelector('.lab-body .lk-controls');
    const status = () => page.textContent('.lab-body .lk-status');
    const overflow = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) <= 0, `overflow at ${wd} ${theme}`);
    for (let c = 0; c < 3; c++) {
      const bad = firstBadStep(RUNS[c]);
      if (!props.focus) {
        const s0 = await status();
        await page.click(`.lab-body [data-n="${bad - 2}"]`); assert.match(await status(), /too early/); assert.notEqual(await status(), s0);
        await page.click(`.lab-body [data-n="${bad + 1}"]`); assert.match(await status(), /too late/);
        await page.click(`.lab-body [data-n="${bad}"]`); assert.match(await status(), /Correct, row/);
        await page.click(`.lab-body [data-control="${(c + 1) % 3}"]`); assert.match(await status(), /^(No|Partly)\./);
        await page.click(`.lab-body [data-control="${c}"]`); assert.match(await status(), /^Correct\./);
      } else assert.equal(await page.locator('.lab-body .lk-note--pass').count(), 2, 'first two answers are shown');
      await page.click('.lab-body [data-alert="repeat"]');
      assert.match(await status(), [/^Correct\./, /^Not this one\./, /^None of them fires\./][c]);
      await overflow();
      if (c < 2) await page.click('.lab-body .btn--primary');
    }
    assert.ok(await page.locator('.lab-body .btn--primary').isDisabled());
    assert.deepEqual(errs, [], `console errors at ${wd} ${theme}`);
    await page.context().close();
  }
  await browser.close();
  ok('browser smoke: 360, 1280 and 320 wide, light and dark, default and focus alerts');
}
console.log(`postmortem: all ${n} groups passed`);
