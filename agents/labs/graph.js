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

/* Octicons 19 (MIT), 16px path data copied from @primer/octicons/build/svg. */
const PATH = {
  ok: 'M8 16A8 8 0 1 1 8 0a8 8 0 0 1 0 16Zm3.78-9.72a.751.751 0 0 0-.018-1.042.751.751 0 0 0-1.042-.018L6.75 9.19 5.28 7.72a.751.751 0 0 0-1.042.018.751.751 0 0 0-.018 1.042l2 2a.75.75 0 0 0 1.06 0Z',
  fail: 'M2.343 13.657A8 8 0 1 1 13.658 2.343 8 8 0 0 1 2.343 13.657ZM6.03 4.97a.751.751 0 0 0-1.042.018.751.751 0 0 0-.018 1.042L6.94 8 4.97 9.97a.749.749 0 0 0 .326 1.275.749.749 0 0 0 .734-.215L8 9.06l1.97 1.97a.749.749 0 0 0 1.275-.326.749.749 0 0 0-.215-.734L9.06 8l1.97-1.97a.749.749 0 0 0-.326-1.275.749.749 0 0 0-.734.215L8 6.94Z',
  dot: 'M8 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z',
  idle: 'M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Z',
  sync: 'M1.705 8.005a.75.75 0 0 1 .834.656 5.5 5.5 0 0 0 9.592 2.97l-1.204-1.204a.25.25 0 0 1 .177-.427h3.646a.25.25 0 0 1 .25.25v3.646a.25.25 0 0 1-.427.177l-1.38-1.38A7.002 7.002 0 0 1 1.05 8.84a.75.75 0 0 1 .656-.834ZM8 2.5a5.487 5.487 0 0 0-4.131 1.869l1.204 1.204A.25.25 0 0 1 4.896 6H1.25A.25.25 0 0 1 1 5.75V2.104a.25.25 0 0 1 .427-.177l1.38 1.38A7.002 7.002 0 0 1 14.95 7.16a.75.75 0 0 1-1.49.178A5.5 5.5 0 0 0 8 2.5Z',
  play: 'M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Zm4.879-2.773 4.264 2.559a.25.25 0 0 1 0 .428l-4.264 2.559A.25.25 0 0 1 6 10.559V5.442a.25.25 0 0 1 .379-.215Z',
  pause: 'M5 2h1a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Zm5 0h1a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Z',
  stop: 'M4.47.22A.749.749 0 0 1 5 0h6c.199 0 .389.079.53.22l4.25 4.25c.141.14.22.331.22.53v6a.749.749 0 0 1-.22.53l-4.25 4.25A.749.749 0 0 1 11 16H5a.749.749 0 0 1-.53-.22L.22 11.53A.749.749 0 0 1 0 11V5c0-.199.079-.389.22-.53Zm.84 1.28L1.5 5.31v5.38l3.81 3.81h5.38l3.81-3.81V5.31L10.69 1.5ZM8 4a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 4Zm0 8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z',
  info: 'M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z',
};
const oct = (n, cls = '') => `<svg class="octicon${cls ? ' ' + cls : ''}" viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="${PATH[n]}"/></svg>`;
const STATUS = { ok: ['ok', 'fgColor-success'], fail: ['fail', 'fgColor-danger'], active: ['dot', 'fgColor-accent'], idle: ['idle', 'fgColor-muted'] };
const statusIcon = k => oct(...(STATUS[k] || STATUS.idle));
const SWITCH_LINE = 'M6 1a.75.75 0 0 1 .75.75v8.5a.75.75 0 0 1-1.5 0v-8.5A.75.75 0 0 1 6 1Z';
const SWITCH_CIRCLE = 'M6 2a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM.5 6a5.5 5.5 0 1 1 11 0 5.5 5.5 0 0 1-11 0Z';
/* Primer ToggleSwitch (view-components). labelId names the visible label. */
const toggleSwitch = (labelId, key, on) => `<div class="ToggleSwitch ToggleSwitch--statusAtEnd${on ? ' ToggleSwitch--checked' : ''}">
  <span class="ToggleSwitch-status" aria-hidden="true"><span class="ToggleSwitch-statusOn">On</span><span class="ToggleSwitch-statusOff">Off</span></span>
  <button class="ToggleSwitch-track" type="button" aria-pressed="${on}" aria-labelledby="${labelId}" data-toggle="${key}">
    <div class="ToggleSwitch-icons" aria-hidden="true"><div class="ToggleSwitch-lineIcon"><svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path fill-rule="evenodd" d="${SWITCH_LINE}"/></svg></div>
      <div class="ToggleSwitch-circleIcon"><svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path fill-rule="evenodd" d="${SWITCH_CIRCLE}"/></svg></div></div>
    <div class="ToggleSwitch-knob"></div></button></div>`;

export default function mount(root, props = {}, ctx = {}) {
  const uid = 'g' + Math.random().toString(36).slice(2, 8);
  const opts = { scenario: props.scenario === 'clean' ? 'clean' : 'shortlink', failFirst: props.scenario !== 'clean', fanout: !!props.fanout, crash: ['after-fix', 'during-merge'].includes(props.crash) ? props.crash : 'none' };
  let g = makeGraph(opts), st = initState(opts), timer = null;
  const tog = (key, label) => `<li class="Box-row d-flex flex-items-center flex-justify-between lab-graph-gap"><span id="${uid}-${key}">${label}</span>${toggleSwitch(`${uid}-${key}`, key, opts[key])}</li>`;
  root.classList.add('lab-graph');
  root.innerHTML = `
    <p class="color-fg-muted mb-3"><span class="text-semibold color-fg-default">Task:</span> take shortlink issue #3 (expired link returns 200, contract says 410) from triage to merge. <span class="text-semibold color-fg-default">Our model:</span> every node is scripted; tokens and seconds are fixed illustrative numbers.</p>
    <div class="lab-graph-grid">
      <div class="Box lab-graph-all">
        <div class="Box-header d-flex flex-items-center flex-justify-between flex-wrap lab-graph-gap"><h3 class="Box-title">Scenario</h3><span class="f6 color-fg-muted">changing a setting rewinds the run</span></div>
        <div class="Box-body d-flex flex-items-center flex-wrap lab-graph-gap"><span class="text-semibold" id="${uid}-c">Crash</span>
          <ul class="SegmentedControl" role="list" aria-labelledby="${uid}-c">${[['none', 'None'], ['after-fix', 'After fix'], ['during-merge', 'During merge']].map(([v, t]) =>
            `<li class="SegmentedControl-item" role="listitem"><button class="Button Button--invisible Button--medium" type="button" aria-current="false" data-crash="${v}"><span class="Button-content"><span class="Button-label">${t}</span></span></button></li>`).join('')}</ul></div>
        <ul class="lab-graph-list">${tog('failFirst', 'First review fails')}${tog('fanout', 'Fan out review to three reviewers')}</ul>
      </div>
      <div class="Box">
        <div class="Box-header d-flex flex-items-center flex-justify-between flex-wrap lab-graph-gap"><h3 class="Box-title">Graph</h3><span class="f6 color-fg-muted">a checkpoint is written after each node</span></div>
        <div data-el="flow"></div><div data-el="fan"></div>
      </div>
      <div class="lab-graph-col">
        <div class="Box"><div class="Box-header"><h3 class="Box-title" data-el="stateTitle">State</h3></div><div class="lk-scroll lab-graph-table" tabindex="0" role="region" aria-label="Typed state" data-el="state"></div><div class="Box-footer f6 color-fg-muted lab-graph-wrap" data-el="pos"></div></div>
        <div class="Box"><div class="Box-header d-flex flex-items-center flex-justify-between flex-wrap lab-graph-gap"><h3 class="Box-title">Side effects log</h3><span class="f6 color-fg-muted">a crash does not undo the world outside</span></div><div data-el="effects"></div></div>
      </div>
      <div class="Box Box--condensed lab-graph-all" data-el="readouts"></div>
      <div class="Box lab-graph-all" data-el="recovery" hidden></div>
      <div class="Box lab-graph-all"><div class="Box-body f6 lab-graph-wrap" data-el="formula"></div></div>
    </div>
    <div class="lk-controls lk-controls--sticky">
      <p class="lk-status" role="status" aria-live="polite" data-el="status"></p>
      <button class="btn btn-primary" type="button" data-act="step">Step</button>
      <button class="btn" type="button" data-act="run" aria-pressed="false">${oct('play')}<span>Run</span></button>
      <button class="btn btn-invisible" type="button" data-act="rewind">Rewind</button>
    </div>`;
  const el = Object.fromEntries([...root.querySelectorAll('[data-el]')].map(n => [n.dataset.el, n]));
  const btn = a => root.querySelector(`[data-act="${a}"]`);
  const stop = () => { clearInterval(timer); timer = null; const b = btn('run'); b.setAttribute('aria-pressed', 'false'); b.innerHTML = oct('play') + '<span>Run</span>'; };

  const render = () => {
    const last = st.visits[st.visits.length - 1], active = st.status === 'ready' ? st.next : null;
    const lastOf = id => [...st.visits].reverse().find(v => v.node === id && v.run === st.run) || (st.recovered !== 'restart' ? [...st.visits].reverse().find(v => v.node === id) : null);
    root.querySelectorAll('[data-crash]').forEach(b => { const on = b.dataset.crash === opts.crash; b.setAttribute('aria-current', String(on)); b.parentElement.classList.toggle('SegmentedControl-item--selected', on); });
    root.querySelectorAll('[data-toggle]').forEach(b => { const on = !!opts[b.dataset.toggle]; b.setAttribute('aria-pressed', String(on)); b.closest('.ToggleSwitch').classList.toggle('ToggleSwitch--checked', on); });
    const looping = last && last.node === 'review' && st.next === 'fix' && st.status === 'ready';
    const stopped = st.status === 'done' && !st.merged;
    el.flow.innerHTML = `<ol class="lab-graph-list" aria-label="Issue flow: triage, fix, review, human approval, merge. A failed review returns to fix.">
      ${g.order.map((id, i) => { const n = g.nodes[id], v = lastOf(id), crashed = st.status === 'crashed' && st.crashedAt === id;
        const failed = crashed || (v && id === 'review' && st.review === 'fail' && id !== active), on = id === active;
        const kind = on ? 'active' : failed ? 'fail' : v ? 'ok' : 'idle';
        const text = crashed ? (id === 'fix' ? `${v.note}. Crash after checkpoint` : v.note) : v ? v.note : n.kind === 'model' ? `model call, ${int(n.tokens)} tokens` : n.kind === 'human' ? 'waits for a person' : 'side effect on main';
        return `<li class="Box-row d-flex lab-graph-row${on ? ' Box-row--blue' : ''}"${on ? ' aria-current="step"' : ''}><span class="lab-graph-ic">${statusIcon(kind)}</span><div class="flex-auto min-width-0"><div class="d-flex flex-items-center flex-wrap lab-graph-gap"><span class="text-semibold">${i + 1}. ${n.name}</span><span class="Label">${n.kind}</span>${crashed ? '<span class="Label Label--danger">crashed</span>' : ''}</div><div class="text-mono f6 ${failed ? 'fgColor-danger' : 'color-fg-muted'} lab-graph-wrap">${text}</div></div></li>`; }).join('')}
      <li class="Box-row d-flex lab-graph-row"><span class="lab-graph-ic">${statusIcon(st.status === 'done' ? (stopped ? 'fail' : 'ok') : 'idle')}</span><span class="text-semibold">${stopped ? 'Stopped: attempt cap' : 'Done: merged'}</span></li></ol>
      <div class="Box-footer d-flex flex-items-center f6 lab-graph-gap ${looping ? 'fgColor-accent text-semibold' : 'color-fg-muted'}">${oct('sync')}<span>Conditional edge: a failed review returns to fix.</span></div>`;
    const lat = g.reviewers.map(r => r.latency), J = joinTime(lat);
    el.fan.innerHTML = g.fanout ? `<div class="Box-body"><p class="text-semibold mb-2">Review fans out, then joins</p>
      <div class="lk-lanes" style="--cols:${J}" role="img" aria-label="Three reviewers in parallel take ${lat.join(', ')} seconds. The join waits ${J} seconds.">
      ${g.reviewers.map(r => `<div class="lk-lane"><span class="lk-lane-name">${r.name}</span><div class="lk-lane-track"><i class="lk-span${r.latency === J ? '' : ' lk-sw--c'}" style="--from:0;--to:${r.latency}">${r.latency} s</i><span class="lk-cursor" style="--at:${J}"></span></div></div>`).join('')}
      <div class="lk-lane-axis" aria-hidden="true"><span></span><span><span>0</span><span>join at ${J} s</span></span></div></div>
      <p class="f6 color-fg-muted mt-2 mb-0">join time = max(${lat.join(', ')}) = ${J} s. One after another: ${lat.join(' + ')} = ${lat.reduce((a, b) => a + b, 0)} s. Verdict: fail if any reviewer fails. Tokens: 3 x 3,200.</p></div>` : '';
    const node = g.nodes[active || last?.node], who = active ? 'next' : 'last';
    el.stateTitle.textContent = `State${node ? `, ${who} node: ${node.name.toLowerCase()}` : ''}`;
    el.state.innerHTML = `<table class="lk-table"><thead><tr><th scope="col">Field</th><th scope="col">Type</th><th scope="col">Value</th><th scope="col">${active ? 'Node will' : 'Node did'}</th></tr></thead><tbody>
      ${FIELDS.map(([f, type]) => { const w = node?.writes.includes(f), r = node?.reads.includes(f);
        return `<tr${w ? ' class="lab-graph-write"' : ''}><th scope="row"><code>${f}</code></th><td><code>${type}</code></td><td class="wrap"><code>${f === 'effects' ? `[${st.effects.length} item${st.effects.length === 1 ? '' : 's'}]` : show(st[f])}</code></td><td>${w && r ? '<span class="Label Label--accent">read, write</span>' : w ? '<span class="Label Label--accent">write</span>' : r ? '<span class="Label">read</span>' : ''}</td></tr>`; }).join('')}</tbody></table>`;
    el.pos.innerHTML = `Position: <code>next = "${st.next}"</code>, run ${st.run}. Checkpoint: ${st.checkpoint ? `after ${[...st.visits].reverse().find(v => !v.crashed)?.node}, next = "${st.checkpoint.next}", merged = ${st.checkpoint.merged}` : 'none yet'}.`;
    el.effects.innerHTML = st.effects.length ? `<ol class="lab-graph-list" aria-label="Side effects">${st.effects.map((e, i) => `<li class="Box-row d-flex lab-graph-gap lab-graph-row">${statusIcon(i ? 'fail' : 'ok')}<span class="text-mono f6 color-fg-muted">${i + 1}</span><span class="flex-auto min-width-0 lab-graph-wrap">${e}${i ? (st.effects[0].split(' ')[1] === e.split(' ')[1] ? ', duplicate' : ', a second, different patch') : ''}</span></li>`).join('')}</ol>`
      : '<p class="Box-body color-fg-muted mb-0">Nothing has left the sandbox yet. Only merge writes here.</p>';
    const row = (name, value, note, extra = '') => `<li class="Box-row d-flex flex-justify-between flex-items-baseline lab-graph-gap"><span>${name} <span class="f6 color-fg-muted">${note}</span>${extra}</span><span class="text-mono text-semibold no-wrap">${value}</span></li>`;
    el.readouts.innerHTML = `<div class="Box-header"><h3 class="Box-title">Totals</h3></div><ul class="lab-graph-list">
      ${row('Model tokens', int(st.tokens), `${st.calls} model call${st.calls === 1 ? '' : 's'}`)}
      ${row('Merge effects', st.effects.length, st.effects.length > 1 ? '' : 'on main', st.effects.length > 1 ? ' <span class="Label Label--danger">happened twice</span>' : '')}
      ${row('Elapsed', int(st.clock) + ' s', 'sum of node latencies')}
      ${row('Run', st.run, st.recovered ? 'after ' + (st.recovered === 'restart' ? 'restart' : 'resume') : 'first execution')}</ul>`;
    el.recovery.hidden = !st.crashFired;
    if (st.crashFired) {
      const clean = outcome({ ...opts, crash: 'none' }), out = STRATS.map(([k, t]) => [k, t, outcome(opts, k)]);
      const why = { restart: `Restart ran every model call again: tokens grew from ${int(clean.tokens)} to ${int(out[0][2].tokens)}, and the new fix call is a new sample, so the patch id changed.${out[0][2].merges > 1 ? ' The first merge had already happened, so main received two different patches.' : ''}`, resume: out[1][2].merges > 1 ? 'The checkpoint says merged = false, so merge ran again. Without a key nothing told it the effect had already been sent.' : 'The checkpoint held the patch, so no model call was repeated. Merge had not run yet, so the key did not matter here.', 'resume-key': out[2][2].merges > 1 ? '' : (opts.crash === 'during-merge' ? 'Merge ran again, found its key in the ledger and returned the recorded result. One effect.' : 'The checkpoint held the patch, so no model call was repeated. Merge ran once.') };
      el.recovery.innerHTML = `<div class="Box-header"><h3 class="Box-title">Recovery</h3></div><div class="Box-body">
        <div class="flash flash-error">${oct('stop')}<div><strong>Crash ${st.crashedAt === 'merge' ? 'during merge' : 'after fix'}.</strong> ${st.crashedAt === 'merge' ? 'The merge reached main and the ledger recorded its key, then the process died before the checkpoint. The checkpoint still says merged = false.' : 'The fix node finished and its checkpoint was written, then the process died.'} Choose a recovery.</div></div>
        <div class="lab-graph-recover">${STRATS.map(([k, t]) => `<button class="btn" type="button" data-recover="${k}" aria-pressed="${st.recovered === k}"${st.status === 'crashed' ? '' : ' disabled'}>${t}</button>`).join('')}</div>
        ${st.recovered ? `<div class="lk-scroll" tabindex="0" role="region" aria-label="Each recovery run to the end"><table class="lk-table"><caption>Each recovery, run to the end (no crash: ${int(clean.tokens)} tokens, 1 merge)</caption><thead><tr><th scope="col">Recovery</th><th scope="col" class="r">Tokens</th><th scope="col" class="r">Merges</th><th scope="col">Patch on main</th></tr></thead><tbody>
        ${out.map(([k, t, o]) => `<tr${k === st.recovered ? ' class="lab-graph-write"' : ''}><th scope="row" class="wrap">${t}</th><td class="r">${int(o.tokens)}</td><td class="r"><span class="Label Label--${o.merges > 1 ? 'danger' : 'success'}">${o.merges}</span></td><td class="wrap"><code>${[...new Set(o.effects.map(e => e.split(' ')[1]))].join(', ')}</code></td></tr>`).join('')}</tbody></table></div>
        <div class="flash mt-3">${oct('info')}<div><strong>${STRATS.find(x => x[0] === st.recovered)[1]}.</strong> ${why[st.recovered]}</div></div>` : '<p class="f6 color-fg-muted mb-0">Predict tokens and merge count for each button before you press one. The table appears after your choice.</p>'}</div>`;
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
    const focus = st.status === 'crashed' ? el.recovery : root.querySelector('.Box-row--blue');
    focus?.scrollIntoView({ block: 'nearest', behavior: ctx.reducedMotion ? 'auto' : 'smooth' });
  };
  const rewind = () => { stop(); g = makeGraph(opts); st = initState(opts); render(); };
  const onClick = e => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.recover) { st = recover(st, b.dataset.recover); render(); }
    else if (b.dataset.crash) { opts.crash = b.dataset.crash; rewind(); }
    else if (b.dataset.toggle) { opts[b.dataset.toggle] = !opts[b.dataset.toggle]; rewind(); }
    else if (b.dataset.act === 'step') { stop(); advance(); }
    else if (b.dataset.act === 'rewind') rewind();
    else if (b.dataset.act === 'run') {
      if (timer) return stop();
      if (ctx.reducedMotion) { while (st.status === 'ready') advance(); return; }
      b.setAttribute('aria-pressed', 'true'); b.innerHTML = oct('pause') + '<span>Pause</span>'; advance();
      if (st.status === 'ready') timer = setInterval(advance, 700); else stop();
    }
  };
  root.addEventListener('click', onClick);
  render();
  return { destroy() { stop(); root.removeEventListener('click', onClick); root.classList.remove('lab-graph'); } };
}
