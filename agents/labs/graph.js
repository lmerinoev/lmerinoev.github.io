// Lab: graph. A graph runner for the shortlink issue flow with typed state, a crash and three recoveries.
// Our model: every node is scripted and deterministic. Token and latency figures are illustrative constants.
export const title = 'Graph runner';

/* ---------- the model (pure; tested in _build/test-lab-graph.mjs) ---------- */

export const FIELDS = [
  ['issue', 'int'], ['kind', 'str | null'], ['plan', 'str | null'], ['patch', 'str | null'], ['review', '"pass" | "fail" | null'],
  ['attempts', 'int'], ['approved', 'bool'], ['merged', 'bool'], ['effects', 'list[str]'],
];
const TYPED = FIELDS.map(f => f[0]).filter(f => f !== 'effects');
const REVIEWERS = [{ name: 'Contract', latency: 4, catches: false }, { name: 'Boundary', latency: 9, catches: true }, { name: 'Style', latency: 6, catches: false }];

/** max of the branch latencies: a join waits for its slowest branch. */
export function joinTime(latencies) { return latencies.length ? Math.max(...latencies) : 0; }

/** A patch id depends on which run produced it: a model call that runs again is a new sample. */
export function patchId(run, attempt) {
  let h = 2166136261 ^ (run * 7919 + attempt * 104729);
  h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16;
  return 'p-' + ((h >>> 0) % 65536).toString(16).padStart(4, '0');
}

/** scenario "shortlink": the first review fails once. "clean": it passes. fanout: three reviewers and a join. */
export function makeGraph({ scenario = 'shortlink', failFirst = scenario !== 'clean', fanout = false } = {}) {
  const lat = REVIEWERS.map(r => r.latency);
  return {
    failFirst, fanout, reviewers: REVIEWERS, maxAttempts: 3, order: ['triage', 'fix', 'review', 'approval', 'merge'],
    nodes: {
      triage: { name: 'Triage', kind: 'model', tokens: 1800, latency: 5, reads: ['issue'], writes: ['kind', 'plan'] },
      fix: { name: 'Fix', kind: 'model', tokens: 6400, latency: 40, reads: ['issue', 'plan', 'review'], writes: ['patch', 'attempts'] },
      review: { name: fanout ? 'Review, three reviewers' : 'Review', kind: 'model', calls: fanout ? 3 : 1, tokens: 3200 * (fanout ? 3 : 1), latency: fanout ? joinTime(lat) : 6, reads: ['patch'], writes: ['review'] },
      approval: { name: 'Human approval', kind: 'human', tokens: 0, latency: 30, reads: ['patch', 'review'], writes: ['approved'] },
      merge: { name: 'Merge', kind: 'effect', tokens: 0, latency: 2, reads: ['patch', 'approved'], writes: ['merged', 'effects'] },
    },
  };
}

/** crash: "none", "after-fix" (the process dies after the fix checkpoint) or "during-merge" (after the effect, before the checkpoint). */
export function initState({ crash = 'none' } = {}) {
  return {
    issue: 3, kind: null, plan: null, patch: null, review: null, attempts: 0, approved: false, merged: false, effects: [],
    next: 'triage', status: 'ready', run: 1, tokens: 0, calls: 0, clock: 0, visits: [], ledger: {}, checkpoint: null,
    crash, crashFired: false, crashedAt: null, useKey: false, recovered: null,
  };
}

const snapshot = s => ({ ...Object.fromEntries(TYPED.map(f => [f, s[f]])), next: s.next });

/** Run the node that holds control. Returns a new state; never changes the one passed in. */
export function step(state, graph) {
  if (state.status !== 'ready') return state;
  const id = state.next, node = graph.nodes[id];
  const s = { ...state, effects: [...state.effects], visits: [...state.visits], ledger: { ...state.ledger } };
  const visit = { node: id, run: s.run, tokens: node.tokens, latency: node.latency, note: '' };
  if (id === 'triage') { s.kind = 'bug'; s.plan = 'api.resolve: 410 from the second expires_at on'; visit.note = 'kind: bug'; s.next = 'fix'; }
  else if (id === 'fix') { s.attempts += 1; s.patch = patchId(s.run, s.attempts); s.review = null; s.approved = false; visit.note = `patch ${s.patch}, attempt ${s.attempts}`; s.next = 'review'; }
  else if (id === 'review') {
    const fail = graph.failFirst && s.attempts === 1;
    s.review = fail ? 'fail' : 'pass';
    visit.note = fail ? 'fail: 200 at now == expires_at' : 'pass';
    s.next = fail && s.attempts < graph.maxAttempts ? 'fix' : fail ? 'done' : 'approval';
  } else if (id === 'approval') { s.approved = true; visit.note = 'approved'; s.next = 'merge'; }
  else if (id === 'merge') {
    const key = `issue-${s.issue}:merge:${s.patch}`;
    if (s.useKey && s.ledger[key]) { visit.replayed = true; visit.note = 'key found: recorded result returned'; }
    else { s.effects.push(`merge ${s.patch} into main (run ${s.run})`); s.ledger[key] = 'complete'; visit.note = `merged ${s.patch}`; }
    if (s.crash === 'during-merge' && !s.crashFired) {
      visit.crashed = true; visit.note = 'effect sent, crash before checkpoint';
      s.visits.push(visit); s.clock += node.latency;
      return { ...s, crashFired: true, status: 'crashed', crashedAt: 'merge' };
    }
    s.merged = true; s.next = 'done';
  }
  s.tokens += node.tokens; s.calls += node.kind === 'model' ? node.calls || 1 : 0; s.clock += node.latency;
  s.visits.push(visit);
  s.checkpoint = snapshot(s);
  if (s.next === 'done') s.status = 'done';
  if (id === 'fix' && s.crash === 'after-fix' && !s.crashFired) { s.crashFired = true; s.status = 'crashed'; s.crashedAt = 'fix'; }
  return s;
}

/** strategy: "restart" | "resume" (checkpoint, no idempotency key) | "resume-key" (checkpoint, key checked against the ledger). */
export function recover(state, strategy) {
  if (state.status !== 'crashed') return state;
  const keep = { ...state, status: 'ready', recovered: strategy, useKey: strategy === 'resume-key' };
  if (strategy === 'restart') return { ...keep, kind: null, plan: null, patch: null, review: null, attempts: 0, approved: false, merged: false, next: 'triage', run: state.run + 1, checkpoint: null };
  return { ...keep, ...(state.checkpoint || { next: 'triage' }) };
}

export function runToStop(state, graph) {
  let s = state;
  for (let i = 0; i < 50 && s.status === 'ready'; i++) s = step(s, graph);
  return s;
}

/** The whole story for one crash and one recovery, run to the end. */
export function outcome(opts, strategy) {
  const g = makeGraph(opts);
  let s = runToStop(initState(opts), g);
  if (s.status === 'crashed') s = runToStop(recover(s, strategy), g);
  return { tokens: s.tokens, calls: s.calls, merges: s.effects.length, patch: s.patch, clock: s.clock, visits: s.visits.map(v => v.node), effects: s.effects };
}

/* ---------- view ---------- */

const int = n => n.toLocaleString('en-US');
const STRATS = [['restart', 'Restart from the top'], ['resume', 'Resume from checkpoint, no idempotency key'], ['resume-key', 'Resume from checkpoint with idempotency key']];
const show = v => v === null ? 'null' : typeof v === 'string' ? `"${v}"` : String(v);

export default function mount(root, props = {}, ctx = {}) {
  const uid = 'g' + Math.random().toString(36).slice(2, 8);
  const opts = { scenario: props.scenario === 'clean' ? 'clean' : 'shortlink', failFirst: props.scenario !== 'clean', fanout: !!props.fanout, crash: ['after-fix', 'during-merge'].includes(props.crash) ? props.crash : 'none' };
  let g = makeGraph(opts), st = initState(opts), timer = null;
  root.innerHTML = `
    <p class="lk-task"><b>Task:</b> take shortlink issue #3 (expired link returns 200, contract says 410) from triage to merge. <b>Our model:</b> every node is scripted; tokens and seconds are fixed illustrative numbers.</p>
    <div class="lk-cols">
      <div class="lk-panel lk-span-all"><div class="lk-fields">
        <div class="lk-field"><span class="lk-label" id="${uid}-c">Crash</span><div class="lk-seg" role="radiogroup" aria-labelledby="${uid}-c">
          ${[['none', 'None'], ['after-fix', 'After fix'], ['during-merge', 'During merge']].map(([v, t]) => `<label><input type="radio" name="${uid}-crash" data-key="crash" value="${v}"${v === opts.crash ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div></div>
        <div class="lk-field">
          <label class="lk-toggle"><input type="checkbox" role="switch" data-key="failFirst"${opts.failFirst ? ' checked' : ''}><span class="lk-toggle-track" aria-hidden="true"></span><span>First review fails <span class="lk-toggle-state"></span></span></label>
          <label class="lk-toggle"><input type="checkbox" role="switch" data-key="fanout"${opts.fanout ? ' checked' : ''}><span class="lk-toggle-track" aria-hidden="true"></span><span>Fan out review to three reviewers <span class="lk-toggle-state"></span></span></label>
        </div></div><p class="lk-hint">Changing a switch rewinds the run.</p></div>
      <div class="lk-panel"><p class="lk-panel-head"><b>Graph</b><span class="lk-hint">a checkpoint is written after each node</span></p><div data-el="flow"></div><div data-el="fan"></div></div>
      <div class="lk-stack">
        <div class="lk-panel"><div class="lk-scroll" tabindex="0" role="region" aria-label="Typed state" data-el="state"></div></div>
        <div class="lk-panel"><p class="lk-panel-head"><b>Side effects log</b><span class="lk-hint">the world outside: a crash does not undo it</span></p><div data-el="effects"></div></div>
      </div>
      <div class="lk-readouts lk-span-all" data-el="readouts"></div>
      <div class="lk-panel lk-span-all" data-el="recovery" hidden></div>
      <div class="lk-panel lk-span-all"><p class="lk-note lab-graph-sum" data-el="formula"></p></div>
    </div>
    <div class="lk-controls lk-controls--sticky">
      <p class="lk-status" role="status" aria-live="polite" data-el="status"></p>
      <button class="btn btn--primary" type="button" data-act="step">Step</button>
      <button class="btn" type="button" data-act="run" aria-pressed="false">Run</button>
      <button class="btn btn--quiet" type="button" data-act="rewind">Rewind</button>
    </div>`;
  const el = Object.fromEntries([...root.querySelectorAll('[data-el]')].map(n => [n.dataset.el, n]));
  const btn = a => root.querySelector(`[data-act="${a}"]`);
  const stop = () => { clearInterval(timer); timer = null; btn('run').setAttribute('aria-pressed', 'false'); };

  const render = () => {
    const last = st.visits[st.visits.length - 1], active = st.status === 'ready' ? st.next : null;
    const lastOf = id => [...st.visits].reverse().find(v => v.node === id && v.run === st.run) || (st.recovered !== 'restart' ? [...st.visits].reverse().find(v => v.node === id) : null);
    root.querySelectorAll('.lk-toggle input').forEach(i => { i.parentElement.querySelector('.lk-toggle-state').textContent = i.checked ? 'on' : 'off'; });
    const looping = last && last.node === 'review' && st.next === 'fix' && st.status === 'ready';
    el.flow.innerHTML = `<ol class="lk-flow lk-flow--loop" aria-label="Issue flow: triage, fix, review, human approval, merge. A failed review returns to fix.">
      <li class="lk-flow-back${looping ? ' is-live' : ''}" style="--from:1;--to:2" aria-hidden="true"><span>fail</span></li>
      ${g.order.map((id, i) => { const n = g.nodes[id], v = lastOf(id), crashed = st.status === 'crashed' && st.crashedAt === id;
        return `<li class="lk-box${id === active ? ' is-active' : v ? ' is-done' : ''}${crashed || (v && id === 'review' && st.review === 'fail' && id !== active) ? ' is-fail' : ''}"><span class="lk-box-n">${i + 1}</span><span class="lk-box-name">${n.name}</span><span class="lk-box-val${v ? '' : ' is-idle'}">${crashed ? (id === 'fix' ? `${v.note}. Crash after checkpoint` : v.note) : v ? v.note : n.kind === 'model' ? `model call, ${int(n.tokens)} tokens` : n.kind === 'human' ? 'waits for a person' : 'side effect on main'}</span></li>`; }).join('')}
      <li class="lk-box lk-box--terminal${st.status === 'done' ? ' is-active' : ''}${st.status === 'done' && !st.merged ? ' is-fail' : ''}"><span class="lk-box-name">${st.status === 'done' && !st.merged ? 'Stopped: attempt cap' : 'Done: merged'}</span></li></ol>`;
    const lat = g.reviewers.map(r => r.latency), J = joinTime(lat);
    el.fan.innerHTML = g.fanout ? `<p class="lk-label lab-graph-fanhead">Review fans out, then joins</p>
      <div class="lk-lanes" style="--cols:${J}" role="img" aria-label="Three reviewers in parallel take ${lat.join(', ')} seconds. The join waits ${J} seconds.">
      ${g.reviewers.map(r => `<div class="lk-lane"><span class="lk-lane-name">${r.name}</span><div class="lk-lane-track"><i class="lk-span${r.latency === J ? '' : ' lk-sw--c'}" style="--from:0;--to:${r.latency}">${r.latency} s</i><span class="lk-cursor" style="--at:${J}"></span></div></div>`).join('')}
      <div class="lk-lane-axis" aria-hidden="true"><span></span><span><span>0</span><span>join at ${J} s</span></span></div></div>
      <p class="lk-hint">join time = max(${lat.join(', ')}) = ${J} s. One after another: ${lat.join(' + ')} = ${lat.reduce((a, b) => a + b, 0)} s. Verdict: fail if any reviewer fails. Tokens: 3 x 3,200.</p>` : '';
    const node = g.nodes[active || last?.node], who = active ? 'next' : 'last';
    el.state.innerHTML = `<table class="lk-table"><caption>State${node ? `, ${who} node: ${node.name.toLowerCase()}` : ''}</caption><thead><tr><th scope="col">Field</th><th scope="col">Type</th><th scope="col">Value</th><th scope="col">${active ? 'Node will' : 'Node did'}</th></tr></thead><tbody>
      ${FIELDS.map(([f, type]) => { const w = node?.writes.includes(f), r = node?.reads.includes(f);
        return `<tr${w ? ' class="is-active"' : ''}><th scope="row"><code>${f}</code></th><td><code>${type}</code></td><td class="wrap"><code>${f === 'effects' ? `[${st.effects.length} item${st.effects.length === 1 ? '' : 's'}]` : show(st[f])}</code></td><td>${w && r ? 'read, write' : w ? '<b>write</b>' : r ? 'read' : ''}</td></tr>`; }).join('')}</tbody></table>
      <p class="lk-hint">Position: <code>next = "${st.next}"</code>, run ${st.run}. Checkpoint: ${st.checkpoint ? `after ${[...st.visits].reverse().find(v => !v.crashed)?.node}, next = "${st.checkpoint.next}", merged = ${st.checkpoint.merged}` : 'none yet'}.</p>`;
    el.effects.innerHTML = st.effects.length ? `<ol class="lk-trace" aria-label="Side effects">${st.effects.map((e, i) => `<li class="${i ? 'is-fail' : 'is-ok'}"><span class="lk-trace-n">${i + 1}</span><span class="lk-trace-t">${e}${i ? (st.effects[0].split(' ')[1] === e.split(' ')[1] ? ', duplicate' : ', a second, different patch') : ''}</span><span class="lk-trace-v"></span></li>`).join('')}</ol>` : '<p class="lk-trace-empty">Nothing has left the sandbox yet. Only merge writes here.</p>';
    el.readouts.innerHTML = `
      <div class="lk-readout"><span class="lk-label">Model tokens</span><strong class="lk-value lk-value--s">${int(st.tokens)}</strong><span class="lk-unit">${st.calls} model call${st.calls === 1 ? '' : 's'}</span></div>
      <div class="lk-readout ${st.effects.length > 1 ? 'is-fail' : ''}"><span class="lk-label">Merge effects</span><strong class="lk-value lk-value--s">${st.effects.length}</strong><span class="lk-unit">${st.effects.length > 1 ? 'the effect happened twice' : 'on main'}</span></div>
      <div class="lk-readout"><span class="lk-label">Elapsed</span><strong class="lk-value lk-value--s">${int(st.clock)}</strong><span class="lk-unit">s, sum of node latencies</span></div>
      <div class="lk-readout"><span class="lk-label">Run</span><strong class="lk-value lk-value--s">${st.run}</strong><span class="lk-unit">${st.recovered ? 'after ' + (st.recovered === 'restart' ? 'restart' : 'resume') : 'first execution'}</span></div>`;
    el.recovery.hidden = !st.crashFired;
    if (st.crashFired) {
      const clean = outcome({ ...opts, crash: 'none' }), out = STRATS.map(([k, t]) => [k, t, outcome(opts, k)]);
      const why = { restart: `Restart ran every model call again: tokens grew from ${int(clean.tokens)} to ${int(out[0][2].tokens)}, and the new fix call is a new sample, so the patch id changed.${out[0][2].merges > 1 ? ' The first merge had already happened, so main received two different patches.' : ''}`, resume: out[1][2].merges > 1 ? 'The checkpoint says merged = false, so merge ran again. Without a key nothing told it the effect had already been sent.' : 'The checkpoint held the patch, so no model call was repeated. Merge had not run yet, so the key did not matter here.', 'resume-key': out[2][2].merges > 1 ? '' : (opts.crash === 'during-merge' ? 'Merge ran again, found its key in the ledger and returned the recorded result. One effect.' : 'The checkpoint held the patch, so no model call was repeated. Merge ran once.') };
      el.recovery.innerHTML = `<p class="lk-note lk-note--fail"><b>Crash ${st.crashedAt === 'merge' ? 'during merge' : 'after fix'}.</b> ${st.crashedAt === 'merge' ? 'The merge reached main and the ledger recorded its key, then the process died before the checkpoint. The checkpoint still says merged = false.' : 'The fix node finished and its checkpoint was written, then the process died.'} Choose a recovery.</p>
        <div class="lab-graph-recover">${STRATS.map(([k, t]) => `<button class="btn" type="button" data-recover="${k}" aria-pressed="${st.recovered === k}"${st.status === 'crashed' ? '' : ' disabled'}>${t}</button>`).join('')}</div>
        ${st.recovered ? `<div class="lk-scroll" tabindex="0" role="region" aria-label="Each recovery run to the end"><table class="lk-table"><caption>Each recovery, run to the end (no crash: ${int(clean.tokens)} tokens, 1 merge)</caption><thead><tr><th scope="col">Recovery</th><th scope="col" class="r">Tokens</th><th scope="col" class="r">Merges</th><th scope="col">Patch on main</th></tr></thead><tbody>
        ${out.map(([k, t, o]) => `<tr${k === st.recovered ? ' class="is-active"' : ''}><th scope="row" class="wrap">${t}</th><td class="r">${int(o.tokens)}</td><td class="r ${o.merges > 1 ? 'is-fail' : 'is-ok'}">${o.merges}</td><td class="wrap"><code>${[...new Set(o.effects.map(e => e.split(' ')[1]))].join(', ')}</code></td></tr>`).join('')}</tbody></table></div>
        <p class="lk-note"><b>${STRATS.find(x => x[0] === st.recovered)[1]}.</b> ${why[st.recovered]}</p>` : '<p class="lk-hint">Predict tokens and merge count for each button before you press one. The table appears after your choice.</p>'}`;
    }
    el.formula.innerHTML = st.visits.length ? `<b>Model tokens</b> = ${st.visits.filter(v => v.tokens && !v.crashed).map(v => `${v.node}${st.run > 1 || st.visits.some(x => x.run > 1) ? ` (run ${v.run})` : ''} ${int(v.tokens)}`).join(' + ') || '0'} = ${int(st.tokens)}. Approval and merge call no model.` : '<b>Model tokens</b> = the sum over model calls made so far, in every run. A call that runs again is paid again.';
    const msg = st.status === 'crashed' ? `<b>Crashed ${st.crashedAt === 'merge' ? 'during merge' : 'after fix'}.</b> Pick one of the three recoveries.`
      : st.status === 'done' ? `<b>Done.</b> ${int(st.tokens)} model tokens, ${st.effects.length} merge effect${st.effects.length === 1 ? '' : 's'} on main${st.effects.length > 1 ? ': one too many' : ''}.`
      : last ? `<b>${g.nodes[last.node].name}:</b> ${last.note}. Next: ${g.nodes[st.next].name.toLowerCase()}${looping ? ', by the conditional edge' : ''}.` : 'Press <b>Step</b> to run the node that holds control.';
    el.status.innerHTML = msg;
    btn('step').disabled = btn('run').disabled = st.status !== 'ready';
  };
  const advance = () => {
    st = step(st, g);
    if (st.status !== 'ready') { stop(); if (st.status === 'done') ctx.onEvent?.('done', { tokens: st.tokens, merges: st.effects.length, recovered: st.recovered }); }
    render();
    const focus = st.status === 'crashed' ? el.recovery : root.querySelector('.lk-box.is-active');
    focus?.scrollIntoView({ block: 'nearest', behavior: ctx.reducedMotion ? 'auto' : 'smooth' });
  };
  const rewind = () => { stop(); g = makeGraph(opts); st = initState(opts); render(); };
  const onClick = e => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.recover) { st = recover(st, b.dataset.recover); render(); }
    else if (b.dataset.act === 'step') { stop(); advance(); }
    else if (b.dataset.act === 'rewind') rewind();
    else if (b.dataset.act === 'run') {
      if (timer) return stop();
      if (ctx.reducedMotion) { while (st.status === 'ready') advance(); return; }
      b.setAttribute('aria-pressed', 'true'); advance();
      if (st.status === 'ready') timer = setInterval(advance, 700); else stop();
    }
  };
  const onChange = e => {
    const k = e.target.dataset.key;
    if (!k) return;
    opts[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    rewind();
  };
  root.addEventListener('click', onClick); root.addEventListener('change', onChange);
  render();
  return { destroy() { stop(); root.removeEventListener('click', onClick); root.removeEventListener('change', onChange); } };
}
