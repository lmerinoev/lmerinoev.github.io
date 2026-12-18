// Lab: team. A seeded, deterministic simulator of a team working shortlink issue #7.
// It is our model, not a measurement. Every rule and constant below is listed inside the lab
// under "How this model works", generated from K and UNITS.
export const title = 'Team simulator';

/* ---------- the model (pure; tested in _build/test-lab-team.mjs) ---------- */

/** Constants. Tokens are whole tokens, time is model minutes. */
export const K = {
  CTX_TOK: 6000,        // each agent loads the repository context once
  BRIEF_TOK: 1500,      // the lead writes one brief per other agent
  BRIEF_MIN: 0.5,       // and spends this long on each
  REREAD_TOK: 1000,     // per earlier block already in the same context, paid by every new block
  MSG_TOK: 400,         // one status message per channel after every block
  K_TIME: 0.02,         // each channel stretches every block by this fraction
  P_CONFLICT: { shared: 0.35, brief: 0.04 }, // per pair (design, dependent unit) held by different agents
  P_STRAY: { shared: 0.6, brief: 0.2 },      // a unit also edits its neighbouring file (ownership off)
  P_RACE: 0.25,         // an idle agent misses a start made within RACE_WINDOW (claims off)
  RACE_WINDOW: 0.5,
  P_SELF: 0.04,         // any build unit is wrong on its own
  P_VISIBLE: 0.7,       // a defect in code fails the integration check; a defect in docs never does
  MERGE_FRAC: 0.35,     // a merge conflict costs this share of the unit
  P_DIRTY: 0.3,         // a test run in a shared tree fails falsely while another agent is writing
  RETRY_FRAC: 0.4,      // and the re-run costs this share of the unit
  VERIFY_TOK: 8000, VERIFY_MIN: 4, Q_VERIFY: 0.8,
};

/** Issue #7 as work units. dur in minutes, tok in tokens. stray: the file it also edits when nothing forbids it. */
export const UNITS = [
  { id: 'design', tag: 'design', name: 'Decide the limiter interface', dur: 3, tok: 5000, files: [], stray: [], deps: [] },
  { id: 'bucket', tag: 'store', name: 'Token bucket', dur: 8, tok: 12000, files: ['store.py'], stray: ['api.py'], deps: ['design'], code: true },
  { id: 'wire', tag: 'api', name: '429 middleware', dur: 6, tok: 9000, files: ['api.py'], stray: ['config.py'], deps: ['design'], code: true },
  { id: 'config', tag: 'config', name: 'rate_limit, rate_burst', dur: 3, tok: 4000, files: ['config.py'], stray: [], deps: ['design'], code: true },
  { id: 'tests', tag: 'tests', name: 'Tests that expect 429', dur: 9, tok: 10000, files: ['tests/test_ratelimit.py'], stray: ['api.py'], deps: ['design'], code: true, runsTests: true },
  { id: 'docs', tag: 'docs', name: 'Document 429 and the limits', dur: 5, tok: 6000, files: ['docs/api.md'], stray: [], deps: ['design'] },
  { id: 'integrate', tag: 'check', name: 'Integration check (merge queue)', dur: 5, tok: 5000, files: [], stray: [], deps: ['bucket', 'wire', 'config', 'tests', 'docs'], runsTests: true },
];
const BY = Object.fromEntries(UNITS.map(u => [u.id, u]));
const BUILD = UNITS.filter(u => u.files.length);

export const PRESETS = {
  'single-vs-chaos': { n: 5, brief: 'shared', ownership: false, isolation: false, claims: 'none', verifier: false, budget: 'unlimited' },
  structured: { n: 3, brief: 'brief', ownership: true, isolation: true, claims: 'atomic', verifier: true, budget: 'unlimited' },
};
export const BASELINE = { n: 1, brief: 'shared', ownership: false, isolation: false, claims: 'none', verifier: false, budget: 'unlimited' };

export function normalize(s = {}) {
  const d = PRESETS['single-vs-chaos'], n = Math.round(Number(s.n));
  return {
    n: Number.isFinite(n) ? Math.min(8, Math.max(1, n)) : d.n,
    brief: s.brief === 'brief' ? 'brief' : 'shared',
    ownership: !!s.ownership, isolation: !!s.isolation,
    claims: s.claims === 'atomic' ? 'atomic' : 'none',
    verifier: !!s.verifier, budget: s.budget === 'matched' ? 'matched' : 'unlimited',
  };
}

/** Channels: N - 1 through a lead (per-agent briefs), N(N - 1)/2 when every agent reads every other. */
export function channels(n, brief) { return n < 2 ? 0 : brief === 'brief' ? n - 1 : n * (n - 1) / 2; }

/** A uniform number in [0, 1) that depends only on the seed and the keys, so one draw never shifts another. */
export function rnd(seed, ...keys) {
  const s = seed + '|' + keys.join('|');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Who gets which unit: design and the integration check go to agent 0, build units to the least loaded agent, longest first. */
export function partition(n) {
  const load = Array(n).fill(0), map = { design: 0, integrate: 0 };
  [...BUILD].sort((a, b) => b.dur - a.dur).forEach(u => {
    let best = 0;
    for (let a = 1; a < n; a++) if (load[a] < load[best]) best = a;
    map[u.id] = best; load[best] += u.dur;
  });
  return map;
}

function runOnce(s, seed) {
  const N = s.n, lead = s.brief === 'brief', C = channels(N, s.brief);
  const stretch = 1 + K.K_TIME * C, msg = K.MSG_TOK * C;
  const part = partition(N);
  const U = Object.fromEntries(UNITS.map(u => [u.id, { u, st: 'todo', by: null, first: null, defect: null, redo: false, tries: 0 }]));
  const events = [], incidents = [], running = [], busy = Array(N).fill(false), blocks = Array(N).fill(0), seen = new Set();
  let t = 0;
  const note = (kind, text, file = null) => incidents.push({ t, kind, text, file });
  const name = a => 'Agent ' + String.fromCharCode(65 + a);
  const begin = (a, id, kind, frac = 1, parent = null) => {
    const X = U[id], u = X.u, work = Math.round(u.tok * frac), reread = a < N ? K.REREAD_TOK * blocks[a] : 0;
    const ev = { agent: a, unit: id, kind, t0: t, t1: t + u.dur * frac * stretch, work, reread, coord: msg, tokens: work + reread + msg, files: [], defect: null, clobbers: [], merge: null, wasted: false, first: kind === 'work' || kind === 'dup' };
    if (parent) { ev.files = parent.files; ev.defect = parent.defect; ev.first = parent.first; ev.follow = true; }
    else if (ev.first) {
      const k = X.tries++;
      ev.files = [...u.files];
      if (!s.ownership) u.stray.forEach(f => { if (rnd(seed, 'stray', id, k) < K.P_STRAY[s.brief]) ev.files.push(f); });
      if (u.files.length) {
        const mismatch = U.design.first !== a && rnd(seed, 'conf', id, k) < K.P_CONFLICT[s.brief];
        const self = rnd(seed, 'self', id, k) < K.P_SELF;
        if (mismatch || self) ev.defect = { type: mismatch ? 'mismatch' : 'self', visible: !!u.code && rnd(seed, 'vis', id, k) < K.P_VISIBLE };
      }
    } else ev.files = [...u.files];
    events.push(ev); blocks[a]++; busy[a] = true; running.push(ev);
    if (X.first == null) X.first = a;
    X.st = 'running';
    return ev;
  };
  const ready = id => id === 'integrate' ? BY.integrate.deps.every(d => U[d].st === 'done') : !lead || id === 'design' || U.design.st === 'done';
  const allowed = (a, id) => !(s.ownership && BY[id].files.length) || part[id] === a;
  const pick = a => {
    const order = UNITS.map(u => u.id);
    if (lead) order.sort((x, y) => (part[x] === a ? 0 : 1) - (part[y] === a ? 0 : 1));
    for (const id of order) {
      const X = U[id];
      if (X.st === 'done' || !ready(id) || !allowed(a, id)) continue;
      if (X.st === 'todo') { begin(a, id, X.redo ? 'rework' : 'work'); return; }
      if (s.claims === 'atomic') continue;
      const cur = running.find(r => r.unit === id && !r.wasted && !r.follow);
      if (!cur || t - cur.t0 > K.RACE_WINDOW || seen.has(a + id + cur.t0)) continue;
      seen.add(a + id + cur.t0);
      if (rnd(seed, 'race', a, id, cur.t0.toFixed(3)) < K.P_RACE) {
        note('dup', `${name(a)} also starts ${BY[id].tag}: no claim told it ${name(cur.agent)} already had it.`, BY[id].files[0]);
        begin(a, id, 'dup'); return;
      }
    }
  };
  const redo = (id, keepDefect) => {
    const X = U[id];
    if (!keepDefect) X.defect = null;
    if (X.st !== 'done') return;
    X.st = 'todo'; X.redo = true;
    if (id !== 'integrate' && U.integrate.st === 'done') { U.integrate.st = 'todo'; U.integrate.redo = true; }
  };
  const finish = e => {
    const X = U[e.unit];
    X.st = 'done'; X.by = e.agent;
    if (e.first) X.defect = e.defect;
    running.forEach(r => { if (r.unit === e.unit && !r.follow) r.wasted = true; });
    if (e.unit !== 'integrate') return;
    if (BY.integrate.deps.some(d => U[d].st !== 'done')) { X.st = 'todo'; X.redo = true; return; }
    const bad = BUILD.filter(u => U[u.id].defect?.visible);
    if (!bad.length) return;
    note('check', `Integration check fails on ${bad.map(u => u.tag).join(', ')}: ${bad.map(u => U[u.id].defect.type === 'mismatch' ? 'built against a different interface' : 'own bug').join('; ')}. Redo, then check again.`);
    bad.forEach(u => redo(u.id, false));
    X.st = 'todo'; X.redo = true;
  };
  const complete = e => {
    const X = U[e.unit], u = X.u;
    if (e.follow) { finish(e); return; }
    if (!s.ownership) running.forEach(f => {
      if (f.agent === e.agent || f.unit === e.unit || f.follow) return;
      const file = f.files.find(x => e.files.includes(x));
      if (!file) return;
      if (s.isolation) f.merge = f.merge || { file, other: e }; else f.clobbers.push({ file, ev: e });
    });
    e.clobbers.forEach(({ file, ev }) => {
      ev.fail = true;
      note('collision', `Collision on ${file}: ${name(e.agent)} (${u.tag}) saves over what ${name(ev.agent)} (${BY[ev.unit].tag}) wrote. ${BY[ev.unit].tag} is redone.`, file);
      redo(ev.unit, true);
    });
    if (e.wasted) { e.fail = true; return; }
    if (e.merge) {
      note('collision', `Merge conflict on ${e.merge.file}: ${name(e.agent)} (${u.tag}) and ${name(e.merge.other.agent)} (${BY[e.merge.other.unit].tag}) both changed it in their own workspace.`, e.merge.file);
      begin(e.agent, e.unit, 'merge', K.MERGE_FRAC, e); return;
    }
    if (!s.isolation && u.runsTests && e.kind !== 'rework' && events.some(f => f.agent !== e.agent && f.agent < N && f.files.length && f.t0 < e.t1 && f.t1 > e.t0) && rnd(seed, 'dirty', e.unit, X.tries) < K.P_DIRTY) {
      note('dirty', `${name(e.agent)} ran ${u.tag} in the shared tree while another agent was mid-write. False failure, run again.`);
      begin(e.agent, e.unit, 'retry', K.RETRY_FRAC, e); return;
    }
    finish(e);
  };
  const drain = () => {
    for (let guard = 0; guard < 400; guard++) {
      for (let a = 0; a < N; a++) if (!busy[a]) pick(a);
      if (!running.length) break;
      running.sort((x, y) => x.t1 - y.t1 || x.agent - y.agent);
      const e = running.shift();
      t = e.t1; busy[e.agent] = false; complete(e);
    }
  };

  const fixed = (agent, kind, t0, t1, tok) => events.push({ agent, unit: null, kind, t0, t1, work: tok, reread: 0, coord: 0, tokens: tok, files: [] });
  for (let a = 0; a < N; a++) fixed(a, 'context', 0, 0, K.CTX_TOK);
  if (lead && N > 1) { fixed(0, 'brief', 0, K.BRIEF_MIN * (N - 1), K.BRIEF_TOK * (N - 1)); t = K.BRIEF_MIN * (N - 1); }
  drain();
  const latent = () => BUILD.filter(u => U[u.id].defect).map(u => u.id);
  if (s.verifier) {
    fixed(N, 'verify', t, t + K.VERIFY_MIN, K.VERIFY_TOK); t += K.VERIFY_MIN;
    const bad = latent();
    if (bad.length && rnd(seed, 'verify') < K.Q_VERIFY) {
      note('verify', `Fresh verifier rejects ${bad.map(id => BY[id].tag).join(', ')}. Redo, then check again.`);
      bad.forEach(id => redo(id, false)); redo('integrate', true); drain();
    } else if (bad.length) note('miss', `Fresh verifier accepts. It missed the defect in ${bad.map(id => BY[id].tag).join(', ')}.`);
  }
  const defects = latent();
  defects.forEach(id => note('ship', id === 'docs' ? 'Shipped: docs/api.md describes an interface the code does not have.' : `Shipped: ${BY[id].files[0]} carries a defect the checks did not see.`));
  events.forEach(e => { if (e.kind === 'dup' || e.wasted) e.fail = true; });
  return { settings: s, seed, events, incidents, wall: t, defects, docsDrift: defects.includes('docs') && U.docs.defect.type === 'mismatch' };
}

/** Tokens accrue evenly over a block. Cut the run at the moment the running total reaches cap. */
export function truncate(run, cap) {
  const spent = T => run.events.reduce((x, e) => x + (e.t1 <= T ? e.tokens : e.t0 >= T ? 0 : e.tokens * (T - e.t0) / (e.t1 - e.t0)), 0);
  if (cap == null || spent(Infinity) <= cap) return run;
  let lo = 0, hi = run.wall;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (spent(mid) < cap) lo = mid; else hi = mid; }
  const T = hi, events = run.events.filter(e => e.t0 < T || e.t1 === 0).map(e => e.t1 <= T ? e : { ...e, full: e.t1, t1: T, cut: true, tokens: Math.floor(e.tokens * (T - e.t0) / (e.t1 - e.t0)) });
  const cut = events.find(e => e.cut);
  if (cut) cut.tokens += cap - events.reduce((x, e) => x + e.tokens, 0);
  events.forEach(e => { if (e.cut) { const k = e.tokens / (e.work + e.reread + e.coord); e.work = Math.round(e.work * k); e.reread = Math.round(e.reread * k); e.coord = e.tokens - e.work - e.reread; } });
  return { ...run, events, wall: T, stopped: true, defects: [], docsDrift: false, incidents: [...run.incidents.filter(i => i.t <= T), { t: T, kind: 'stop', text: 'Token budget reached. The run stops with the issue open.', file: null }] };
}

function measure(run, cap) {
  const { events, incidents, settings: s } = run;
  const sum = f => events.reduce((x, e) => x + f(e), 0), tokens = sum(e => e.tokens);
  const wasted = e => e.kind === 'rework' || e.kind === 'merge' || e.kind === 'retry' || e.kind === 'dup' || e.wasted;
  const reworkTokens = sum(e => wasted(e) ? e.tokens : 0), hits = incidents.filter(i => i.kind === 'collision'), dups = incidents.filter(i => i.kind === 'dup');
  const api = events.filter(e => e.files.includes('api.py') && !e.follow);
  const apiWriters = api.reduce((m, e) => Math.max(m, new Set(api.filter(f => f.t0 <= e.t0 && (f.full ?? f.t1) > e.t0).map(f => f.agent)).size), 0);
  run.lanes = s.n + (s.verifier ? 1 : 0);
  run.metrics = {
    wall: run.wall, tokens, cap, channels: channels(s.n, s.brief), collisions: hits.length, duplicates: dups.length,
    firstCollision: hits[0]?.file ?? null, defects: run.defects, reworkTokens, reworkShare: tokens ? reworkTokens / tokens : 0,
    blocks: events.filter(e => e.unit).length,
    parts: { context: sum(e => e.kind === 'context' ? e.tokens : 0), brief: sum(e => e.kind === 'brief' ? e.tokens : 0), verify: sum(e => e.kind === 'verify' ? e.tokens : 0), work: sum(e => e.unit ? e.work : 0), reread: sum(e => e.reread), coord: sum(e => e.coord) },
    result: run.stopped ? 'exhausted' : run.defects.length ? 'defect' : 'correct',
    patterns: { apiWriters, configTwo: [...hits, ...dups].some(i => i.file === 'config.py'), docsDrift: run.docsDrift },
  };
  return run;
}

/** One run. Returns { settings, seed, events, incidents, metrics }. With budget "matched" the run stops at the single agent's total for the same seed. */
export function simulate(settings, seed = 1) {
  const s = normalize(settings);
  const cap = s.budget === 'matched' ? baseline(seed).metrics.tokens : null;
  return measure(truncate(runOnce(s, seed), cap), cap);
}
export function baseline(seed = 1) { return measure(runOnce(BASELINE, seed), null); }

export function median(xs) {
  if (!xs.length) return NaN;
  const a = [...xs].sort((x, y) => x - y), m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/** Many runs. seeds is a count (seeds 1..count) or a list. */
export function batch(settings, seeds = 200) {
  const list = Array.isArray(seeds) ? seeds : Array.from({ length: seeds }, (_, i) => i + 1);
  const runs = list.map(seed => simulate(settings, seed).metrics), n = runs.length || 1;
  const share = f => runs.filter(f).length / n, mean = f => runs.reduce((x, m) => x + f(m), 0) / n;
  return {
    n: runs.length,
    correct: share(m => m.result === 'correct'), defect: share(m => m.result === 'defect'), exhausted: share(m => m.result === 'exhausted'),
    medWall: median(runs.map(m => m.wall)), medTokens: median(runs.map(m => m.tokens)),
    meanCollisions: mean(m => m.collisions), meanDuplicates: mean(m => m.duplicates), meanRework: mean(m => m.reworkShare),
    apiCrowd: share(m => m.patterns.apiWriters >= 3), configTwo: share(m => m.patterns.configTwo), docsDrift: share(m => m.patterns.docsDrift),
  };
}

/* ---------- view ---------- */

const int = n => Math.round(n).toLocaleString('en-US');
const min = n => n.toFixed(1);
const pct = x => (x * 100).toFixed(1) + '%';
const RESULT = { correct: ['Correct', 'shipped, code, tests and docs agree', 'is-pass', 'shipped correct'], defect: ['Defect', 'shipped with a defect', 'is-fail', 'shipped with defect'], exhausted: ['Stopped', 'budget exhausted, issue open', 'is-fail', 'budget exhausted'] };
const LETTER = a => String.fromCharCode(65 + a);

function lanesHTML(run, cols, solo) {
  const n = run.settings.n, rows = [];
  for (let a = 0; a < run.lanes; a++) {
    const spans = run.events.filter(e => e.agent === a && e.t1 > e.t0).map(e => {
      const tag = e.unit ? BY[e.unit].tag : e.kind, redo = e.kind === 'rework' || e.kind === 'merge' || e.kind === 'retry';
      const cls = redo ? ' lk-sw--fail' : e.kind === 'dup' || e.wasted ? ' lk-sw--b' : e.fail ? ' lk-sw--d' : e.unit ? '' : ' lk-sw--c';
      const label = e.kind === 'rework' ? 'redo ' + tag : e.kind === 'merge' ? 'merge' : e.kind === 'retry' ? 'rerun' : e.kind === 'dup' || e.wasted ? 'dup ' + tag : tag;
      return `<i class="lk-span${cls}" style="--from:${e.t0.toFixed(2)};--to:${e.t1.toFixed(2)}">${label}</i>`;
    }).join('');
    // presentation: the block labels are listed under the track, so no label is cut by a short bar
    const tags = run.events.filter(e => e.agent === a && e.t1 > e.t0).map(e => { const tag = e.unit ? BY[e.unit].tag : e.kind; return e.kind === 'rework' ? 'redo ' + tag : e.kind === 'merge' ? 'merge' : e.kind === 'retry' ? 'rerun' : e.kind === 'dup' || e.wasted ? 'dup ' + tag : tag; });
    rows.push(`<div class="lk-lane"><span class="lk-lane-name">${solo ? 'Solo' : a >= n ? 'Verifier' : 'Agent ' + LETTER(a)}</span><div class="lk-lane-track" aria-hidden="true">${spans}</div><span class="lk-lane-tasks">${tags.join(', ') || 'idle'}</span></div>`);
  }
  return rows.join('');
}

function rulesHTML() {
  const c = K, p = x => Math.round(x * 100) + '%';
  const rules = [
    `Every agent loads the repository once: ${int(c.CTX_TOK)} tokens. Each new block re-reads what is already in that agent's context: ${int(c.REREAD_TOK)} tokens per earlier block. One long context pays this more than several short ones.`,
    `Channels C: N - 1 with per-agent briefs (everyone reports to agent A), N(N - 1)/2 with one shared prompt (everyone reads everyone). After each block one message crosses every channel, ${int(c.MSG_TOK)} tokens each, and the block lasts base time x (1 + ${c.K_TIME} x C).`,
    `One shared prompt: an idle agent takes the first unit in the list that it does not see started. It does not wait for the design decision. Per-agent briefs: agent A spends ${c.BRIEF_MIN} min and ${int(c.BRIEF_TOK)} tokens per other agent, units are assigned (longest first to the least loaded agent), and build units wait for the design.`,
    `Conflicting interface: for each pair (design, build unit) held by different agents, the build unit is made against a different interface with probability ${p(c.P_CONFLICT.shared)} under a shared prompt and ${p(c.P_CONFLICT.brief)} with briefs. Any build unit is also wrong on its own with probability ${p(c.P_SELF)}.`,
    `Claims off: an idle agent fails to see a start made in the last ${c.RACE_WINDOW} min with probability ${p(c.P_RACE)} and starts the same unit. The copy that finishes second is wasted. Atomic claims: never.`,
    `Ownership off: a unit also edits its neighbouring file with probability ${p(c.P_STRAY.shared)} (shared prompt) or ${p(c.P_STRAY.brief)} (briefs). Ownership on: only the owner of a file may take the unit that writes it, and nobody edits outside it.`,
    `Two agents writing the same file in overlapping time collide. In one shared tree the write that finishes first is lost and its unit is redone in full. In isolated workspaces the later one pays a merge: ${p(c.MERGE_FRAC)} of its unit.`,
    `Isolation off: a block that runs tests while another agent is writing fails falsely with probability ${p(c.P_DIRTY)} and reruns at ${p(c.RETRY_FRAC)} of its cost.`,
    `The integration check needs every build unit. It exposes a defect in code with probability ${p(c.P_VISIBLE)} and a defect in docs never. Exposed units are redone clean and the check runs again.`,
    `Fresh verifier: ${c.VERIFY_MIN} min and ${int(c.VERIFY_TOK)} tokens after the check. If a defect remains it catches it with probability ${p(c.Q_VERIFY)}; the units are redone and checked again. Otherwise the defect ships.`,
    `Matched budget: tokens accrue evenly over each block and the run stops when the total reaches the single agent's total for the same seed. The single agent is N = 1 with everything else off.`,
    `Randomness: every draw is a hash of the seed and the name of the event, so the same seed and settings always give the same run, and a switch changes only the draws it governs.`,
  ];
  const rowsU = UNITS.map(u => `<tr><th scope="row">${u.tag}</th><td class="r">${u.dur}</td><td class="r">${int(u.tok)}</td><td class="wrap">${u.files.join(', ') || 'no file'}${u.stray.length ? ` (may also edit ${u.stray.join(', ')})` : ''}</td></tr>`).join('');
  return `<ol class="lab-team-rules">${rules.map(r => `<li>${r}</li>`).join('')}</ol>
    <div class="lk-scroll" tabindex="0" role="region" aria-label="Work units of issue 7"><table class="lk-table"><caption>Issue #7 as work units</caption>
    <thead><tr><th scope="col">Unit</th><th scope="col" class="r">Min</th><th scope="col" class="r">Tokens</th><th scope="col">Writes</th></tr></thead><tbody>${rowsU}</tbody></table></div>`;
}

export default function mount(root, props = {}, ctx = {}) {
  const uid = 't' + Math.random().toString(36).slice(2, 8);
  let s = normalize({ ...(PRESETS[props.preset] || PRESETS['single-vs-chaos']), ...props });
  let seed = Number.isInteger(props.seed) && props.seed > 0 ? props.seed : 1, bat = null;
  const seg = (key, label, opts) => `<div class="lk-field"><span class="lk-label" id="${uid}-${key}">${label}</span><div class="lk-seg" role="radiogroup" aria-labelledby="${uid}-${key}">${opts.map(([v, t]) => `<label><input type="radio" name="${uid}-${key}" data-key="${key}" value="${v}"><span>${t}</span></label>`).join('')}</div></div>`;
  const tog = (key, label) => `<label class="lk-toggle"><input type="checkbox" role="switch" data-key="${key}"><span class="lk-toggle-track" aria-hidden="true"></span><span>${label} <span class="lk-toggle-state"></span></span></label>`;
  const stepper = (key, label, less, more) => `<div class="lk-field"><span class="lk-label" id="${uid}-${key}">${label}</span><div class="lk-stepper" role="group" aria-labelledby="${uid}-${key}"><button type="button" data-step="down" data-for="${key}" aria-label="${less}">-</button><output aria-live="polite" data-out="${key}"></output><button type="button" data-step="up" data-for="${key}" aria-label="${more}">+</button></div></div>`;
  root.innerHTML = `
    <p class="lk-task"><b>Task:</b> shortlink issue #7: add rate limiting to the API, update the docs, ship with tests. <b>Our model:</b> scripted agents under fixed rules, one seed per run. It is not a measurement.</p>
    <div class="lk-cols">
      <div class="lk-panel lk-span-all"><p class="lk-panel-head"><b>Team</b><span class="lk-hint">every switch reruns the same seed</span></p>
        <div class="lk-fields">
          ${seg('preset', 'Preset', [['single-vs-chaos', 'Chaos'], ['structured', 'Structured']])}
          ${stepper('n', 'Agents N', 'Fewer agents', 'More agents')}
          ${seg('brief', 'Brief', [['shared', 'One shared prompt'], ['brief', 'Per-agent brief']])}
          ${seg('claims', 'Claim policy', [['none', 'None'], ['atomic', 'Atomic claims']])}
          <div class="lk-field">${tog('ownership', 'File ownership')}${tog('isolation', 'Isolated workspaces')}${tog('verifier', 'Fresh verifier')}</div>
          ${seg('budget', 'Token budget', [['unlimited', 'Unlimited'], ['matched', 'Matched to single']])}
          ${stepper('seed', 'Seed', 'Previous seed', 'Next seed')}
        </div>
        <p class="lk-hint">A per-agent brief states objective, output, tools and boundaries.</p></div>
      <div class="lk-readouts lk-span-all" data-el="readouts"></div>
      <div class="lk-panel lk-span-all"><p class="lk-panel-head"><b>Who did what, when</b><span class="lk-hint">model minutes, empty track is idle time</span></p><div data-el="lanes"></div>
        <ul class="lk-key" aria-hidden="true"><li><i class="lk-sw--a"></i>work</li><li><i class="lk-sw--d"></i>overwritten</li><li><i class="lk-sw--b"></i>duplicate</li><li><i class="lk-sw--fail"></i>redo, merge, rerun</li><li><i class="lk-sw--c"></i>brief, verifier</li></ul></div>
      <div class="lk-panel"><p class="lk-panel-head"><b>Incidents</b><span class="lk-hint">minute, what happened</span></p><div data-el="incidents"></div></div>
      <div class="lk-panel"><div class="lk-scroll" tabindex="0" role="region" aria-label="This team against the single agent on the same seed" data-el="compare"></div><p class="lk-note lab-team-formula" data-el="formula"></p></div>
      <div class="lk-panel lk-span-all"><p class="lk-panel-head"><b>200 seeds</b><span class="lk-hint">a rate, not one anecdote</span></p><div data-el="batch"></div></div>
      <details class="lk-panel lk-span-all lab-team-how"><summary>How this model works</summary>${rulesHTML()}</details>
      <details class="lk-panel lk-span-all lab-team-how"><summary>Every block of this run</summary><div class="lk-scroll" tabindex="0" role="region" aria-label="Every block of this run" data-el="blocks"></div></details>
    </div>
    <div class="lk-controls lk-controls--sticky">
      <p class="lk-status" role="status" aria-live="polite" data-el="status"></p>
      <button class="btn btn--primary" type="button" data-act="batch">Run 200 seeds</button>
      <button class="btn" type="button" data-act="next">Next seed</button>
    </div>`;
  const el = Object.fromEntries([...root.querySelectorAll('[data-el]')].map(n => [n.dataset.el, n]));

  const render = () => {
    const run = simulate(s, seed), base = baseline(seed), m = run.metrics, b = base.metrics;
    const matched = s.budget === 'matched' ? m : simulate({ ...s, budget: 'matched' }, seed).metrics;
    const R = RESULT[m.result], ratio = m.tokens / b.tokens, preset = Object.keys(PRESETS).find(k => JSON.stringify(normalize(PRESETS[k])) === JSON.stringify(s));
    root.querySelectorAll('input[data-key]').forEach(i => {
      if (i.type === 'checkbox') { i.checked = s[i.dataset.key]; i.parentElement.querySelector('.lk-toggle-state').textContent = i.checked ? 'on' : 'off'; }
      else i.checked = i.dataset.key === 'preset' ? i.value === preset : i.value === s[i.dataset.key];
    });
    root.querySelector('[data-out="n"]').textContent = s.n; root.querySelector('[data-out="seed"]').textContent = seed;
    root.querySelector('[data-for="n"][data-step="down"]').disabled = s.n <= 1; root.querySelector('[data-for="n"][data-step="up"]').disabled = s.n >= 8;
    root.querySelector('[data-for="seed"][data-step="down"]').disabled = seed <= 1;
    el.readouts.innerHTML = `
      <div class="lk-readout ${R[2]}"><span class="lk-label">Result</span><strong class="lk-value lk-value--s">${R[0]}</strong><span class="lk-unit">${R[1]}${m.defects.length ? ': ' + m.defects.map(d => BY[d].tag).join(', ') : ''}</span></div>
      <div class="lk-readout"><span class="lk-label">Wall-clock</span><strong class="lk-value lk-value--s">${min(m.wall)}</strong><span class="lk-unit">min, single agent ${min(b.wall)}</span></div>
      <div class="lk-readout"><span class="lk-label">Tokens</span><strong class="lk-value lk-value--s">${int(m.tokens)}</strong><span class="lk-unit">single agent ${int(b.tokens)}</span></div>
      <div class="lk-readout is-mark"><span class="lk-label">Tokens vs single</span><strong class="lk-value lk-value--s">${ratio.toFixed(2)}x</strong><span class="lk-unit">${int(m.tokens)} / ${int(b.tokens)}</span></div>`;
    const cols = Math.max(1, Math.ceil(Math.max(m.wall, b.wall)));
    el.lanes.innerHTML = `<div class="lk-lanes" style="--cols:${cols}" role="img" aria-label="${s.n} agent${s.n > 1 ? 's' : ''} over ${min(m.wall)} minutes: ${m.collisions} collisions, ${m.duplicates} duplicated units, ${pct(m.reworkShare)} of tokens on rework. Single agent below: ${min(b.wall)} minutes.">
      ${lanesHTML(run, cols, false)}<div class="lk-lane lab-team-solo">${lanesHTML(base, cols, true).replace(/^<div class="lk-lane">|<\/div>$/g, '')}</div>
      <div class="lk-lane-axis" aria-hidden="true"><span></span><span><span>0</span><span>${cols % 2 ? min(cols / 2) : cols / 2}</span><span>${cols} min</span></span></div></div>`;
    el.incidents.innerHTML = run.incidents.length ? `<ol class="lk-trace" aria-label="Incidents">${run.incidents.map(i => `<li class="${i.kind === 'verify' ? 'is-ok' : i.kind === 'dup' || i.kind === 'dirty' ? 'is-warn' : 'is-fail'}"><span class="lk-trace-n">${Math.round(i.t)}</span><span class="lk-trace-t">${i.text}</span><span class="lk-trace-v"></span></li>`).join('')}</ol>` : '<p class="lk-trace-empty">No collisions, duplicates or defects in this run.</p>';
    const row = (name, x, y, cls = '') => `<tr><th scope="row" class="wrap">${name}</th><td class="r ${cls}">${x}</td><td class="r">${y}</td></tr>`;
    const word = k => RESULT[k][3], short = k => RESULT[k][0].toLowerCase();
    el.compare.innerHTML = `<table class="lk-table"><caption>Seed ${seed}, side by side</caption><thead><tr><th scope="col">Measure</th><th scope="col" class="r">This team</th><th scope="col" class="r">Single agent</th></tr></thead><tbody>
      ${row('Result', short(m.result), short(b.result), m.result === 'correct' ? 'is-ok' : 'is-fail')}${row('Wall-clock, min', min(m.wall), min(b.wall))}${row('Total tokens', int(m.tokens), int(b.tokens))}
      ${row('Tokens vs single', ratio.toFixed(2) + 'x', '1.00x')}${row('Rework share', pct(m.reworkShare), pct(b.reworkShare))}${row('Units duplicated', m.duplicates, b.duplicates)}${row('Collisions', m.collisions, b.collisions)}
      ${row('Result at matched tokens', short(matched.result), short(b.result), matched.result === 'correct' ? 'is-ok' : 'is-fail')}</tbody></table>`;
    const P = m.parts, C = m.channels;
    el.formula.innerHTML = `<b>Tokens</b> = context ${s.n} x ${int(K.CTX_TOK)} + briefs ${int(P.brief)} + unit work ${int(P.work)} + re-reading ${int(P.reread)} + messages ${int(P.coord)} + verifier ${int(P.verify)} = ${int(m.tokens)}. <b>Channels</b> C = ${s.n < 2 ? '0' : s.brief === 'brief' ? `N - 1 = ${C}` : `N(N - 1)/2 = ${s.n} x ${s.n - 1} / 2 = ${C}`}, so each of ${m.blocks} blocks sends ${int(K.MSG_TOK)} x ${C} = ${int(K.MSG_TOK * C)} tokens of messages and lasts ${(1 + K.K_TIME * C).toFixed(2)} times its base time. <b>Rework share</b> = ${int(m.reworkTokens)} / ${int(m.tokens)} = ${pct(m.reworkShare)}.`;
    el.blocks.innerHTML = `<table class="lk-table"><thead><tr><th scope="col">Lane</th><th scope="col">Block</th><th scope="col" class="r">Minutes</th><th scope="col" class="r">Tokens</th></tr></thead><tbody>${run.events.map(e => `<tr><th scope="row">${e.agent >= s.n ? 'Verifier' : LETTER(e.agent)}</th><td>${e.unit ? BY[e.unit].tag + (e.kind === 'work' ? '' : ', ' + e.kind) : e.kind}${e.cut ? ', cut' : ''}${e.fail && e.kind === 'work' ? ', lost' : ''}</td><td class="r">${min(e.t0)} to ${min(e.t1)}</td><td class="r">${int(e.tokens)}</td></tr>`).join('')}</tbody></table>`;
    if (bat && bat.key !== JSON.stringify(s)) bat = null;
    if (!bat) el.batch.innerHTML = '<p class="lk-hint">One seed is one anecdote. Press <b>Run 200 seeds</b> to see how often these settings ship a correct result, against the single agent on the same 200 seeds.</p>';
    else {
      const t = bat.team, o = bat.solo, r3 = (name, f) => `<tr><th scope="row" class="wrap">${name}</th><td class="r">${f(t)}</td><td class="r">${f(o)}</td></tr>`;
      el.batch.innerHTML = `<div class="lk-scroll" tabindex="0" role="region" aria-label="Distribution over 200 seeds"><table class="lk-table"><thead><tr><th scope="col">Seeds 1 to ${t.n}</th><th scope="col" class="r">This team</th><th scope="col" class="r">Single agent</th></tr></thead><tbody>
        ${r3('Shipped correct', x => pct(x.correct))}${r3('Shipped with defect', x => pct(x.defect))}${r3('Budget exhausted', x => pct(x.exhausted))}${r3('Median wall-clock, min', x => min(x.medWall))}${r3('Median tokens', x => int(x.medTokens))}
        ${r3('Mean collisions per run', x => x.meanCollisions.toFixed(2))}${r3('Mean duplicated units', x => x.meanDuplicates.toFixed(2))}${r3('Three agents in api.py at once', x => pct(x.apiCrowd))}${r3('Two versions of config.py', x => pct(x.configTwo))}${r3('Docs describe a design nobody built', x => pct(x.docsDrift))}</tbody></table></div>
        <p class="lk-note">Share correct ${pct(t.correct)} against ${pct(o.correct)}. Median tokens ${(t.medTokens / o.medTokens).toFixed(2)} times the single agent, median wall-clock ${(t.medWall / o.medWall).toFixed(2)} times. With ${t.n} seeds a share near 50% has a standard error of about ${pct(Math.sqrt(0.25 / t.n))}.</p>`;
    }
    el.status.innerHTML = `<b>Seed ${seed}.</b> ${s.n} agent${s.n > 1 ? 's' : ''}: ${word(m.result)} at ${min(m.wall)} min, ${int(m.tokens)} tokens, ${ratio.toFixed(2)} times the single agent.${m.firstCollision ? ` First collision: ${m.firstCollision}.` : ''}`;
  };

  const onChange = e => {
    const k = e.target.dataset.key;
    if (!k) return;
    if (k === 'preset') s = normalize(PRESETS[e.target.value]);
    else s = normalize({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
    render();
  };
  const onClick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset.step === 'up' ? 1 : -1;
    if (b.dataset.for === 'n') s = normalize({ ...s, n: s.n + d });
    else if (b.dataset.for === 'seed') seed = Math.max(1, seed + d);
    else if (b.dataset.act === 'next') seed += 1;
    else if (b.dataset.act === 'batch') {
      bat = { key: JSON.stringify(s), team: batch(s, 200), solo: batch(BASELINE, 200) };
      render();
      el.batch.scrollIntoView({ block: 'nearest', behavior: ctx.reducedMotion ? 'auto' : 'smooth' });
      ctx.onEvent?.('done', { correct: bat.team.correct, single: bat.solo.correct });
      return;
    } else return;
    render();
  };
  root.addEventListener('change', onChange); root.addEventListener('click', onClick);
  render();
  return { destroy() { root.removeEventListener('change', onChange); root.removeEventListener('click', onClick); } };
}
