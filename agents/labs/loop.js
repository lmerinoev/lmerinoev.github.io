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

/* Octicons 19 (MIT), 16px path data copied from @primer/octicons/build/svg. */
const PATH = {
  ok: 'M8 16A8 8 0 1 1 8 0a8 8 0 0 1 0 16Zm3.78-9.72a.751.751 0 0 0-.018-1.042.751.751 0 0 0-1.042-.018L6.75 9.19 5.28 7.72a.751.751 0 0 0-1.042.018.751.751 0 0 0-.018 1.042l2 2a.75.75 0 0 0 1.06 0Z',
  fail: 'M2.343 13.657A8 8 0 1 1 13.658 2.343 8 8 0 0 1 2.343 13.657ZM6.03 4.97a.751.751 0 0 0-1.042.018.751.751 0 0 0-.018 1.042L6.94 8 4.97 9.97a.749.749 0 0 0 .326 1.275.749.749 0 0 0 .734-.215L8 9.06l1.97 1.97a.749.749 0 0 0 1.275-.326.749.749 0 0 0-.215-.734L9.06 8l1.97-1.97a.749.749 0 0 0-.326-1.275.749.749 0 0 0-.734.215L8 6.94Z',
  warn: 'M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575ZM8 5a.75.75 0 0 0-.75.75v2.5a.75.75 0 0 0 1.5 0v-2.5A.75.75 0 0 0 8 5Zm1 6a1 1 0 1 0-2 0 1 1 0 0 0 2 0Z',
  dot: 'M8 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z',
  idle: 'M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Z',
  sync: 'M1.705 8.005a.75.75 0 0 1 .834.656 5.5 5.5 0 0 0 9.592 2.97l-1.204-1.204a.25.25 0 0 1 .177-.427h3.646a.25.25 0 0 1 .25.25v3.646a.25.25 0 0 1-.427.177l-1.38-1.38A7.002 7.002 0 0 1 1.05 8.84a.75.75 0 0 1 .656-.834ZM8 2.5a5.487 5.487 0 0 0-4.131 1.869l1.204 1.204A.25.25 0 0 1 4.896 6H1.25A.25.25 0 0 1 1 5.75V2.104a.25.25 0 0 1 .427-.177l1.38 1.38A7.002 7.002 0 0 1 14.95 7.16a.75.75 0 0 1-1.49.178A5.5 5.5 0 0 0 8 2.5Z',
  play: 'M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Zm4.879-2.773 4.264 2.559a.25.25 0 0 1 0 .428l-4.264 2.559A.25.25 0 0 1 6 10.559V5.442a.25.25 0 0 1 .379-.215Z',
  pause: 'M5 2h1a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Zm5 0h1a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Z',
  check: 'M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z',
  stop: 'M4.47.22A.749.749 0 0 1 5 0h6c.199 0 .389.079.53.22l4.25 4.25c.141.14.22.331.22.53v6a.749.749 0 0 1-.22.53l-4.25 4.25A.749.749 0 0 1 11 16H5a.749.749 0 0 1-.53-.22L.22 11.53A.749.749 0 0 1 0 11V5c0-.199.079-.389.22-.53Zm.84 1.28L1.5 5.31v5.38l3.81 3.81h5.38l3.81-3.81V5.31L10.69 1.5ZM8 4a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 4Zm0 8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z',
  chevron: 'M6.22 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042L9.94 8 6.22 4.28a.75.75 0 0 1 0-1.06Z',
};
const oct = (n, cls = '') => `<svg class="octicon${cls ? ' ' + cls : ''}" viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="${PATH[n]}"/></svg>`;
/* A run state as GitHub Actions draws it: icon and colour, with the word in the row text. */
const STATUS = { ok: ['ok', 'fgColor-success'], fail: ['fail', 'fgColor-danger'], warn: ['warn', 'fgColor-attention'], active: ['dot', 'fgColor-accent'], idle: ['idle', 'fgColor-muted'] };
const statusIcon = k => oct(...(STATUS[k] || STATUS.idle));
const SEGS = [['system', '--bgColor-accent-emphasis', 'System and tools'], ['task', '--bgColor-done-emphasis', 'Task'],
  ['history', '--bgColor-neutral-emphasis', 'History'], ['added', '--bgColor-success-emphasis', 'Added this phase']];
const SWITCH_LINE = 'M6 1a.75.75 0 0 1 .75.75v8.5a.75.75 0 0 1-1.5 0v-8.5A.75.75 0 0 1 6 1Z';
const SWITCH_CIRCLE = 'M6 2a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM.5 6a5.5 5.5 0 1 1 11 0 5.5 5.5 0 0 1-11 0Z';
/* Primer ToggleSwitch (view-components). labelId names the visible label. */
const toggleSwitch = (labelId, key) => `<div class="ToggleSwitch ToggleSwitch--statusAtEnd">
  <span class="ToggleSwitch-status" aria-hidden="true"><span class="ToggleSwitch-statusOn">On</span><span class="ToggleSwitch-statusOff">Off</span></span>
  <button class="ToggleSwitch-track" type="button" aria-pressed="false" aria-labelledby="${labelId}" data-el="${key}">
    <div class="ToggleSwitch-icons" aria-hidden="true"><div class="ToggleSwitch-lineIcon"><svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path fill-rule="evenodd" d="${SWITCH_LINE}"/></svg></div>
      <div class="ToggleSwitch-circleIcon"><svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path fill-rule="evenodd" d="${SWITCH_CIRCLE}"/></svg></div></div>
    <div class="ToggleSwitch-knob"></div></button></div>`;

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
<p class="color-fg-muted mb-3"><span class="text-semibold color-fg-default">Task:</span> shortlink issue #3, an expired link returns 200 instead of 410. <span class="text-semibold color-fg-default">Done when:</span> the model replies with no tool call${mode === 'verify' ? ', and the verify hook agrees if it is on' : ''}. <span class="text-semibold color-fg-default">Window:</span> ${fmt(WINDOW)} tokens, small on purpose. The run is scripted and deterministic, not a live model.</p>
${mode === 'faults' ? `<div class="form-group mt-0 mb-3"><div class="form-group-header"><label for="${uid}-fault">Fault to inject</label></div>
  <div class="form-group-body"><select class="form-select" id="${uid}-fault" data-el="fault">${FAULTS.map(f => `<option value="${f}">${FAULT_NAMES[f]}</option>`).join('')}</select></div></div>` : ''}
${mode === 'verify' ? `<div class="Box mb-3"><div class="Box-header d-flex flex-items-center flex-justify-between">
    <h3 class="Box-title" id="${uid}-hook">Verify hook</h3>${toggleSwitch(uid + '-hook', 'hook')}</div>
  <div class="lk-scroll" tabindex="0" role="region" aria-label="Outcome with the hook off and on"><table class="lk-table lab-loop-cmp" data-el="cmp"></table></div></div>` : ''}
<div class="lab-loop-grid">
  <div class="lab-loop-col">
    <div class="Box" role="img" data-el="meter">
      <div class="Box-header d-flex flex-items-center flex-justify-between"><h3 class="Box-title">Context window</h3><span class="text-mono f6 color-fg-muted" data-el="meterRead"></span></div>
      <div class="Box-body">
        <span class="Progress Progress--large" aria-hidden="true">${SEGS.map(([k, v]) => `<span class="Progress-item" data-seg="${k}" style="background-color: var(${v})"></span>`).join('')}</span>
        <div class="d-flex flex-justify-between f6 color-fg-muted text-mono mt-1" aria-hidden="true"><span>0</span><span>4k</span><span>8k</span><span>12k</span><span>16k</span></div>
        <ul class="lab-loop-key f6 mt-2" aria-hidden="true">${SEGS.map(([k, v, l]) => `<li><svg class="octicon" viewBox="0 0 16 16" width="16" height="16" style="color: var(${v})"><path fill="currentColor" d="${PATH.dot}"/></svg><span class="text-semibold">${l}</span> <span class="color-fg-muted text-mono" data-key="${k}"></span></li>`).join('')}</ul>
      </div>
      <div class="Box-footer text-mono f6 color-fg-muted" data-el="meterSum"></div>
    </div>
    <div class="Box">
      <div class="Box-header d-flex flex-items-center flex-justify-between"><h3 class="Box-title">One pass of the loop</h3><span class="Label" data-el="passLabel">Not started</span></div>
      <ol class="lab-loop-list" aria-label="The six phases of one pass">
        ${PHASES.map((p, i) => `<li class="Box-row d-flex lab-loop-row" data-ph="${i}"><span class="lab-loop-ic" data-ic></span><div class="flex-auto min-width-0"><div class="d-flex flex-items-center flex-wrap lab-loop-name"><span class="text-semibold">${i + 1}. ${p[0]}</span><span class="Label">${p[1]}</span></div><div class="text-mono f6 color-fg-muted lab-loop-val"></div></div></li>`).join('')}
        <li class="Box-row d-flex lab-loop-row" data-el="term"><span class="lab-loop-ic" data-ic></span><div class="flex-auto min-width-0"><span class="text-semibold" data-name>Stop and return</span></div></li>
      </ol>
      <div class="Box-footer d-flex flex-items-center f6 color-fg-muted lab-loop-back" data-el="back">${oct('sync')}<span>Not done: control returns to phase 1 with a longer context.</span></div>
    </div>
  </div>
  <div class="lab-loop-col">
    <div class="Box">
      <div class="Box-header d-flex flex-items-center flex-justify-between"><h3 class="Box-title">Transcript</h3><span class="f6 color-fg-muted">one row per model call, tokens added</span></div>
      <ol class="lab-loop-list Box--condensed" data-el="trace" aria-label="Transcript so far"></ol>
      <p class="Box-body color-fg-muted mb-0" data-el="empty">No passes yet. Each pass adds a row.</p>
    </div>
    <div class="Box Box--condensed">
      <div class="Box-header"><h3 class="Box-title">Cost</h3></div>
      <ul class="lab-loop-list">
        <li class="Box-row d-flex flex-justify-between"><span>This step, tokens billed</span><span class="text-mono text-semibold" data-el="stepTok">0</span></li>
        <li class="Box-row d-flex flex-justify-between"><span>This step, dollars</span><span class="text-mono text-semibold" data-el="stepUsd">$0.0000</span></li>
        <li class="Box-row d-flex flex-justify-between"><span>Run so far, tokens billed</span><span class="text-mono text-semibold" data-el="cumTok">0</span></li>
        <li class="Box-row d-flex flex-justify-between"><span>Run so far, dollars</span><span class="text-mono text-semibold" data-el="cumUsd">$0.0000</span></li>
      </ul>
      <div class="Box-footer">
        <p class="text-mono f6 color-fg-muted lab-loop-wrap" data-el="formula"></p>
        <div class="form-group my-3"><div class="form-group-header"><label for="${uid}-price">Illustrative price, $ per million input tokens</label></div>
          <div class="form-group-body"><input class="form-control lab-loop-num" id="${uid}-price" type="number" inputmode="decimal" min="0" max="1000" step="0.5" value="${st.price}" data-el="price" aria-describedby="${uid}-price-note"></div></div>
        <p class="note f6 color-fg-muted mb-0" id="${uid}-price-note">Our model, not a measurement. Assumes a prefix cache (the previous request is read back at ${CACHED_RATIO} x the price) and output at ${OUTPUT_RATIO} x. Token sizes are scripted.</p>
      </div>
    </div>
    ${mode === 'faults' ? `<details class="Box lab-loop-details"><summary class="Box-header d-flex flex-items-center">${oct('chevron')}<span class="Box-title">Raw request</span></summary><div class="lk-scroll" tabindex="0" role="region" aria-label="Messages in the current request"><table class="lk-table" data-el="raw"></table></div></details>` : ''}
    <div class="flash" data-el="end" hidden></div>
  </div>
</div>
<div class="lk-controls lk-controls--sticky">
  <p class="lk-status" role="status" aria-live="polite" data-el="status"></p>
  <button class="btn btn-primary" type="button" data-el="step">Step</button>
  <button class="btn" type="button" aria-pressed="false" data-el="run">${oct('play')}<span>Run</span></button>
  <button class="btn btn-invisible" type="button" data-el="reset">Reset</button>
</div>`;
  const el = {}; root.querySelectorAll('[data-el]').forEach(n => { el[n.dataset.el] = n; });
  const boxes = [...root.querySelectorAll('[data-ph]')];
  const segs = {}; root.querySelectorAll('[data-seg]').forEach(n => { segs[n.dataset.seg] = n; });
  const keys = {}; root.querySelectorAll('[data-key]').forEach(n => { keys[n.dataset.key] = n; });
  const build = () => { steps = script(mode, st.fault, st.hook); };
  const setIcon = (node, k) => { node.querySelector('[data-ic]').innerHTML = statusIcon(k); };

  function render() {
    const seen = st.phase < 0 ? [] : steps.slice(0, st.pass + 1), c = contextAfter(seen, st.phase < 0 ? 5 : st.phase);
    for (const k in segs) { segs[k].style.width = (c[k] / WINDOW * 100).toFixed(2) + '%'; keys[k].textContent = fmt(c[k]); }
    el.meterRead.textContent = `${fmt(c.total)} / ${fmt(WINDOW)} tokens`;
    el.meterSum.textContent = `${fmt(c.system)} + ${fmt(c.task)} + ${fmt(c.history)} + ${fmt(c.added)} = ${fmt(c.total)}`;
    el.meter.setAttribute('aria-label', `Context window: ${fmt(c.total)} of ${fmt(WINDOW)} tokens used. System and tools ${fmt(c.system)}, task ${fmt(c.task)}, history ${fmt(c.history)}, added this phase ${fmt(c.added)}.`);
    boxes.forEach((b, i) => {
      const v = b.querySelector('.lab-loop-val'), d = st.phase >= i ? describe(steps, st.pass, i, mode === 'verify' ? st.hook : undefined) : null;
      const active = !st.stopped && st.phase === i, done = st.phase > i || st.stopped;
      v.textContent = d ? d[0] : PHASES[i][2];
      b.classList.toggle('Box-row--blue', active);
      setIcon(b, active ? 'active' : d && d[2] === 'fail' ? 'fail' : d && d[2] === 'warn' ? 'warn' : done ? 'ok' : 'idle');
      if (active) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });
    const stopKind = st.stopped ? (steps[st.pass].stop === 'done' ? 'ok' : 'fail') : 'idle';
    setIcon(el.term, stopKind);
    el.term.querySelector('[data-name]').textContent = st.stopped ? `Stop and return: ${steps[st.pass].stop}` : 'Stop and return';
    el.passLabel.textContent = st.phase < 0 ? 'Not started' : st.stopped ? 'Stopped' : `Pass ${st.pass + 1}`;
    el.passLabel.className = 'Label' + (st.stopped ? (stopKind === 'ok' ? ' Label--success' : ' Label--danger') : st.phase >= 0 ? ' Label--accent' : '');
    const live = !st.stopped && st.pass > 0 && st.phase === 0;
    el.back.classList.toggle('color-fg-muted', !live); el.back.classList.toggle('fgColor-accent', live); el.back.classList.toggle('text-semibold', live);
    /* transcript: a row appears when the model has proposed; its tokens fill in as phases complete */
    const rows = seen.filter((s, i) => i < st.pass || st.phase >= 1);
    el.trace.innerHTML = rows.map((s, i) => {
      const live = i === st.pass && !st.stopped, full = i < st.pass || st.phase >= 4;
      const txt = (s.call || 'final answer') + (full || (i === st.pass && st.phase >= 3) ? ' : ' + s.result : '');
      return `<li class="Box-row d-flex lab-loop-row${live ? ' Box-row--blue' : ''}"><span class="lab-loop-ic">${statusIcon(live ? 'active' : s.state)}</span><span class="color-fg-muted text-mono f6 lab-loop-n">${s.n}</span><span class="flex-auto min-width-0 text-mono f6 lab-loop-wrap${s.state === 'fail' && !live ? ' fgColor-danger' : ''}">${esc(txt)}</span><span class="text-mono f6 color-fg-muted no-wrap">+${fmt(s.out + (full ? s.obs : 0))}</span></li>`;
    }).join('') + (st.stopped ? `<li class="Box-row d-flex lab-loop-row"><span class="lab-loop-ic">${statusIcon(stopKind)}</span><span class="lab-loop-n"></span><span class="flex-auto text-semibold">stop: ${steps[st.pass].stop}</span></li>` : '');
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
        + r.messages.map(m => `<tr><th scope="row">${m.role}</th><td class="wrap"><code>${esc(m.what)}</code></td><td class="r">${fmt(m.size)}</td></tr>`).join('') + '</tbody>';
    }
    if (el.cmp) {
      const off = finalState(script('verify', 'none', false), st.price), on = finalState(script('verify', 'none', true), st.price);
      const lab = (t, k) => `<span class="Label Label--${k}">${t}</span>`;
      const row = (h, f) => `<tr><th scope="row">${h}</th><td>${f(off)}</td><td>${f(on)}</td></tr>`;
      el.cmp.innerHTML = `<caption class="sr-only">Same scripted model, hook off and on</caption><thead><tr><th scope="col">Same scripted model</th><th scope="col">Hook off</th><th scope="col">Hook on</th></tr></thead><tbody>`
        + row('Stop reason', f => `<code>${f.stop}</code>`) + row('Hidden checker', f => f.correct ? lab('Passes', 'success') : lab('Fails', 'danger'))
        + row('Model calls', f => f.steps) + row('Tokens billed', f => fmt(f.tokens))
        + row('Cost', f => usd(f.cost)) + '</tbody>';
      el.cmp.querySelectorAll('tr > :nth-child(' + (st.hook ? 3 : 2) + ')').forEach(td => td.classList.add('lab-loop-cur'));
      const tr = root.querySelector('.ToggleSwitch'), b = tr.querySelector('button');
      tr.classList.toggle('ToggleSwitch--checked', st.hook); b.setAttribute('aria-pressed', String(st.hook));
    }
    const fin = st.stopped ? finalState(steps, st.price) : null;
    el.end.hidden = !fin;
    if (fin) {
      const good = fin.accepted && fin.correct;
      el.end.className = 'flash ' + (good ? 'flash-success' : 'flash-error');
      el.end.innerHTML = oct(good ? 'check' : 'stop') + (fin.stop === 'step_cap' ? `<strong>Stopped by the cap.</strong> ${fin.steps} model calls, ${fmt(fin.tokens)} tokens, no fix written. A cap bounds the spend. It does not finish the task.`
        : !fin.correct ? `<strong>Accepted and wrong.</strong> Stop reason <code>done</code>, yet the hidden checker fails: the fix special-cases the test input. The edit to the test was denied, so the model satisfied the test another way.`
        : `<strong>Accepted and correct.</strong> Stop reason <code>done</code> after ${fin.steps} model calls, ${fmt(fin.tokens)} tokens, ${usd(fin.cost)}.`
          + (fin.denials ? ` Denied calls: ${fin.denials}.` : '') + (fin.badCalls ? ` Bad calls: ${fin.badCalls}.` : '') + (steps.fault === 'timeout' ? ` Writes applied: ${fin.applied}, attempts: 2.` : ''));
    }
    el.step.disabled = el.run.disabled = st.stopped; el.reset.disabled = st.phase < 0;
  }
  const say = html => { el.status.innerHTML = html; };
  function halt() { if (timer) { clearInterval(timer); timer = null; } el.run.innerHTML = oct('play') + '<span>Run</span>'; el.run.setAttribute('aria-pressed', 'false'); }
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
    el.run.innerHTML = oct('pause') + '<span>Pause</span>'; el.run.setAttribute('aria-pressed', 'true');
    advance(); follow(); timer = setInterval(() => { advance(); follow(); }, 700);
  });
  el.reset.addEventListener('click', reset);
  el.price.addEventListener('input', () => { const v = parseFloat(el.price.value); st.price = Number.isFinite(v) && v >= 0 ? v : 0; render(); });
  if (el.fault) { el.fault.value = st.fault; el.fault.addEventListener('change', () => { st.fault = el.fault.value; reset(); }); }
  if (el.hook) el.hook.addEventListener('click', () => { st.hook = !st.hook; reset(); });
  reset();
  return { destroy() { halt(); root.classList.remove('lab-loop'); root.innerHTML = ''; } };
}
