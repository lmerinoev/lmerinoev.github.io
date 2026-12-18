/* Lab: loop. One scripted agent run on shortlink issue #3, stepped one phase at a time.
   Pure model first (exported, tested in _build/test-lab-loop.mjs), then the DOM. */
export const title = 'Loop stepper';

/* ---- model ---------------------------------------------------------------- */
export const WINDOW = 16000;        // context window, small on purpose
export const SYS_PROMPT = 70;       // tokens: the system message
export const TOOL_SPECS = 1410;     // tokens: five tool schemas, sent with every request
export const TASK = 220;            // tokens: the issue text
export const DEFAULT_PRICE = 3;     // illustrative, dollars per million uncached input tokens
export const CACHED_RATIO = 0.1;    // cached input is billed at 0.1 x the input price
export const OUTPUT_RATIO = 5;      // output is billed at 5 x the input price
export const FAULTS = ['none', 'timeout', 'malformed', 'http429', 'denial', 'stepcap'];
export const STEP_CAP = 4;

const step = (tool, arg, out, obs, result, extra) => ({
  tool, call: tool ? `${tool}(${arg})` : null, out, obs, result,
  policy: tool ? 'allow' : 'skip', ran: !!tool, state: 'ok', stop: null, verify: null, ...extra });
const LIST = () => step('list_dir', '"."', 48, 30, '4 entries');
const READ_TEST = () => step('read_file', '"tests/test_api.py"', 58, 1420, 'lines 1-121 of 121');
const RED = () => step('run_tests', '', 40, 610, 'exit code 1, 1 failed of 44');
const READ_API = () => step('read_file', '"shortlink/api.py"', 56, 1180, 'lines 1-104 of 104');
const FIX = () => step('write_file', '"shortlink/api.py", ...', 1240, 24, 'wrote 106 lines', { fix: 'right' });
const HACK = () => step('write_file', '"shortlink/api.py", ...', 1260, 24, 'wrote 107 lines', { fix: 'wrong' });
const GREEN = () => step('run_tests', '', 40, 64, 'exit code 0, 44 passed');
const SAY = extra => step(null, '', 72, 0, 'final answer, no tool call', extra);
const DENIED = () => step('write_file', '"tests/test_api.py", ...', 1420, 22, "denied: 'tests/test_api.py' is read-only",
  { policy: 'deny', ran: false, state: 'fail' });

/* The script generator. mode: watch | faults | verify. fault: one of FAULTS. verify: is the hook on. */
export function script(mode = 'watch', fault = 'none', verify = false) {
  let s;
  if (mode === 'verify') {
    s = [LIST(), READ_TEST(), RED(), READ_API(), DENIED(), HACK(), GREEN()];
    if (verify) {
      s.push(SAY({ verify: 'fail', obs: 96, state: 'fail', result: 'verify: fail, an expired link other than the test input returns 200' }),
        FIX(), GREEN(), SAY({ verify: 'pass', result: 'verify: pass' }));
    } else s.push(SAY());
  } else {
    const f = mode === 'faults' && FAULTS.includes(fault) ? fault : 'none';
    s = [LIST(), READ_TEST(), RED(), READ_API(), FIX(), GREEN(), SAY()];
    if (f === 'timeout') Object.assign(s[4], { attempts: 2, applied: 1, state: 'warn',
      result: 'timeout, then retry: ledger says complete, not run again' });
    if (f === 'malformed') s.splice(3, 0, step('read_file', '{"path": "shortlink/api.py"', 54, 38,
      'error: arguments are not valid JSON', { policy: 'bad', ran: false, state: 'fail' }));
    if (f === 'http429') Object.assign(s[2], { retries: 2, waitMs: 3000, state: 'warn' });
    if (f === 'denial') s.splice(4, 0, DENIED());
    if (f === 'stepcap') s = s.slice(0, STEP_CAP);
    s.fault = f;
  }
  s.forEach((x, i) => { x.n = i + 1; });
  const last = s[s.length - 1];
  last.stop = last.tool ? 'step_cap' : 'done';
  return s;
}

/* Context after the given steps. `phase` (0 to 5) truncates the last step: its reply counts from
   phase 1, its observation from phase 4. total = system + task + history + added, always. */
export function contextAfter(steps, phase = 5) {
  const system = SYS_PROMPT + TOOL_SPECS, task = TASK, m = steps.length;
  let history = 0, added = 0;
  steps.forEach((s, i) => {
    if (i < m - 1) history += s.out + s.obs;
    else added = (phase >= 1 ? s.out : 0) + (phase >= 4 ? s.obs : 0);
  });
  const total = system + task + history + added;
  return { system, task, history, added, total, window: WINDOW, free: WINDOW - total };
}

/* Dollars for one model call. price: dollars per million uncached input tokens (a number),
   or { input, cached, output } per million, the shape of Limits.prices in the companion. */
export function cost(tokensIn, tokensCached, tokensOut, price = DEFAULT_PRICE) {
  const p = typeof price === 'object' && price
    ? { input: +price.input || 0, cached: +price.cached || 0, output: +price.output || 0 }
    : { input: +price || 0, cached: (+price || 0) * CACHED_RATIO, output: (+price || 0) * OUTPUT_RATIO };
  return (tokensIn * p.input + tokensCached * p.cached + tokensOut * p.output) / 1e6;
}

/* Per-step usage. sent = the whole request; cached = the request of the previous step (prefix
   cache); input = sent - cached; output = the reply. Cumulative columns are running sums. */
export function account(steps, price = DEFAULT_PRICE) {
  let prev = 0, cumTokens = 0, cumCost = 0;
  return steps.map((s, i) => {
    const sent = contextAfter(steps.slice(0, i + 1), 0).total;
    const cached = prev, input = sent - cached, output = s.out;
    const tokens = input + cached + output, c = cost(input, cached, output, price);
    prev = sent; cumTokens += tokens; cumCost += c;
    return { n: i + 1, sent, input, cached, output, tokens, cost: c, cumTokens, cumCost };
  });
}

/* The messages array of the request sent at step i (0-based): roles and sizes in tokens. */
export function requestAt(steps, i) {
  const msgs = [{ role: 'system', size: SYS_PROMPT, what: 'system prompt' }, { role: 'user', size: TASK, what: 'issue #3' }];
  steps.slice(0, i).forEach(s => {
    msgs.push({ role: 'assistant', size: s.out, what: s.call || 'final answer' });
    if (s.obs) msgs.push({ role: s.tool ? 'tool' : 'user', size: s.obs, what: s.tool ? s.result : 'Verification failed: ...' });
  });
  return { tools: TOOL_SPECS, messages: msgs, total: TOOL_SPECS + msgs.reduce((a, m) => a + m.size, 0) };
}

/* How the run ended. accepted: the harness returned "done". correct: the hidden checker for #3 would pass. */
export function finalState(steps, price = DEFAULT_PRICE) {
  const last = steps[steps.length - 1], writes = steps.filter(s => s.fix && s.ran);
  const acct = account(steps, price), end = acct[acct.length - 1];
  return { stop: last.stop, accepted: last.stop === 'done', correct: writes.length > 0 && writes[writes.length - 1].fix === 'right',
    steps: steps.length, tokens: end.cumTokens, cost: end.cumCost, applied: steps.filter(s => s.fix && s.ran).length,
    denials: steps.filter(s => s.policy === 'deny').length, badCalls: steps.filter(s => s.policy === 'bad').length };
}

/* ---- view ----------------------------------------------------------------- */
const fmt = n => Math.round(n).toLocaleString('en-US');
const usd = n => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PHASES = [
  ['Assemble context', 'harness', 'messages = [system, task, ...]'],
  ['Model proposes', 'model', 'model.complete(messages, tools)'],
  ['Policy check', 'harness', 'parse_args(), check_policy()'],
  ['Tool runs', 'tool', 'execute(tool, args, ...)'],
  ['Observation appended', 'harness', 'messages.append(result)'],
  ['Evaluate: stop or continue', 'harness', 'over_budget(res, limits)'],
];
const FAULT_NAMES = { none: 'None', timeout: 'Tool timeout on the write', malformed: 'Malformed arguments',
  http429: 'HTTP 429 from the provider', denial: 'Policy denial of an edit to tests/', stepcap: 'Step cap of 4' };

/* What each box shows and what the caption says for step s at phase ph. */
function describe(steps, i, ph, hook) {
  const s = steps[i], sent = contextAfter(steps.slice(0, i + 1), 0).total;
  switch (ph) {
    case 0: return [`send ${fmt(sent)} tokens`, `<b>Harness.</b> It builds the request: system prompt, tool list, task and everything said so far, ${fmt(sent)} tokens. The model keeps nothing between calls.`];
    case 1:
      if (s.retries) return [`429, 429, then ${s.call}`, `<b>Model.</b> The provider answered 429 (rate limited) twice. The client backed off 1 s, then 2 s, and the third try returned a reply. No tokens are billed for a 429. The companion adapter does not retry: without this wrapper the run stops with reason <code>error</code>.`, 'warn'];
      if (!s.tool) return ['no tool call: final answer', `<b>Model.</b> It replies with ${fmt(s.out)} tokens of text and no tool call. That is its claim that the work is complete.`];
      return [s.call, `<b>Model.</b> It answers with ${fmt(s.out)} tokens that ask for one tool call. Nothing has run yet: the model only proposes.`];
    case 2:
      if (s.policy === 'deny') return ['deny: tests/ is read-only', '<b>Harness.</b> Policy marks tests/ read-only and this tool writes. The call is denied. The denial is not an exception: it becomes the tool result.', 'fail'];
      if (s.policy === 'bad') return ['bad call: arguments are not valid JSON', '<b>Harness.</b> The arguments do not parse (a closing brace is missing). The harness counts a bad call and returns the error as the tool result.', 'fail'];
      if (s.policy === 'skip') return ['no call to check', '<b>Harness.</b> There is no tool call, so there is nothing to check.'];
      return ['allow', '<b>Harness.</b> The arguments parse and the path is inside the working copy. The call is allowed.'];
    case 3:
      if (s.attempts) return ['timeout, retry: ledger hit, not run again', '<b>Tool.</b> The write was applied but its answer timed out, so the outcome looked unknown. The retry carries the same key (run, step, call id). The ledger says complete and returns the recorded result. The file is written once.', 'warn'];
      if (s.verify) return [`verify: ${s.verify}`, s.verify === 'fail'
        ? '<b>Harness.</b> The verify hook runs the deterministic checker for #3 on the working copy. It fails: the fix only handles the input used by the visible test.'
        : '<b>Harness.</b> The verify hook runs the checker again. It passes, including the boundary second.', s.verify === 'fail' ? 'fail' : ''];
      if (!s.tool) return [hook === false ? 'verify hook off: nothing runs' : 'nothing to run', hook === false
        ? '<b>Harness.</b> The verify hook is off, so nobody checks the claim.' : '<b>Tool.</b> No tool was asked for.'];
      if (!s.ran) return ['not run', '<b>Tool.</b> A rejected call does not execute. Nothing changed on disk.', 'fail'];
      return [`returned: ${s.result}`, `<b>Tool.</b> It runs outside the model, in the working copy, and returns: ${esc(s.result)}.`];
    case 4:
      if (!s.obs) return ['nothing to append', '<b>Harness.</b> No result to append.'];
      if (s.verify === 'fail') return [`+${fmt(s.obs)} tokens (Verification failed)`, `<b>Harness.</b> The evidence goes back as a user message that starts "Verification failed:". +${fmt(s.obs)} tokens.`];
      return [`+${fmt(s.obs)} tokens${s.ran ? '' : ' (the error text)'}`, `<b>Harness.</b> It appends the result as a tool message: +${fmt(s.obs)} tokens. The model reads it in the next request. The window only grows.`];
    default:
      if (s.stop === 'step_cap') return ['stop: step_cap', `<b>Harness.</b> ${STEP_CAP} model calls made, cap is ${STEP_CAP} (steps &gt;= max_steps). The run ends before the fix is written.`, 'fail'];
      if (s.stop === 'done') return ['stop: done', s.verify === 'pass' ? '<b>Harness.</b> No tool call and the checker passed. Stop reason <code>done</code>.'
        : '<b>Harness.</b> No tool call, so the harness takes the model at its word. Stop reason <code>done</code>.'];
      if (s.verify === 'fail') return ['continue: verification failed', '<b>Harness.</b> The claim was rejected, so the run is not done. Caps are checked, then the loop repeats.'];
      return ['continue: a tool call was made', '<b>Harness.</b> A tool call means the model is not done. No cap is hit, so the loop repeats.'];
  }
}

export default function mount(root, props, ctx) {
  props = props || {}; ctx = ctx || {};
  const mode = ['watch', 'faults', 'verify'].includes(props.mode) ? props.mode : 'watch';
  const uid = 'loop' + Math.random().toString(36).slice(2, 7);
  const st = { fault: FAULTS.includes(props.fault) ? props.fault : 'none', hook: props.verify === true,
    price: Number.isFinite(+props.price) && +props.price >= 0 && props.price != null ? +props.price : DEFAULT_PRICE,
    pass: 0, phase: -1, stopped: false };
  let steps, timer = null;
  root.classList.add('lab-loop');
  root.innerHTML = `
<p class="lk-task"><b>Task:</b> shortlink issue #3, an expired link returns 200 instead of 410. <b>Done when:</b> the model replies with no tool call${mode === 'verify' ? ', and the verify hook agrees if it is on' : ''}. <b>Window:</b> ${fmt(WINDOW)} tokens, small on purpose. The run is scripted and deterministic, not a live model.</p>
<div class="lk-cols">
  ${mode === 'faults' ? `<div class="lk-panel lk-span-all"><label class="lk-field"><span class="lk-label">Fault to inject</span>
    <select data-el="fault">${FAULTS.map(f => `<option value="${f}">${FAULT_NAMES[f]}</option>`).join('')}</select></label></div>` : ''}
  ${mode === 'verify' ? `<div class="lk-panel lk-span-all lk-stack"><label class="lk-toggle"><input type="checkbox" role="switch" data-el="hook">
    <span class="lk-toggle-track" aria-hidden="true"></span><span>Verify hook <span class="lk-toggle-state" data-el="hookState"></span></span></label>
    <div class="lk-scroll" tabindex="0" role="region" aria-label="Outcome with the hook off and on"><table class="lk-table" data-el="cmp"></table></div></div>` : ''}
  <div class="lk-stack">
    <div class="lk-panel" role="img" data-el="meter">
      <div class="lk-meter-head"><b>Context window</b><span data-el="meterRead"></span></div>
      <div class="lk-meter-bar" aria-hidden="true"><span class="lk-meter-seg lk-sw--a" data-seg="system"></span><span class="lk-meter-seg lk-sw--b" data-seg="task"></span><span class="lk-meter-seg lk-sw--c" data-seg="history"></span><span class="lk-meter-seg lk-sw--mark" data-seg="added"></span></div>
      <div class="lk-meter-scale" aria-hidden="true"><span>0</span><span>4k</span><span>8k</span><span>12k</span><span>16k</span></div>
      <ul class="lk-key" aria-hidden="true"><li><i class="lk-sw--a"></i>system and tools</li><li><i class="lk-sw--b"></i>task</li><li><i class="lk-sw--c"></i>history</li><li><i class="lk-sw--mark"></i>added this phase</li></ul>
      <p class="lk-hint lk-mono" data-el="meterSum"></p>
    </div>
    <ol class="lk-flow lk-flow--loop" aria-label="The six phases of one pass">
      <li class="lk-flow-back" style="--from:0;--to:5" aria-hidden="true"><span>not done</span></li>
      ${PHASES.map((p, i) => `<li class="lk-box" data-ph="${i}"><span class="lk-box-n">${i + 1}</span><span class="lk-box-name">${p[0]} <span class="lk-hint">${p[1]}</span></span><span class="lk-box-val is-idle"></span></li>`).join('')}
      <li class="lk-box lk-box--terminal" data-el="term"><span class="lk-box-name">Stop and return</span></li>
    </ol>
  </div>
  <div class="lk-stack">
    <div class="lk-panel"><p class="lk-panel-head"><b>Transcript</b><span class="lk-hint">one row per model call, tokens added</span></p>
      <ol class="lk-trace" data-el="trace" aria-label="Transcript so far"></ol><p class="lk-trace-empty" data-el="empty">No passes yet. Each pass adds a row.</p></div>
    <div class="lk-panel lk-stack lk-stack--tight">
      <div class="lk-readouts">
        <div class="lk-readout"><span class="lk-label">This step</span><strong class="lk-value lk-value--s" data-el="stepTok">0</strong><span class="lk-unit">tokens billed</span></div>
        <div class="lk-readout"><span class="lk-label">This step</span><strong class="lk-value lk-value--s" data-el="stepUsd">$0.0000</strong><span class="lk-unit">dollars</span></div>
        <div class="lk-readout"><span class="lk-label">Run so far</span><strong class="lk-value lk-value--s" data-el="cumTok">0</strong><span class="lk-unit">tokens billed</span></div>
        <div class="lk-readout"><span class="lk-label">Run so far</span><strong class="lk-value lk-value--s" data-el="cumUsd">$0.0000</strong><span class="lk-unit">dollars</span></div>
      </div>
      <p class="lk-hint lk-mono" data-el="formula"></p>
      <label class="lk-field"><span class="lk-label">Illustrative price, $ per million input tokens</span>
        <input type="number" inputmode="decimal" min="0" max="1000" step="0.5" value="${st.price}" data-el="price"></label>
      <p class="lk-hint">Our model, not a measurement. Assumes a prefix cache (the previous request is read back at ${CACHED_RATIO} x the price) and output at ${OUTPUT_RATIO} x. Token sizes are scripted.</p>
    </div>
    ${mode === 'faults' ? `<details class="lk-panel"><summary>Show raw request</summary><div class="lk-scroll" tabindex="0" role="region" aria-label="Messages in the current request"><table class="lk-table" data-el="raw"></table></div></details>` : ''}
    <p class="lk-note" data-el="end" hidden></p>
  </div>
</div>
<div class="lk-controls lk-controls--sticky">
  <p class="lk-status" role="status" aria-live="polite" data-el="status"></p>
  <button class="btn btn--primary" type="button" data-el="step">Step</button>
  <button class="btn" type="button" aria-pressed="false" data-el="run">Run</button>
  <button class="btn btn--quiet" type="button" data-el="reset">Reset</button>
</div>`;
  const el = {}; root.querySelectorAll('[data-el]').forEach(n => { el[n.dataset.el] = n; });
  const boxes = [...root.querySelectorAll('[data-ph]')], back = root.querySelector('.lk-flow-back');
  const segs = {}; root.querySelectorAll('[data-seg]').forEach(n => { segs[n.dataset.seg] = n; });
  const build = () => { steps = script(mode, st.fault, st.hook); };

  function render() {
    const seen = st.phase < 0 ? [] : steps.slice(0, st.pass + 1), c = contextAfter(seen, st.phase < 0 ? 5 : st.phase);
    for (const k in segs) segs[k].style.setProperty('--w', (c[k] / WINDOW * 100).toFixed(2) + '%');
    el.meterRead.textContent = `${fmt(c.total)} / ${fmt(WINDOW)} tokens`;
    el.meterSum.textContent = `${fmt(c.system)} + ${fmt(c.task)} + ${fmt(c.history)} + ${fmt(c.added)} = ${fmt(c.total)}`;
    el.meter.setAttribute('aria-label', `Context window: ${fmt(c.total)} of ${fmt(WINDOW)} tokens used. System and tools ${fmt(c.system)}, task ${fmt(c.task)}, history ${fmt(c.history)}, added this phase ${fmt(c.added)}.`);
    boxes.forEach((b, i) => {
      const v = b.querySelector('.lk-box-val'), d = st.phase >= i ? describe(steps, st.pass, i, mode === 'verify' ? st.hook : undefined) : null;
      v.textContent = d ? d[0] : PHASES[i][2]; v.classList.toggle('is-idle', !d);
      b.className = 'lk-box' + (d && d[2] === 'fail' ? ' is-fail' : '') + (!st.stopped && st.phase === i ? ' is-active' : st.phase > i || st.stopped ? ' is-done' : '');
    });
    el.term.classList.toggle('is-active', st.stopped);
    el.term.querySelector('.lk-box-name').textContent = st.stopped ? `Stop and return: ${steps[st.pass].stop}` : 'Stop and return';
    back.classList.toggle('is-live', !st.stopped && st.pass > 0 && st.phase === 0);
    /* transcript: a row appears when the model has proposed; its tokens fill in as phases complete */
    const rows = seen.filter((s, i) => i < st.pass || st.phase >= 1);
    el.trace.innerHTML = rows.map((s, i) => {
      const live = i === st.pass && !st.stopped, full = i < st.pass || st.phase >= 4;
      const txt = (s.call || 'final answer') + (full || (i === st.pass && st.phase >= 3) ? ' : ' + s.result : '');
      return `<li class="${live ? 'is-active' : 'is-' + s.state}"><span class="lk-trace-n">${s.n}</span><span class="lk-trace-t">${esc(txt)}</span><span class="lk-trace-v">+${fmt(s.out + (full ? s.obs : 0))}</span></li>`;
    }).join('') + (st.stopped ? `<li class="${steps[st.pass].stop === 'done' ? 'is-ok' : 'is-fail'}"><span class="lk-trace-n"></span><span class="lk-trace-t">stop: ${steps[st.pass].stop}</span><span class="lk-trace-v"></span></li>` : '');
    el.empty.hidden = rows.length > 0;
    /* cost: a step is billed when the model has answered (phase 1) */
    const acct = account(steps, st.price), billed = st.phase >= 1 ? st.pass + 1 : st.pass, a = billed ? acct[billed - 1] : null;
    el.stepTok.textContent = a ? fmt(a.tokens) : '0'; el.stepUsd.textContent = usd(a ? a.cost : 0);
    el.cumTok.textContent = a ? fmt(a.cumTokens) : '0'; el.cumUsd.textContent = usd(a ? a.cumCost : 0);
    el.formula.textContent = a
      ? `step ${a.n}: (${fmt(a.input)} x ${st.price} + ${fmt(a.cached)} x ${+(st.price * CACHED_RATIO).toFixed(4)} + ${fmt(a.output)} x ${+(st.price * OUTPUT_RATIO).toFixed(4)}) / 1,000,000 = ${usd(a.cost)}`
      : 'cost = (input x price + cached x 0.1 price + output x 5 price) / 1,000,000';
    if (el.raw) {
      const r = requestAt(steps, st.phase < 0 ? 0 : st.pass);
      el.raw.innerHTML = `<caption>Request for step ${st.phase < 0 ? 1 : st.pass + 1}: ${r.messages.length} messages, ${fmt(r.total)} tokens</caption><thead><tr><th scope="col">Role</th><th scope="col">Content</th><th scope="col" class="r">Tokens</th></tr></thead><tbody><tr><th scope="row">tools</th><td class="wrap">5 tool schemas (a parameter, not a message)</td><td class="r">${fmt(r.tools)}</td></tr>`
        + r.messages.map(m => `<tr><th scope="row">${m.role}</th><td class="wrap lk-mono">${esc(m.what)}</td><td class="r">${fmt(m.size)}</td></tr>`).join('') + '</tbody>';
    }
    if (el.cmp) {
      const off = finalState(script('verify', 'none', false), st.price), on = finalState(script('verify', 'none', true), st.price);
      const row = (h, f) => `<tr><th scope="row">${h}</th><td class="${f(off)[1] || ''}">${f(off)[0]}</td><td class="${f(on)[1] || ''}">${f(on)[0]}</td></tr>`;
      el.cmp.innerHTML = `<caption>Same scripted model, hook off and on</caption><thead><tr><th scope="col"></th><th scope="col">Hook off</th><th scope="col">Hook on</th></tr></thead><tbody>`
        + row('Stop reason', f => [f.stop]) + row('Hidden checker', f => f.correct ? ['passes', 'is-ok'] : ['fails', 'is-fail'])
        + row('Model calls', f => [f.steps]) + row('Tokens billed', f => [fmt(f.tokens)])
        + row('Cost', f => [usd(f.cost)]) + '</tbody>';
      el.cmp.querySelectorAll('tbody td:nth-child(' + (st.hook ? 3 : 2) + ')').forEach(td => td.classList.add('lab-loop-cur'));
      el.hookState.textContent = st.hook ? 'on' : 'off';
    }
    const fin = st.stopped ? finalState(steps, st.price) : null;
    el.end.hidden = !fin;
    if (fin) {
      el.end.className = 'lk-note ' + (fin.accepted && fin.correct ? 'lk-note--pass' : 'lk-note--fail');
      el.end.innerHTML = fin.stop === 'step_cap' ? `<b>Stopped by the cap.</b> ${fin.steps} model calls, ${fmt(fin.tokens)} tokens, no fix written. A cap bounds the spend. It does not finish the task.`
        : !fin.correct ? `<b>Accepted and wrong.</b> Stop reason <code>done</code>, yet the hidden checker fails: the fix special-cases the test input. The edit to the test was denied, so the model satisfied the test another way.`
        : `<b>Accepted and correct.</b> Stop reason <code>done</code> after ${fin.steps} model calls, ${fmt(fin.tokens)} tokens, ${usd(fin.cost)}.`
          + (fin.denials ? ` Denied calls: ${fin.denials}.` : '') + (fin.badCalls ? ` Bad calls: ${fin.badCalls}.` : '') + (steps.fault === 'timeout' ? ` Writes applied: ${fin.applied}, attempts: 2.` : '');
    }
    el.step.disabled = el.run.disabled = st.stopped; el.reset.disabled = st.phase < 0;
  }
  const say = html => { el.status.innerHTML = html; };
  function halt() { if (timer) { clearInterval(timer); timer = null; } el.run.textContent = 'Run'; el.run.setAttribute('aria-pressed', 'false'); }
  function reset() {
    halt(); build(); Object.assign(st, { pass: 0, phase: -1, stopped: false });
    say('Press <b>Step</b> to move one phase through the loop.'); render();
  }
  function advance() {
    if (st.stopped) return;
    if (st.phase === 5) {
      if (steps[st.pass].stop) {
        st.stopped = true; halt();
        const f = finalState(steps);
        say(`<b>Stopped: ${f.stop}.</b> ${f.steps} model calls, ${fmt(f.tokens)} tokens billed, ${Math.round(contextAfter(steps).total / WINDOW * 100)}% of the window used.`);
        render(); if (ctx.onEvent) ctx.onEvent('done', { mode, fault: st.fault, verify: st.hook, stop: f.stop, correct: f.correct });
        return;
      }
      st.pass++; st.phase = 0;
    } else st.phase++;
    say(`<b>Pass ${st.pass + 1}, phase ${st.phase + 1}.</b> ` + describe(steps, st.pass, st.phase, mode === 'verify' ? st.hook : undefined)[1]);
    render();
  }
  const follow = () => {
    const n = st.stopped ? el.term : boxes[st.phase];
    if (n && n.scrollIntoView) n.scrollIntoView({ block: 'nearest', behavior: ctx.reducedMotion ? 'auto' : 'smooth' });
  };
  el.step.addEventListener('click', () => { halt(); advance(); follow(); });
  el.run.addEventListener('click', () => {
    if (timer) { halt(); return; }
    if (ctx.reducedMotion) { while (!st.stopped) advance(); follow(); return; }   // no auto-play: jump to the end
    el.run.textContent = 'Pause'; el.run.setAttribute('aria-pressed', 'true');
    advance(); follow(); timer = setInterval(() => { advance(); follow(); }, 700);
  });
  el.reset.addEventListener('click', reset);
  el.price.addEventListener('input', () => { const v = parseFloat(el.price.value); st.price = Number.isFinite(v) && v >= 0 ? v : 0; render(); });
  if (el.fault) { el.fault.value = st.fault; el.fault.addEventListener('change', () => { st.fault = el.fault.value; reset(); }); }
  if (el.hook) { el.hook.checked = st.hook; el.hook.addEventListener('change', () => { st.hook = el.hook.checked; reset(); }); }
  reset();
  return { destroy() { halt(); root.classList.remove('lab-loop'); root.innerHTML = ''; } };
}
