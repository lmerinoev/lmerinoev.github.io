// Lab: brief builder. Consequences are scripted for shortlink issue #7; nothing here is a measurement.
export const title = 'Brief builder';

export const FIELDS = [
  { key: 'objective', label: 'Objective', heading: 'Objective', decisions: [
    'which problem to solve, and for whom',
    'how much of issue #7 is in scope: code, tests, docs',
    'which trade-off wins when two readings of the issue conflict'] },
  { key: 'format', label: 'Output format', heading: 'Output format', decisions: [
    'what shape the report takes',
    'how much detail to send back'] },
  { key: 'tools', label: 'Tools and sources', heading: 'Tools and sources', decisions: [
    'which tools to use and which to leave alone',
    'which file is the source of truth when code and docs disagree'] },
  { key: 'boundaries', label: 'Boundaries', heading: 'Boundaries', decisions: [
    'which files it may edit',
    'whether existing tests may change',
    'when to stop and ask'] },
  { key: 'done', label: 'Done criterion', heading: 'Done when', decisions: [
    'what counts as finished',
    'which check proves it'] },
];

const DONE_7 = 'python3 -m unittest discover -s tests exits 0, a new test under tests/ asserts the 429 response, and docs/api.md mentions 429, rate_limit and rate_burst.';
export const PRESETS = {
  issue7: {
    name: 'Issue #7, one agent',
    task: 'One agent takes the whole of issue #7: per-client rate limiting with code, tests and docs.',
    text: {
      objective: 'Add per-client rate limiting to the shortlink API (issue #7) so that one client cannot exhaust the service. Ship the code, a test and the docs change together.',
      format: 'Reply with the files changed (path and one line each), the last lines of the test run, and anything you could not verify. No full diff.',
      tools: 'Use list_dir, read_file, search, write_file and run_tests. docs/api.md is the contract; issue #7 is the request. No network.',
      boundaries: 'Edit only shortlink/config.py, shortlink/store.py, shortlink/api.py, docs/api.md and new files under tests/. Do not change existing tests. Ask before adding a dependency.',
      done: DONE_7,
    },
    without: {
      objective: 'The agent adds one global request counter. That is a rate limit, but not per client, so the checker for #7 fails when it probes two clients.',
      format: 'The agent returns a long narrative of everything it tried. You read all of it to find which files changed.',
      tools: 'The agent never opens docs/api.md and answers a limited client with 503. The contract and the checker say 429.',
      boundaries: 'An existing test gets in the way, so the agent edits it until the suite passes. #7 needs tests/ writable, so only the brief can draw that line.',
      done: 'The agent reports success without calling run_tests. No test mentions 429 and the docs never name rate_burst.',
    },
  },
  subagent: {
    name: 'Docs worker on #7',
    task: 'An orchestrator split issue #7 into code, tests and docs. This is the brief for the docs worker.',
    text: {
      objective: 'Document the rate limit added for issue #7 in docs/api.md. Readers are API clients who need to know when they get a 429 and how long to wait.',
      format: 'Return three lines: the section you changed, the fields you documented, and any mismatch between code and docs. Same three lines as the code and tests workers.',
      tools: 'Use read_file and search on shortlink/config.py and shortlink/api.py for names and defaults. Write only docs/api.md with write_file. Do not run or edit tests.',
      boundaries: 'Edit docs/api.md only. If the code disagrees with the issue, report the mismatch. Do not fix code.',
      done: 'docs/api.md contains 429, rate_limit, rate_burst and retry_after, and python3 -m unittest discover -s tests still exits 0.',
    },
    without: {
      objective: 'The docs worker rewrites all of docs/api.md for style and never says when a client gets a 429.',
      format: 'The orchestrator cannot merge three differently shaped reports: a diff, a paragraph and a file list. It spends another model call on each to normalise them.',
      tools: 'The worker documents the limit from the issue text instead of the code and gets the default of rate_burst wrong.',
      boundaries: 'The docs worker edits shortlink/api.py, which the code worker is editing at the same time. Two writers, one file.',
      done: 'The worker reports success without running tests. rate_burst is missing from the docs, so the checker for #7 fails.',
    },
  },
  blank: { name: 'Blank', task: 'Write a brief for issue #7 from nothing.', text: {}, without: null },
};

const live = (brief, key) => {
  const f = brief && brief[key];
  const text = typeof f === 'string' ? f : f && !f.off ? f.text || '' : '';
  return text.trim();
};

// Every decision the brief leaves to the worker: the listed decisions of each field that is empty or struck out.
export function undetermined(brief) {
  return FIELDS.flatMap(f => live(brief, f.key) ? [] : f.decisions.map(d => ({ field: f.key, decision: d })));
}

export function sentenceCount(text) {
  return String(text || '').split(/[.!?]+(?:\s+|$)/).filter(x => x.trim()).length;
}

// A program can evaluate a criterion only if it names something to run or to look at.
export function checkDone(text) {
  const t = String(text || '');
  const found = [];
  if (/`[^`]+`|\b(?:python3?|pytest|unittest|npm|node|cargo|curl|grep|git|run_tests)\b|\bexits? (?:with )?(?:code )?\d/i.test(t)) found.push('command');
  if (/[\w/-]+\.(?:py|md|json|js|ts|sql|txt|ya?ml|toml|html|css)\b|\b[\w-]+\/(?=\s|$|[.,;])/i.test(t)) found.push('file');
  if (/\d/.test(t)) found.push('number');
  if (/\btests?\b|\btest_\w+|\bsuite\b|\bassert/i.test(t)) found.push('test');
  return { ok: found.length > 0, found };
}

export function checkObjective(text) { const n = sentenceCount(text); return { ok: n <= 2, sentences: n }; }

export function assemble(brief) {
  return FIELDS.filter(f => live(brief, f.key)).map(f => `## ${f.heading}\n${live(brief, f.key)}`).join('\n\n') + '\n';
}

// ---------------------------------------------------------------- view: Primer markup
const esc = (x) => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Octicons 19, 16px paths (MIT)
const OCT = {
  copy: '<path d="M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 0 1 0 1.5h-1.5a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1.5a.75.75 0 0 1 1.5 0v1.5A1.75 1.75 0 0 1 9.25 16h-7.5A1.75 1.75 0 0 1 0 14.25Z"/><path d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0 1 14.25 11h-7.5A1.75 1.75 0 0 1 5 9.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z"/>',
  check: '<path d="M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm1.5 0a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Zm10.28-1.72-4.5 4.5a.75.75 0 0 1-1.06 0l-2-2a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018l1.47 1.47 3.97-3.97a.751.751 0 0 1 1.042.018.751.751 0 0 1 .018 1.042Z"/>',
  x: '<path d="M2.344 2.343h-.001a8 8 0 0 1 11.314 11.314A8.002 8.002 0 0 1 .234 10.089a8 8 0 0 1 2.11-7.746Zm1.06 10.253a6.5 6.5 0 1 0 9.108-9.275 6.5 6.5 0 0 0-9.108 9.275ZM6.03 4.97 8 6.94l1.97-1.97a.749.749 0 0 1 1.275.326.749.749 0 0 1-.215.734L9.06 8l1.97 1.97a.749.749 0 0 1-.326 1.275.749.749 0 0 1-.734-.215L8 9.06l-1.97 1.97a.749.749 0 0 1-1.275-.326.749.749 0 0 1 .215-.734L6.94 8 4.97 6.03a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018Z"/>',
  alert: '<path d="M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z"/>',
  info: '<path d="M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/>',
};
const oct = (n) => `<svg class="octicon" viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">${OCT[n]}</svg>`;
const toggle = (labelId, attr, key) => `<div class="ToggleSwitch ToggleSwitch--small ToggleSwitch--statusAtEnd">
    <span class="ToggleSwitch-status" aria-hidden="true"><span class="ToggleSwitch-statusOn">On</span><span class="ToggleSwitch-statusOff">Off</span></span>
    <button class="ToggleSwitch-track" type="button" aria-pressed="false" aria-labelledby="${labelId}" ${attr}="${key}">
      <div class="ToggleSwitch-icons" aria-hidden="true">
        <div class="ToggleSwitch-lineIcon"><svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path fill-rule="evenodd" d="M6 1a.75.75 0 0 1 .75.75v8.5a.75.75 0 0 1-1.5 0v-8.5A.75.75 0 0 1 6 1Z"/></svg></div>
        <div class="ToggleSwitch-circleIcon"><svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path fill-rule="evenodd" d="M6 2a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM.5 6a5.5 5.5 0 1 1 11 0 5.5 5.5 0 0 1-11 0Z"/></svg></div>
      </div><div class="ToggleSwitch-knob"></div></button></div>`;
const setToggle = (btn, on) => { btn.setAttribute('aria-pressed', String(on)); btn.closest('.ToggleSwitch').classList.toggle('ToggleSwitch--checked', on); };

export default function mount(root, props, ctx) {
  const P = props && typeof props === 'object' ? props : {};
  let preset = Object.hasOwn(PRESETS, P.preset) ? P.preset : 'issue7';
  let brief = {}; let done = false; let timer = 0;
  const uid = 'br' + Math.random().toString(36).slice(2, 7);
  const load = () => { brief = Object.fromEntries(FIELDS.map(f => [f.key, { text: PRESETS[preset].text[f.key] || '', off: false }])); };
  load();

  root.classList.add('lab-brief');
  root.innerHTML = `<p class="lab-task" data-out="task"></p>
    <div class="lk-cols">
      <div class="lab-col">
        <div class="form-group mt-0"><div class="form-group-header"><label for="${uid}-p">Start from</label></div>
          <div class="form-group-body"><select class="form-select" id="${uid}-p" data-preset>
          ${Object.entries(PRESETS).map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`).join('')}</select></div></div>
        <section class="Box" aria-labelledby="${uid}-fh"><div class="Box-header"><h3 class="Box-title" id="${uid}-fh">Brief fields</h3></div>
        <ul>${FIELDS.map(f => `<li class="Box-row" data-field="${f.key}">
          <div class="d-flex flex-items-center flex-justify-between flex-wrap lab-field-head">
            <label class="text-bold" for="${uid}-${f.key}">${f.label}</label>
            <div class="d-flex flex-items-center"><span class="f6 fgColor-muted mr-2" id="${uid}-${f.key}-off">Leave this out</span>${toggle(`${uid}-${f.key}-off`, 'data-off', f.key)}</div>
          </div>
          <textarea class="form-control input-block" id="${uid}-${f.key}" rows="4" spellcheck="false" data-text="${f.key}"></textarea>
          <div class="flash mt-2" data-check="${f.key}" hidden></div></li>`).join('')}</ul></section>
      </div>
      <div class="lab-col">
        <section class="Box" aria-labelledby="${uid}-sh"><div class="Box-header"><h3 class="Box-title" id="${uid}-sh">Summary</h3></div>
          <div data-out="count"></div></section>
        <section class="Box" aria-labelledby="${uid}-wh"><div class="Box-header d-flex flex-items-center flex-justify-between flex-wrap"><h3 class="Box-title" id="${uid}-wh">What a worker does without it</h3><span class="Label">Scripted for issue #7</span></div>
          <div class="Box-body" data-out="without"></div></section>
        <section class="Box" aria-labelledby="${uid}-oh"><div class="Box-header d-flex flex-items-center flex-justify-between"><h3 class="Box-title" id="${uid}-oh">Decisions left to the worker</h3><span class="Counter" data-out="counter"></span></div>
          <div data-out="open"></div></section>
        <section class="Box" aria-labelledby="${uid}-mh"><div class="Box-header d-flex flex-items-center flex-justify-between"><h3 class="Box-title" id="${uid}-mh">The brief</h3><span class="f6 fgColor-muted">Markdown</span></div>
          <pre class="lab-brief-out text-mono f6" tabindex="0" aria-label="Assembled brief" data-out="md"></pre></section>
      </div>
    </div>
    <div class="lk-controls lk-controls--sticky"><p class="lk-status" role="status" aria-live="polite" data-out="status"></p>
      <button class="btn btn-primary" type="button" data-act="copy">${oct('copy')} Copy brief</button></div>`;
  const $ = (q) => root.querySelector(q);

  function render(full) {
    const pr = PRESETS[preset];
    $('[data-out="task"]').innerHTML = `<strong>Task:</strong> ${esc(pr.task)} <strong>Assumes</strong> a capable worker that fills every gap with its own guess.`;
    $('[data-preset]').value = preset;
    for (const f of FIELDS) {
      const b = brief[f.key], ta = $(`[data-text="${f.key}"]`), box = $(`[data-off="${f.key}"]`);
      if (full) ta.value = b.text;
      ta.classList.toggle('is-struck', b.off); ta.readOnly = b.off;
      setToggle(box, b.off);
      const note = $(`[data-check="${f.key}"]`); let msg = '', cls = 'flash mt-2';
      if (live(brief, f.key)) {
        if (f.key === 'done') {
          const c = checkDone(b.text);
          msg = c.ok ? `${oct('check')}<span><strong>Checkable.</strong> Names a ${c.found.join(', a ')}. A program can evaluate it.</span>` : `${oct('x')}<span><strong>Not checkable.</strong> No command, file, number or test is named, so only a person can judge it.</span>`;
          cls += c.ok ? ' flash-success' : ' flash-error';
        } else if (f.key === 'objective') {
          const c = checkObjective(b.text);
          if (!c.ok) { msg = `${oct('alert')}<span><strong>Too long.</strong> ${c.sentences} sentences. Keep the objective to two; move the rest into the other fields.</span>`; cls += ' flash-warn'; }
        }
      }
      note.className = cls; note.innerHTML = msg; note.hidden = !msg;
    }
    const open = undetermined(brief), missing = FIELDS.filter(f => !live(brief, f.key));
    const total = FIELDS.reduce((a, f) => a + f.decisions.length, 0);
    const sum = missing.map(f => f.decisions.length).join(' + ') || '0';
    $('[data-out="count"]').innerHTML = `<table class="lab-table lab-table--flush"><tbody>
      <tr class="is-key"><th scope="row">Decisions left to the worker</th><td class="text-right text-mono" data-value>${open.length}</td><td class="fgColor-muted">of ${total}${missing.length > 1 ? ` (${sum})` : ''}</td><td>${open.length ? '<span class="Label Label--attention">Open</span>' : '<span class="Label Label--success">None</span>'}</td></tr>
      <tr><th scope="row">Fields present</th><td class="text-right text-mono" data-n>${FIELDS.length - missing.length}</td><td class="fgColor-muted">of ${FIELDS.length}</td><td></td></tr></tbody></table>`;
    const script = (pr.without || PRESETS.issue7.without);
    $('[data-out="without"]').innerHTML = missing.length
      ? missing.map(f => `<div class="flash flash-error">${oct('x')}<span><strong>No ${f.label.toLowerCase()}.</strong> ${esc(script[f.key])}</span></div>`).join('')
      : `<div class="flash flash-success">${oct('check')}<span><strong>Nothing missing.</strong> Strike a field out to see what its absence costs.</span></div>`;
    $('[data-out="counter"]').textContent = open.length;
    $('[data-out="open"]').innerHTML = open.length
      ? `<ol class="lab-brief-list">${open.map(d => `<li class="Box-row">${esc(d.decision)} <span class="Label ml-1">${FIELDS.find(f => f.key === d.field).label}</span></li>`).join('')}</ol>`
      : '<div class="Box-body"><p class="fgColor-muted m-0">None. Every field says something.</p></div>';
    const md = assemble(brief);
    $('[data-out="md"]').textContent = md.trim() ? md : '(empty brief)';
    $('[data-act="copy"]').disabled = !md.trim();
    $('[data-out="status"]').innerHTML = open.length
      ? `<strong>${open.length} decisions left to the worker</strong> across ${missing.length} missing ${missing.length === 1 ? 'field' : 'fields'}.`
      : '<strong>0 decisions left to the worker.</strong> All five fields are present.';
    if (!done && open.length && ctx && ctx.onEvent) { done = true; ctx.onEvent('done', { open: open.length }); }
  }

  const onInput = (e) => { const k = e.target.dataset.text; if (k) { brief[k].text = e.target.value; render(false); } };
  const onChange = (e) => {
    if (e.target.matches('[data-preset]')) { preset = e.target.value; load(); render(true); }
  };
  const onClick = async (e) => {
    const off = e.target.closest('[data-off]');
    if (off) { const k = off.dataset.off; brief[k].off = !brief[k].off; render(false); return; }
    if (!e.target.closest('[data-act="copy"]')) return;
    const md = assemble(brief); let ok = false;
    try { await navigator.clipboard.writeText(md); ok = true; } catch (err) {
      const pre = $('[data-out="md"]'), r = document.createRange(); r.selectNodeContents(pre);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    }
    $('[data-out="status"]').innerHTML = ok ? '<strong>Copied.</strong> The brief is on the clipboard as Markdown.' : '<strong>Selected.</strong> Copy the highlighted brief with your keyboard or the system menu.';
    clearTimeout(timer); timer = setTimeout(() => render(false), 2500);
  };
  root.addEventListener('input', onInput); root.addEventListener('change', onChange); root.addEventListener('click', onClick);
  render(true);
  return { destroy() { clearTimeout(timer); root.removeEventListener('input', onInput); root.removeEventListener('change', onChange); root.removeEventListener('click', onClick); root.classList.remove('lab-brief'); } };
}
