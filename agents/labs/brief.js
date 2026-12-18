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

// ---------------------------------------------------------------- view
const esc = (x) => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export default function mount(root, props, ctx) {
  const P = props && typeof props === 'object' ? props : {};
  let preset = Object.hasOwn(PRESETS, P.preset) ? P.preset : 'issue7';
  let brief = {}; let done = false; let timer = 0;
  const uid = 'br' + Math.random().toString(36).slice(2, 7);
  const load = () => { brief = Object.fromEntries(FIELDS.map(f => [f.key, { text: PRESETS[preset].text[f.key] || '', off: false }])); };
  load();

  root.classList.add('lab-brief');
  root.innerHTML = `<p class="lk-task" data-out="task"></p>
    <div class="lk-cols">
      <div class="lk-stack">
        <div class="lk-field"><span class="lk-label" id="${uid}-p">Start from</span><div class="lk-seg" role="radiogroup" aria-labelledby="${uid}-p">
          ${Object.entries(PRESETS).map(([k, v]) => `<label><input type="radio" name="${uid}-p" value="${k}"><span>${v.name}</span></label>`).join('')}</div></div>
        ${FIELDS.map(f => `<div class="lk-panel lk-stack lk-stack--tight" data-field="${f.key}">
          <label class="lk-label" for="${uid}-${f.key}"><b>${f.label}</b></label>
          <textarea id="${uid}-${f.key}" rows="4" spellcheck="false" data-text="${f.key}"></textarea>
          <label class="lk-toggle"><input type="checkbox" role="switch" data-off="${f.key}"><span class="lk-toggle-track" aria-hidden="true"></span><span>Leave this out <span class="lk-toggle-state"></span></span></label>
          <p class="lk-note" data-check="${f.key}" hidden></p></div>`).join('')}
      </div>
      <div class="lk-stack">
        <div class="lk-readouts" data-out="count"></div>
        <div class="lk-panel lk-stack lk-stack--tight"><p class="lk-panel-head"><b>What a worker does without it</b><span class="lk-hint">scripted for issue #7</span></p><div class="lk-stack lk-stack--tight" data-out="without"></div></div>
        <div class="lk-panel lk-stack lk-stack--tight"><p class="lk-panel-head"><b>Decisions left to the worker</b></p><div data-out="open"></div></div>
        <div class="lk-panel lk-stack lk-stack--tight"><p class="lk-panel-head"><b>The brief</b><span class="lk-hint">Markdown</span></p>
          <pre class="lk-mono lab-brief-out" tabindex="0" aria-label="Assembled brief" data-out="md"></pre></div>
      </div>
    </div>
    <div class="lk-controls lk-controls--sticky"><p class="lk-status" role="status" aria-live="polite" data-out="status"></p>
      <button class="btn btn--primary" type="button" data-act="copy">Copy brief</button></div>`;
  const $ = (q) => root.querySelector(q);

  function render(full) {
    const pr = PRESETS[preset];
    $('[data-out="task"]').innerHTML = `<b>Task:</b> ${esc(pr.task)} <b>Assumes</b> a capable worker that fills every gap with its own guess.`;
    for (const el of root.querySelectorAll(`input[name="${uid}-p"]`)) el.checked = el.value === preset;
    for (const f of FIELDS) {
      const b = brief[f.key], ta = $(`[data-text="${f.key}"]`), box = $(`[data-off="${f.key}"]`);
      if (full) ta.value = b.text;
      ta.classList.toggle('is-struck', b.off); ta.readOnly = b.off;
      box.checked = b.off; box.parentElement.querySelector('.lk-toggle-state').textContent = b.off ? 'on' : 'off';
      const note = $(`[data-check="${f.key}"]`); let msg = '', cls = 'lk-note';
      if (live(brief, f.key)) {
        if (f.key === 'done') {
          const c = checkDone(b.text);
          msg = c.ok ? `<b>Checkable.</b> Names a ${c.found.join(', a ')}. A program can evaluate it.` : '<b>Not checkable.</b> No command, file, number or test is named, so only a person can judge it.';
          cls += c.ok ? ' lk-note--pass' : ' lk-note--fail';
        } else if (f.key === 'objective') {
          const c = checkObjective(b.text);
          if (!c.ok) { msg = `<b>Too long.</b> ${c.sentences} sentences. Keep the objective to two; move the rest into the other fields.`; cls += ' lk-note--fail'; }
        }
      }
      note.className = cls; note.innerHTML = msg; note.hidden = !msg;
    }
    const open = undetermined(brief), missing = FIELDS.filter(f => !live(brief, f.key));
    const total = FIELDS.reduce((a, f) => a + f.decisions.length, 0);
    const sum = missing.map(f => f.decisions.length).join(' + ') || '0';
    $('[data-out="count"]').innerHTML = `<div class="lk-readout ${open.length ? 'is-mark' : 'is-pass'}"><span class="lk-label">Decisions left to the worker</span><strong class="lk-value">${open.length}</strong><span class="lk-unit">of ${total}${missing.length > 1 ? ` (${sum})` : ''}</span></div>
      <div class="lk-readout"><span class="lk-label">Fields present</span><strong class="lk-value">${FIELDS.length - missing.length}</strong><span class="lk-unit">of ${FIELDS.length}</span></div>`;
    const script = (pr.without || PRESETS.issue7.without);
    $('[data-out="without"]').innerHTML = missing.length
      ? missing.map(f => `<p class="lk-note lk-note--fail"><b>No ${f.label.toLowerCase()}.</b> ${esc(script[f.key])}</p>`).join('')
      : '<p class="lk-note lk-note--pass"><b>Nothing missing.</b> Strike a field out to see what its absence costs.</p>';
    $('[data-out="open"]').innerHTML = open.length
      ? `<ol class="lab-brief-list">${open.map(d => `<li>${esc(d.decision)} <span class="lk-hint">(${FIELDS.find(f => f.key === d.field).label.toLowerCase()})</span></li>`).join('')}</ol>`
      : '<p class="lk-hint">None. Every field says something.</p>';
    const md = assemble(brief);
    $('[data-out="md"]').textContent = md.trim() ? md : '(empty brief)';
    $('[data-act="copy"]').disabled = !md.trim();
    $('[data-out="status"]').innerHTML = open.length
      ? `<b>${open.length} decisions left to the worker</b> across ${missing.length} missing ${missing.length === 1 ? 'field' : 'fields'}.`
      : '<b>0 decisions left to the worker.</b> All five fields are present.';
    if (!done && open.length && ctx && ctx.onEvent) { done = true; ctx.onEvent('done', { open: open.length }); }
  }

  const onInput = (e) => { const k = e.target.dataset.text; if (k) { brief[k].text = e.target.value; render(false); } };
  const onChange = (e) => {
    const el = e.target;
    if (el.dataset.off) { brief[el.dataset.off].off = el.checked; render(false); }
    else if (el.name === uid + '-p') { preset = el.value; load(); render(true); }
  };
  const onClick = async (e) => {
    if (!e.target.closest('[data-act="copy"]')) return;
    const md = assemble(brief); let ok = false;
    try { await navigator.clipboard.writeText(md); ok = true; } catch (err) {
      const pre = $('[data-out="md"]'), r = document.createRange(); r.selectNodeContents(pre);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    }
    $('[data-out="status"]').innerHTML = ok ? '<b>Copied.</b> The brief is on the clipboard as Markdown.' : '<b>Selected.</b> Copy the highlighted brief with your keyboard or the system menu.';
    clearTimeout(timer); timer = setTimeout(() => render(false), 2500);
  };
  root.addEventListener('input', onInput); root.addEventListener('change', onChange); root.addEventListener('click', onClick);
  render(true);
  return { destroy() { clearTimeout(timer); root.removeEventListener('input', onInput); root.removeEventListener('change', onChange); root.removeEventListener('click', onClick); root.classList.remove('lab-brief'); } };
}
