// Lab: pattern picker. A decision rule written by this course, not a measurement.
export const title = 'Pattern ladder';

export const RUNGS = [
  { key: 'none', name: 'No model', example: 'Expanding a short code is one lookup in the store. api.resolve already does it.' },
  { key: 'single', name: 'Single call', example: 'Label a new issue as bug, feature, refactor or docs from its title and body.' },
  { key: 'chain', name: 'Chain', example: 'Summarise the 30 issues in batches, then draft release notes from the summaries.' },
  { key: 'router', name: 'Router', example: 'Send bugs to the fix prompt, docs defects such as #2 to the docs prompt, and anything that names the admin token to a person.' },
  { key: 'parallel', name: 'Parallel calls', example: 'Write a one-line summary of each of the 30 issues with 30 independent calls, joined by code.' },
  { key: 'orchestrator', name: 'Orchestrator-workers', example: 'Issue #7: a lead splits the work into code, tests and docs, then merges three reports.' },
  { key: 'evaluator', name: 'Evaluator-optimizer', example: 'Draft the docs paragraph for the 429 response; a script checks that it names 429, rate_limit and rate_burst; revise until it does.' },
  { key: 'loop', name: 'Agent loop', example: 'Issue #3: read the failing test, read api.py, edit, run the tests, repeat until the suite is green.' },
  { key: 'multi', name: 'Multi-agent', example: 'Issue #7 when code, tests and docs together exceed one window: each agent keeps its own context and returns a summary.' },
];
export const QUESTIONS = [
  { key: 'rule', text: 'Can a fixed rule or query do it with no model?' },
  { key: 'samePath', text: 'Is the path the same every time?' },
  { key: 'toolDep', text: 'Does the next step depend on what a tool returns?' },
  { key: 'parallel', text: 'Can parts run without seeing each other\'s results?' },
  { key: 'check', text: 'Is there a check a program can run?' },
  { key: 'fits', text: 'Does one context window hold what is needed?' },
];
export const CHIPS = [
  { name: 'Expand a short code', answers: { rule: true } },
  { name: 'Classify an issue', answers: { rule: false, samePath: true, toolDep: false, parallel: false, check: false, fits: true } },
  { name: 'Fix issue #3', answers: { rule: false, samePath: false, toolDep: true, parallel: false, check: true, fits: true } },
  { name: 'Ship issue #7', answers: { rule: false, samePath: false, toolDep: true, parallel: true, check: true, fits: true } },
];
const WHY = {
  none: 'A rule or query gives the same answer every time, costs nothing per call and cannot be talked out of it.',
  single: 'The path is fixed, nothing can be split off and the input fits one window, so one call is the whole job.',
  chain: 'The path is fixed but the material does not fit one window, so code runs a fixed sequence of calls.',
  router: 'The path varies with the input, not with tool results, and no program can check the output: classify once, then branch in code.',
  parallel: 'The path is fixed and the parts are independent, so code fans out the calls and joins the results.',
  orchestrator: 'The parts are independent but the split is not known in advance, so one model call plans it and workers run the parts.',
  evaluator: 'The only thing that varies is how many rounds it takes, and a program can check each round: generate, check, revise.',
  loop: 'Each step depends on what the last tool returned and the parts are coupled, so one model has to choose the next action in a loop.',
  multi: 'Steps depend on tool results, parts are independent and one window cannot hold them all, so each part needs its own context.',
};

// Which question to ask next, or null when the answers so far decide the rung.
export function nextQuestion(a) {
  const has = (k) => typeof a[k] === 'boolean';
  if (!has('rule')) return 'rule';
  if (a.rule) return null;
  if (!has('samePath')) return 'samePath';
  if (!a.samePath && !has('toolDep')) return 'toolDep';
  if (!has('parallel')) return 'parallel';
  const tool = !a.samePath && a.toolDep;
  if (a.samePath && !a.parallel && !has('fits')) return 'fits';
  if (tool && a.parallel && !has('fits')) return 'fits';
  if (!a.samePath && !tool && !a.parallel && !has('check')) return 'check';
  return null;
}

// The lowest rung that fits, or null while a needed answer is missing.
export function recommend(answers) {
  const a = answers || {};
  if (nextQuestion(a)) return null;
  let key;
  if (a.rule) key = 'none';
  else if (a.samePath) key = a.parallel ? 'parallel' : a.fits ? 'single' : 'chain';
  else if (a.toolDep) key = a.parallel ? (a.fits ? 'orchestrator' : 'multi') : 'loop';
  else key = a.parallel ? 'orchestrator' : a.check ? 'evaluator' : 'router';
  const index = RUNGS.findIndex(r => r.key === key);
  return { key, index, rung: index + 1, name: RUNGS[index].name, why: WHY[key], example: RUNGS[index].example };
}

// ---------------------------------------------------------------- view: Primer markup
const INFO = '<svg class="octicon" viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>';

export default function mount(root, props, ctx) {
  let a = {}; let chip = -1; let done = false;
  const uid = 'ld' + Math.random().toString(36).slice(2, 7);
  root.classList.add('lab-ladder');
  root.innerHTML = `<p class="lab-task"><strong>Task:</strong> pick a shortlink job or answer for your own. <strong>The rule:</strong> take the lowest rung that fits. The ordering is this course's; it is a decision rule, not a measurement.</p>
    <div class="lk-cols">
      <div class="lab-col">
        <section class="Box" aria-labelledby="${uid}-eh"><div class="Box-header"><h3 class="Box-title" id="${uid}-eh">Example tasks</h3></div>
          <div class="Box-body lab-ladder-chips">${CHIPS.map((c, i) => `<button class="btn btn-sm" type="button" data-chip="${i}" aria-pressed="false">${c.name}</button>`).join('')}</div></section>
        <section class="Box" aria-labelledby="${uid}-qh"><div class="Box-header"><h3 class="Box-title" id="${uid}-qh">Questions</h3></div>
          <ul data-out="qs"></ul></section>
      </div>
      <div class="lab-col">
        <div data-out="result"></div>
        <section class="Box" aria-labelledby="${uid}-rh"><div class="Box-header d-flex flex-items-center flex-justify-between flex-wrap"><h3 class="Box-title" id="${uid}-rh">The ladder</h3><span class="f6 fgColor-muted">Rung 1 is the lowest</span></div>
          <ol class="lab-ladder-rungs" reversed data-out="rungs"></ol></section>
      </div>
    </div>
    <div class="lk-controls lk-controls--sticky"><p class="lk-status" role="status" aria-live="polite" data-out="status"></p>
      <button class="btn" type="button" data-act="clear">Clear answers</button></div>`;
  const $ = (q) => root.querySelector(q);

  function render() {
    const path = {}; let next;                    // only the questions on the path to the answer are shown
    while ((next = nextQuestion(path)) && typeof a[next] === 'boolean') path[next] = a[next];
    const rec = recommend(a);
    const asked = QUESTIONS.filter(q => q.key in path || q.key === next);
    $('[data-out="qs"]').innerHTML = asked.map((q, i) => `<li class="Box-row lab-ladder-q${q.key === next ? ' Box-row--blue' : ''}"><fieldset>
        <legend class="text-bold"><span class="Counter mr-2">${i + 1}</span>${q.text}</legend>
        <div class="d-flex lab-ladder-yn">
          <label><input type="radio" name="${uid}-${q.key}" value="yes" ${a[q.key] === true ? 'checked' : ''}> Yes</label>
          <label><input type="radio" name="${uid}-${q.key}" value="no" ${a[q.key] === false ? 'checked' : ''}> No</label></div></fieldset></li>`).join('');
    for (const b of root.querySelectorAll('[data-chip]')) { const on = +b.dataset.chip === chip; b.setAttribute('aria-pressed', String(on)); b.classList.toggle('selected', on); }
    $('[data-out="result"]').innerHTML = rec
      ? `<section class="Box Box--blue" aria-label="Recommendation"><div class="Box-header d-flex flex-items-center flex-justify-between flex-wrap">
          <h3 class="Box-title">Lowest rung that fits: <span data-value>${rec.name}</span></h3><span class="Label Label--accent">Rung ${rec.rung} of ${RUNGS.length}</span></div>
          <ul><li class="Box-row"><strong>Why.</strong> ${rec.why}</li><li class="Box-row"><strong>On shortlink.</strong> ${rec.example}</li></ul></section>`
      : `<div class="flash">${INFO}<span>Answer the question on the left. ${asked.length} of at most ${QUESTIONS.length} asked so far; questions that cannot change the answer are skipped.</span></div>`;
    $('[data-out="rungs"]').innerHTML = RUNGS.map((r, i) => {
      const st = !rec ? '' : i === rec.index ? 'is-chosen Box-row--blue' : i > rec.index ? 'is-above Box-row--gray' : '';
      const tag = !rec ? '' : i === rec.index ? '<span class="Label Label--accent">Chosen</span>' : i > rec.index ? '<span class="Label">Not needed</span>' : '';
      return `<li class="Box-row ${st}"><span class="fgColor-muted text-mono">${i + 1}</span><span>${r.name}</span><span class="lab-ladder-tag">${tag}</span></li>`;
    }).reverse().join('');
    $('[data-out="status"]').innerHTML = rec ? `<strong>${rec.name}</strong>, rung ${rec.rung} of ${RUNGS.length}. ${RUNGS.length - rec.rung === 1 ? '1 rung above it is' : `${RUNGS.length - rec.rung} rungs above it are`} not needed.` : `Question ${asked.length}: ${QUESTIONS.find(q => q.key === next).text}`;
    $('[data-act="clear"]').disabled = !Object.keys(a).length;
    if (rec && !done && ctx && ctx.onEvent) { done = true; ctx.onEvent('done', { rung: rec.key }); }
  }
  const onChange = (e) => {
    const el = e.target; if (el.type !== 'radio') return;
    const key = el.name.slice(uid.length + 1), order = QUESTIONS.map(q => q.key), kept = {};
    for (const k of order.slice(0, order.indexOf(key))) if (typeof a[k] === 'boolean') kept[k] = a[k];
    kept[key] = el.value === 'yes'; a = kept; chip = -1; render();
    const nx = nextQuestion(a); const f = root.querySelector(`input[name="${uid}-${nx || key}"]${nx ? '' : ':checked'}`); if (f) f.focus({ preventScroll: !nx });
  };
  const onClick = (e) => {
    const c = e.target.closest('[data-chip]');
    if (c) { chip = +c.dataset.chip; a = { ...CHIPS[chip].answers }; render(); return; }
    if (e.target.closest('[data-act="clear"]')) { a = {}; chip = -1; render(); }
  };
  root.addEventListener('change', onChange); root.addEventListener('click', onClick);
  render();
  return { destroy() { root.removeEventListener('change', onChange); root.removeEventListener('click', onClick); root.classList.remove('lab-ladder'); } };
}
