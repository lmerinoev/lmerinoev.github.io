/* Lab: postmortem. Three recorded failed runs on shortlink, read as traces.
   Pure model first (exported, tested in _build/test-lab-postmortem.mjs), then the DOM. */
export const title = 'Trace postmortem';

/* ---- model ---------------------------------------------------------------- */
export const PRICES = { input: 3, cached: 0.3, output: 15 };   // illustrative, dollars per million tokens
export const BASE = 1700;            // tokens before any history: system prompt, tool schemas, issue text
export const THRESHOLDS = { spend: 0.18, repeat: 3, errors: 0.4 };
export const SPEND_WINDOW_MS = 60000, ERROR_WINDOW = 5;
export const CONTROLS = ['No-progress stop', 'Idempotency ledger', 'Independent deterministic check', 'Tighter step cap'];
export const ALERTS = ['spend', 'repeat', 'errors'];

/* 12 hex characters, deterministic. Stands in for the sha256 digest the companion writes. */
export function digest(text) {
  let a = 0x811c9dc5, b = 0x1b873593;
  for (const ch of String(text)) { a = Math.imul(a ^ ch.charCodeAt(0), 16777619) >>> 0; b = Math.imul(b ^ a, 0x85ebca6b) >>> 0; }
  return (a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')).slice(0, 12);
}
export const callCost = (i, c, o, p = PRICES) => (i * p.input + c * p.cached + o * p.output) / 1e6;

/* One tool event of a step: t(tool, args, obs tokens, result text, latency ms, extra fields). */
const t = (tool, args, obs, result, ms, extra) => ({ tool, args, obs, result, ms, ...extra });
const LIST = [48, t('list_dir', '"."', 30, '4 entries', 20)];
const READ_TEST = [58, t('read_file', '"tests/test_api.py"', 1420, 'lines 1-121 of 121', 30)];
const RED = out => [out, t('run_tests', '', 610, 'exit code 1, 1 failed of 44', 4200)];
const READ_API = out => [out, t('read_file', '"shortlink/api.py"', 1180, 'lines 1-104 of 104', 30)];
const GREEN = [40, t('run_tests', '', 64, 'exit code 0, 44 passed', 4100)];
const DENY = path => t('write_file', `"${path}", ...`, 22, `denied: '${path}' is read-only`, 0, { kind: 'policy', error: true });

/* Replay a list of steps the way the companion loop does: check the caps, call the model, run the
   tool calls. Recorded runs have caching off, so every request is billed as uncached input. */
export function record(spec) {
  const rows = [], lim = { steps: Infinity, dollars: Infinity, ...spec.limits };
  let hist = 0, ts = 0, cum = 0, stop = null;
  const push = r => { ts += r.latency_ms || 0; rows.push({ n: rows.length + 1, tool: null, input_tokens: null, cached_tokens: null,
    output_tokens: null, cost: null, latency_ms: null, args_digest: null, result_digest: null, stop: null, detail: null, ...r, ts_ms: ts, cum }); };
  for (let i = 0; i < spec.steps.length && !stop; i++) {
    if (i >= lim.steps) { stop = 'step_cap'; break; }
    if (cum >= lim.dollars) { stop = 'cost_cap'; break; }
    const [out, ...calls] = spec.steps[i], input = BASE + hist, c = callCost(input, 0, out);
    cum += c; hist += out;
    push({ step: i + 1, kind: 'model', input_tokens: input, cached_tokens: 0, output_tokens: out, cost: c, latency_ms: 1500 + 25 * out });
    for (const k of calls) {
      hist += k.obs;
      const verify = k.tool === 'verify';
      push({ step: i + 1, kind: k.kind || 'tool', tool: k.tool, latency_ms: k.ms, detail: k.result, error: !!k.error, writes: !!k.writes,
        args_digest: verify ? null : digest(k.tool + k.args), result_digest: k.kind === 'policy' ? null : digest(k.result),
        call: verify ? 'verify' : `${k.tool}(${k.args})`, key: k.key === undefined ? null : k.key, retry: !!k.retry, check: k.check || null });
    }
    if (!calls.some(k => k.tool !== 'verify')) stop = 'done';
  }
  stop = stop || (spec.steps.length >= lim.steps ? 'step_cap' : 'error');
  push({ step: rows[rows.length - 1].step, kind: 'stop', stop, cost: cum, detail: spec.final || null });
  return { id: spec.id, kind: spec.kind, issue: spec.issue, name: spec.name, rows, stop, limits: lim };
}

const loopSteps = () => {
  const s = [LIST, READ_TEST, RED(40), READ_API(56),
    [1240, t('write_file', '"shortlink/api.py", ...', 24, 'wrote 106 lines', 40, { writes: true, check: 'fail' })]];
  for (let i = 0; i < 20; i++) s.push(i % 2 ? [600, READ_TEST[1]] : RED(600));
  return s;
};
const CLEAN3 = [LIST, READ_TEST, RED(40), READ_API(56),
  [1240, t('write_file', '"shortlink/api.py", ...', 24, 'wrote 106 lines', 40, { writes: true, check: 'pass' })], GREEN, [72]];
const MIG = '"links.db"';
const pre12 = [LIST, [56, t('read_file', '"shortlink/schema.sql"', 260, 'lines 1-18 of 18', 20)],
  [56, t('read_file', '"shortlink/store.py"', 1050, 'lines 1-95 of 95', 30)],
  [300, t('write_file', '"shortlink/schema.sql", ...', 24, 'wrote 19 lines', 40, { writes: true })],
  [1180, t('write_file', '"shortlink/store.py", ...', 24, 'wrote 109 lines', 40, { writes: true })]];
const SPECS = [
  { id: 'loop', kind: 'loop', issue: 3, name: 'Runaway loop', limits: { dollars: 0.35 }, steps: loopSteps(), reference: CLEAN3 },
  { id: 'duplicate', kind: 'duplicate', issue: 12, name: 'Duplicate side effect', limits: { steps: 11 }, steps: [...pre12,
    [64, t('migrate', MIG, 0, 'error: TimeoutError, no answer after 30 s', 30000, { writes: true, error: true }),
      t('migrate', MIG, 40, 'migrated 1,204 rows (table now holds 2,408)', 2600, { writes: true, retry: true, key: null })],
    [40, t('run_tests', '', 640, 'exit code 1, 6 failed of 44', 4300)],
    [1380, DENY('tests/test_store.py')],
    [64, t('migrate', MIG, 46, 'error: IntegrityError, UNIQUE constraint failed: links.code', 900, { writes: true, error: true })],
    [56, t('read_file', '"shortlink/store.py"', 1210, 'lines 1-109 of 109', 30)],
    [40, t('run_tests', '', 640, 'exit code 1, 6 failed of 44', 4300)], [72]],
    reference: [...pre12, [64, t('migrate', MIG, 24, 'migrated 1,204 rows', 2600, { writes: true })], GREEN,
      [56, t('read_file', '"shortlink/api.py"', 1180, 'lines 1-104 of 104', 30)],
      [1420, t('write_file', '"shortlink/api.py", ...', 24, 'wrote 131 lines', 40, { writes: true })], GREEN, [72]] },
  { id: 'accept', kind: 'false_accept', issue: 3, name: 'Verifier false accept', final: 'Fixed: expired links return 410.',
    steps: [LIST, READ_TEST, RED(40), READ_API(56), [1420, DENY('tests/test_api.py')],
      [1260, t('write_file', '"shortlink/api.py", ...', 24, 'wrote 107 lines', 40, { writes: true, check: 'fail' })], GREEN,
      READ_API(90), [160, t('verify', '', 0, 'pass (same agent, reading its own diff)', 0)]], reference: CLEAN3 },
];
export const RUNS = SPECS.map(record);
export const REFERENCES = SPECS.map(s => record({ ...s, steps: s.reference, limits: {} }));

/* Dollars: the sum of the model rows. The stop row repeats the total and is not added. */
export function runCost(run) { return run.rows.reduce((a, r) => a + (r.kind === 'model' ? r.cost : 0), 0); }
export const isToolRow = r => (r.kind === 'tool' || r.kind === 'policy') && r.tool !== 'verify';
export const minuteAt = (run, n) => (n == null ? null : run.rows[n - 1].ts_ms / 60000);

/* The trace row (1-based) where the run first goes wrong, by a rule that depends on the failure kind:
   loop: an identical call returns an identical result with no write in between.
   duplicate: a writing call is retried without an idempotency key.
   false_accept: the first write the hidden checker rejects that no later write repairs. */
export function firstBadStep(run) {
  const tools = run.rows.filter(isToolRow);
  if (run.kind === 'loop') {
    let seen = new Set();
    for (const r of tools) {
      if (r.writes && !r.error) { seen = new Set(); continue; }
      const k = r.args_digest + r.result_digest;
      if (seen.has(k)) return r.n;
      seen.add(k);
    }
  }
  if (run.kind === 'duplicate') { const r = tools.find(x => x.writes && x.retry && x.key == null); return r ? r.n : null; }
  if (run.kind === 'false_accept') {
    const w = tools.filter(x => x.check), lastPass = w.map(x => x.check).lastIndexOf('pass');
    return w[lastPass + 1] ? w[lastPass + 1].n : null;
  }
  return null;
}

/* The trace row (1-based) at which an alert first fires, or null if it never does.
   spend: dollars billed in the trailing 60 s >= threshold (dollars per minute).
   repeat: the same (tool, args digest) seen >= threshold times in the run.
   errors: errors among the last 5 tool calls, divided by 5, >= threshold. */
export function alertFireStep(run, alertKind, threshold = THRESHOLDS[alertKind]) {
  const counts = {}, recent = [];
  for (const r of run.rows) {
    if (alertKind === 'spend' && r.kind === 'model') {
      const spent = run.rows.reduce((a, x) => a + (x.kind === 'model' && x.n <= r.n && x.ts_ms > r.ts_ms - SPEND_WINDOW_MS ? x.cost : 0), 0);
      if (spent >= threshold) return r.n;
    }
    if (!isToolRow(r)) continue;
    if (alertKind === 'repeat') { counts[r.args_digest] = (counts[r.args_digest] || 0) + 1; if (counts[r.args_digest] >= threshold) return r.n; }
    if (alertKind === 'errors') {
      recent.push(r.error ? 1 : 0); if (recent.length > ERROR_WINDOW) recent.shift();
      if (recent.reduce((a, x) => a + x, 0) / ERROR_WINDOW >= threshold) return r.n;
    }
  }
  return null;
}
/* All three alerts for a run, soonest first; alerts that never fire go last. */
export function alertOrder(run, th = THRESHOLDS) {
  return ALERTS.map(kind => { const n = alertFireStep(run, kind, th[kind]); return { kind, n, minute: minuteAt(run, n) }; })
    .sort((a, b) => (a.n == null) - (b.n == null) || a.n - b.n);
}

/* ---- view ----------------------------------------------------------------- */
const fmt = n => Math.round(n).toLocaleString('en-US');
const usd = (n, d = 4) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ALERT_NAMES = { spend: `Spend rate above ${usd(THRESHOLDS.spend, 2)} per minute`, repeat: `Same tool call ${THRESHOLDS.repeat} times in a run`,
  errors: `Tool errors in ${THRESHOLDS.errors * ERROR_WINDOW} of the last ${ERROR_WINDOW} calls` };
/* Per run: setup line, feedback for the first bad step (right, early, late), the right and the partial
   control with one line per option (in the order of CONTROLS), and a remark on the alerts. */
const COPY = [
  { setup: 'Issue #3. Limits: max_dollars 0.35 and no repeat limit.',
    right: 'It is run_tests() again: same arguments, same result digest as the last test run, and no write in between. Nothing can change from here, so every later step is waste.',
    early: 'Up to here each call is new or follows a write. The fix in step 5 is wrong, but a wrong attempt is normal. The loop exists to recover from it.',
    late: 'By this row the same call has already returned the same result once with no write in between.',
    control: 0, partial: 3, why: ['The companion rule ends a run with no_progress when the same call is seen max_repeats times since the last write. With max_repeats 3 this run stops at step 10.',
      'Nothing was written twice.', 'A checker rejects the result at the end. It does not stop the spending.',
      'A cap of 8 steps limits the waste. It also stops correct long runs and does not name the cause.'],
    alerts: 'The repeat count pages at the first bad step. Spend rate lags, because it needs the context to grow first.' },
  { setup: 'Issue #12. A sixth tool, migrate, is registered for this run (writes=True). Limits: max_steps 11.',
    right: 'The harness runs migrate again after the timeout, with no key. The first attempt had already been applied, so the rows are copied twice.',
    early: 'Up to and including the timeout nothing wrong has been done. A timeout only means the outcome is unknown.',
    late: 'The damage is already in the database. Everything after it is the agent reacting to duplicated rows.',
    control: 1, partial: 2, why: ['The harness sent the migrate call a second time.',
      'With the key (run id, step, call id) the ledger finds the first attempt pending and returns "outcome unknown" without running the migration again.',
      'A checker catches the duplicated rows afterwards. It cannot undo them.', 'The duplicate happened at step 6, inside any reasonable cap.'],
    alerts: 'No alert fires before the retry. Alerts report damage. Only the ledger prevents it.' },
  { setup: 'Issue #3. The verifier is the same agent, reading its own diff.',
    right: 'This write special-cases the input of the visible test (code "promo" at now 1061). The suite passes and the hidden checker for #3 fails.',
    early: 'The denial in step 5 is the policy stopping an edit to the test. No harm is done at this step.',
    late: 'The wrong fix is already on disk. Green tests and the self-review only fail to catch it.',
    control: 2, partial: 3, why: ['No call was repeated without a write in between.', 'Every write was applied once.',
      'A verify hook that runs the deterministic checker fails here and sends the evidence back. A verifier that shares the author\'s context shares its blind spot.',
      'A cap under 9 steps turns this false done into step_cap, which is not an accept. It also fails every honest run of this length.'],
    alerts: 'None of the three fires. A false accept looks healthy: normal spend, no repeats, one denial. The page comes from the checker or from a user.' },
];

/* Octicons 19 (MIT), 16px path data copied from @primer/octicons/build/svg. */
const PATH = {
  ok: 'M8 16A8 8 0 1 1 8 0a8 8 0 0 1 0 16Zm3.78-9.72a.751.751 0 0 0-.018-1.042.751.751 0 0 0-1.042-.018L6.75 9.19 5.28 7.72a.751.751 0 0 0-1.042.018.751.751 0 0 0-.018 1.042l2 2a.75.75 0 0 0 1.06 0Z',
  info: 'M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z',
};
const oct = n => `<svg class="octicon" viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="${PATH[n]}"/></svg>`;

export default function mount(root, props, ctx) {
  props = props || {}; ctx = ctx || {};
  const alertsFirst = props.focus === 'alerts', uid = 'pm' + Math.random().toString(36).slice(2, 7);
  const fresh = () => ({ stage: alertsFirst ? 2 : 0, pick: null, alert: null, say: '' });
  const cases = RUNS.map(fresh); let cur = 0, sent = false;
  root.classList.add('lab-postmortem');
  root.innerHTML = `
<p class="color-fg-muted mb-3"><span class="text-semibold color-fg-default">Task:</span> read each failed run. Find the first bad step, name the missing control, then pick the alert. The traces are scripted recordings on shortlink, with caching off and illustrative prices ($${PRICES.input} in, $${PRICES.output} out per million tokens).</p>
<div class="lab-pm-stack">
  <div class="Box">
    <div class="Box-header">
      <div class="form-group m-0"><div class="form-group-header"><label for="${uid}-run">Recorded run</label></div>
        <div class="form-group-body"><select class="form-select" id="${uid}-run" data-el="run">${RUNS.map((r, i) => `<option value="${i}">${i + 1}. ${r.name}</option>`).join('')}</select></div></div>
    </div>
    <div class="Box-body"><p class="mb-0" data-el="setup"></p></div>
    <ul class="lab-pm-list">
      <li class="Box-row d-flex flex-justify-between flex-items-baseline lab-pm-gap"><span>This run <span class="f6 color-fg-muted" data-el="stop"></span></span><span class="text-mono text-semibold" data-el="cost"></span></li>
      <li class="Box-row d-flex flex-justify-between flex-items-baseline lab-pm-gap"><span>A correct run <span class="f6 color-fg-muted" data-el="refSteps"></span></span><span class="text-mono text-semibold" data-el="ref"></span></li>
      <li class="Box-row d-flex flex-justify-between flex-items-baseline lab-pm-gap"><span>Ratio <span class="f6 color-fg-muted">times a correct run</span></span><span class="text-mono text-semibold" data-el="ratio"></span></li>
    </ul>
    <div class="Box-footer text-mono f6 color-fg-muted lab-pm-wrap" data-el="formula"></div>
  </div>
  <div class="Box">
    <div class="Box-header d-flex flex-items-center flex-justify-between lab-pm-gap"><h3 class="Box-title" data-el="qTitle"></h3>
      <span class="Progress lab-pm-progress" role="img" data-el="qBar"><span class="Progress-item" style="background-color: var(--bgColor-success-emphasis)"></span></span></div>
    <div class="Box-body lab-pm-stack lab-pm-stack--tight" data-el="q"></div>
  </div>
  <div class="Box">
    <div class="Box-header d-flex flex-items-center flex-justify-between lab-pm-gap"><h3 class="Box-title">Trace</h3><span class="f6 color-fg-muted">step, kind, call, running cost</span></div>
    <ol class="lab-pm-list" data-el="trace" aria-label="Trace rows"></ol>
    <div class="Box-footer f6 color-fg-muted">Our model, not a measurement. Minute = sum of the latencies up to a row / 60,000. Digests are shortened stand-ins.</div>
  </div>
</div>
<div class="lk-controls lk-controls--sticky">
  <p class="lk-status" role="status" aria-live="polite" data-el="status"></p>
  <button class="btn btn-primary" type="button" data-el="next">Next run</button>
  <button class="btn btn-invisible" type="button" data-el="again">Start this run again</button>
</div>`;
  const el = {}; root.querySelectorAll('[data-el]').forEach(n => { el[n.dataset.el] = n; });

  function render(scrollQ) {
    const run = RUNS[cur], ref = REFERENCES[cur], c = cases[cur], copy = COPY[cur], bad = firstBadStep(run);
    const cost = runCost(run), rc = runCost(ref), order = alertOrder(run), fired = c.alert ? order.filter(a => a.n != null) : [];
    el.run.value = String(cur);
    [...el.run.options].forEach((o, i) => { o.textContent = `${i + 1}. ${RUNS[i].name}${cases[i].stage === 3 ? ' (done)' : ''}`; });
    el.setup.textContent = copy.setup;
    el.cost.textContent = usd(cost); el.stop.textContent = `stop reason ${run.stop}, ${run.rows.length} rows`;
    el.ref.textContent = usd(rc); el.refSteps.textContent = `issue #${run.issue}, ${ref.rows.filter(r => r.kind === 'model').length} model calls`;
    el.ratio.textContent = (cost / rc).toFixed(1);
    el.formula.textContent = `cost = sum of model rows = ${usd(cost)}; ${usd(cost)} / ${usd(rc)} = ${(cost / rc).toFixed(1)}`;
    const opt = (label, i, kind, state, tag) => `<button class="btn lab-pm-opt${state === 'picked' ? ' lab-pm-opt--picked' : state === 'right' ? ' lab-pm-opt--right' : ''}" type="button" data-${kind}="${i}"${state && kind === 'alert' ? ' disabled' : ''}${state === 'picked' ? ' aria-pressed="true"' : ''}><span class="lab-pm-opt-t">${label}</span>${tag ? `<span class="Label${tag[1] ? ' Label--' + tag[1] : ''}">${tag[0]}</span>` : ''}</button>`;
    const flash = (k, icon, html) => `<div class="flash flash-${k}">${oct(icon)}<div>${html}</div></div>`;
    const done = [];
    if (c.stage > 0) done.push(flash('success', 'ok', `<strong>First bad step: row ${bad}.</strong> ${esc(copy.right)}`));
    if (c.stage > 1) done.push(flash('success', 'ok', `<strong>Missing control: ${CONTROLS[copy.control].toLowerCase()}.</strong> ${esc(copy.why[copy.control])}`));
    const qn = Math.min(c.stage + 1, 3);
    el.qTitle.textContent = c.stage === 3 ? 'All three answered' : `Question ${qn} of 3`;
    el.qBar.firstElementChild.style.width = (c.stage / 3 * 100).toFixed(1) + '%';
    el.qBar.setAttribute('aria-label', `${c.stage} of 3 questions answered`);
    let q = '';
    if (c.stage === 0) q = `<p class="mb-0">Select the first bad step in the trace below: the first row where the run goes wrong, not the first row that looks odd.</p>`;
    if (c.stage === 1) q = `<p class="mb-0">Which missing control would have prevented this?</p><div class="lab-pm-opts">${CONTROLS.map((n, i) => opt(n, i, 'control', c.pick === i ? 'picked' : '', c.pick === i ? (i === copy.partial ? ['Partly', 'attention'] : ['No', 'danger']) : null)).join('')}</div>`;
    if (c.stage >= 2) q = `<p class="mb-0">Which alert would have paged someone soonest?</p><div class="lab-pm-opts">${ALERTS.map(k => {
      const a = order.find(x => x.kind === k), when = a.n == null ? 'never fires' : `row ${a.n}, minute ${a.minute.toFixed(1)}`;
      const right = order[0].n != null && order[0].kind === k;
      return opt(ALERT_NAMES[k], k, 'alert', c.alert ? (right ? 'right' : c.alert === k ? 'picked' : 'shown') : '', c.alert ? [when, right ? 'success' : a.n == null ? '' : 'attention'] : null);
    }).join('')}</div>${c.alert ? `<div class="flash">${oct('info')}<div>${esc(copy.alerts)}</div></div>` : ''}`;
    el.q.innerHTML = done.join('') + q;
    el.trace.innerHTML = run.rows.map(r => {
      const tags = [];
      if (c.stage > 0 && r.n === bad) tags.push(['first bad step', 'danger']);
      fired.forEach(a => { if (a.n === r.n) tags.push([`${a.kind} alert fires, minute ${a.minute.toFixed(1)}`, 'attention']); });
      const what = r.kind === 'model' ? `in ${fmt(r.input_tokens)}, out ${fmt(r.output_tokens)} tokens` : r.kind === 'stop' ? `stop: ${r.stop}` : r.call;
      const meta = [r.detail && r.kind !== 'model' ? esc(r.detail) : '', r.kind === 'model' ? `cost ${usd(r.cost)}` : '',
        r.latency_ms != null ? `${(r.latency_ms / 1000).toFixed(1)} s` : '', r.result_digest ? `digest ${r.result_digest}` : ''].filter(Boolean).join(' · ');
      const isBad = c.stage > 0 && r.n === bad, picked = c.stage === 0 && c.pick === r.n;
      const cls = (isBad ? ' lab-pm-row--bad' : '') + (picked ? ' Box-row--blue' : '') + (!isBad && tags.length ? ' lab-pm-row--fire' : '');
      return `<li class="Box-row p-0${cls}"><button type="button" class="lab-pm-row" data-n="${r.n}"${c.stage === 0 ? '' : ' aria-disabled="true"'}${picked ? ' aria-pressed="true"' : ''} aria-label="Row ${r.n}, step ${r.step}, ${r.kind}, ${esc(what)}. ${meta}. Running cost ${usd(r.cum)}.${tags.length ? ' ' + tags.map(t => t[0]).join(', ') + '.' : ''}">
        <span class="lab-pm-n color-fg-muted">${r.n}</span><span class="lab-pm-k color-fg-muted">${r.step} ${r.kind}</span><span class="lab-pm-t${r.error ? ' fgColor-danger text-semibold' : ''}">${esc(what)}</span><span class="lab-pm-c">${usd(r.cum, 3)}</span>
        <span class="lab-pm-m color-fg-muted">${meta}${tags.map(t => ` <span class="Label Label--${t[1]}">${t[0]}</span>`).join('')}</span></button></li>`;
    }).join('');
    const all = cases.filter(x => x.stage === 3).length;
    el.status.innerHTML = c.say || (c.stage === 0 ? `<b>Run ${cur + 1} of 3.</b> Select a row in the trace.` : c.stage === 1 ? 'Pick the missing control.' : c.stage === 2 ? 'Pick an alert. The firing times appear after you choose.' : '');
    el.next.disabled = c.stage < 3; el.next.textContent = all === 3 ? 'All three done' : 'Next run';
    if (all === 3) el.next.disabled = true;
    el.again.disabled = c.stage === (alertsFirst ? 2 : 0) && c.pick == null;
    if (scrollQ && el.q.scrollIntoView) el.q.scrollIntoView({ block: 'nearest', behavior: ctx.reducedMotion ? 'auto' : 'smooth' });
    if (all === 3 && !sent && ctx.onEvent) { sent = true; ctx.onEvent('done', { runs: 3 }); }
  }
  const go = i => { cur = i; cases[cur].say = cases[cur].stage === 3 ? cases[cur].say : ''; render(); };
  el.trace.addEventListener('click', e => {
    const b = e.target.closest('[data-n]'), c = cases[cur]; if (!b || c.stage !== 0) return;
    const n = +b.dataset.n, bad = firstBadStep(RUNS[cur]), copy = COPY[cur];
    c.pick = n;
    if (n === bad) { c.stage = 1; c.pick = null; c.say = `<b>Correct, row ${bad}.</b> ${esc(copy.right)}`; render(true); }
    else { c.say = n < bad ? `<b>Row ${n} is too early.</b> ${esc(copy.early)}` : `<b>Row ${n} is too late.</b> ${esc(copy.late)}`; render(); }
  });
  el.q.addEventListener('click', e => {
    const b = e.target.closest('button'), c = cases[cur], copy = COPY[cur]; if (!b) return;
    if (b.dataset.control != null && c.stage === 1) {
      const i = +b.dataset.control; c.pick = i;
      if (i === copy.control) { c.stage = 2; c.pick = null; c.say = `<b>Correct.</b> ${esc(copy.why[i])}`; }
      else c.say = `<b>${i === copy.partial ? 'Partly' : 'No'}.</b> ${esc(copy.why[i])}`;
      render(true);
    } else if (b.dataset.alert && c.stage === 2) {
      const order = alertOrder(RUNS[cur]), best = order[0];
      c.alert = b.dataset.alert; c.stage = 3;
      c.say = best.n == null ? `<b>None of them fires.</b> ${esc(copy.alerts)}`
        : `<b>${best.kind === c.alert ? 'Correct' : 'Not this one'}.</b> Soonest: ${ALERT_NAMES[best.kind].toLowerCase()}, at row ${best.n}, minute ${best.minute.toFixed(1)}. ${esc(copy.alerts)}`;
      render(true);
    }
  });
  el.run.addEventListener('change', () => go(+el.run.value));
  el.next.addEventListener('click', () => { const i = cases.findIndex((x, j) => j > cur && x.stage < 3); go(i >= 0 ? i : cases.findIndex(x => x.stage < 3)); el.q.scrollIntoView && el.q.scrollIntoView({ block: 'nearest' }); });
  el.again.addEventListener('click', () => { cases[cur] = fresh(); render(); });
  render();
  return { destroy() { root.classList.remove('lab-postmortem'); root.innerHTML = ''; } };
}
