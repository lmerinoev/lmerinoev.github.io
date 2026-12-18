// Lab: context budget composer. Our model of one agent run on shortlink, not a measurement.
export const title = 'Context budget composer';

export const DEFAULTS = {
  window: 200000, system: 3000, nTools: 5, tokPerTool: 300, nSkills: 4, tokPerSkill: 100, files: 6000,
  turns: 30, result: 2500, output: 400,
  caching: false, clearing: false, keep: 3, compaction: false, threshold: 0.8, summary: 3000,
  isolation: false, share: 0.5, subSummary: 1500, subBlock: 5,
};
export const PRICES = { input: 3, output: 15, read: 0.1, write: 1.25 };
const KINDS = ['system', 'tools', 'skills', 'files', 'outputs', 'results', 'summary'];

export function fixedParts(settings) {
  const s = { ...DEFAULTS, ...settings };
  const p = { system: s.system, tools: s.nTools * s.tokPerTool, skills: s.nSkills * s.tokPerSkill, files: s.files };
  return { ...p, total: p.system + p.tools + p.skills + p.files };
}

// One row per turn. Each turn sends the whole context of the agent that runs it.
function simulate(settings, turnsOverride) {
  const s = { ...DEFAULTS, ...settings };
  const T = Math.max(1, Math.round(turnsOverride ?? s.turns));
  const fx = fixedParts(s);
  const fixed = ['system', 'tools', 'skills', 'files'].map(k => ({ id: 'F:' + k, kind: k, n: fx[k] }));
  const nSub = s.isolation ? Math.min(T - 1, Math.round(s.share * T)) : 0;
  const nMain = T - nSub;
  const blocks = nSub ? Math.ceil(nSub / s.subBlock) : 0;
  const after = new Map();                       // main-turn index -> sizes of the subagent blocks that follow it
  for (let j = 0, left = nSub; j < blocks; j++) {
    const size = Math.min(s.subBlock, left); left -= size;
    const at = Math.floor((j + 1) * nMain / (blocks + 1));
    after.set(at, [...(after.get(at) || []), size]);
  }
  const trie = new Map(); let nodes = 1;         // every prefix already sent: the cache
  const seen = new Set();                        // every item already sent once: for the re-read share
  const rows = []; let turn = 0; let failed = false;
  const send = (ctx) => {
    let node = 0, hit = true, read = 0, fresh = 0, total = 0;
    const parts = Object.fromEntries(KINDS.map(k => [k, 0]));
    for (const it of ctx) {
      total += it.n; parts[it.kind] += it.n;
      if (!seen.has(it.id)) { seen.add(it.id); fresh += it.n; }
      const key = node + '|' + it.id; let next = trie.get(key);
      if (next === undefined) { hit = false; next = nodes++; trie.set(key, next); }
      if (hit) read += it.n;
      node = next;
    }
    return { context: total, parts, read, write: total - read, fresh };
  };
  const step = (ctx, agent, out, res) => {       // returns the context after the turn
    turn++;
    const row = { turn, agent, out, compact: null, overflow: false };
    const size = ctx.reduce((a, it) => a + it.n, 0);
    if (s.compaction && size > s.threshold * s.window && size <= s.window && ctx.length > fixed.length) {
      row.compact = { ...send(ctx), out: s.summary };  // one extra call reads the history and writes the summary
      ctx = [...fixed, { id: 'C' + turn, kind: 'summary', n: s.summary }];
    }
    Object.assign(row, send(ctx));
    rows.push(row);
    if (row.context > s.window) { row.overflow = true; failed = true; return ctx; }
    ctx = [...ctx, { id: 'o' + turn, kind: 'outputs', n: out }];
    if (res) ctx.push({ id: 'r' + turn, kind: 'results', n: res });
    if (s.clearing) {
      const drop = ctx.filter(it => it.kind === 'results').length - Math.max(0, Math.round(s.keep));
      let k = 0; ctx = ctx.filter(it => it.kind !== 'results' || ++k > drop);
    }
    return ctx;
  };
  const runBlocks = (main, i) => {
    for (const size of after.get(i) || []) {
      let sub = fixed.slice();
      for (let q = 0; q < size && !failed; q++) {
        const last = q === size - 1;
        sub = step(sub, 'sub', last ? s.subSummary : s.output, last ? 0 : s.result);
      }
      if (!failed) main.push({ id: 'S' + turn, kind: 'summary', n: s.subSummary });
    }
  };
  let main = fixed.slice();
  runBlocks(main, 0);
  for (let i = 1; i <= nMain && !failed; i++) { main = step(main, 'main', s.output, s.result); if (!failed) runBlocks(main, i); }
  return rows;
}

export function contextByTurn(settings) { return simulate(settings); }

// The first turn at which a request exceeds the window if the run went on, or null within the horizon.
export function overflowTurn(settings, horizon = 1000) {
  const rows = simulate(settings, horizon); const last = rows[rows.length - 1];
  return last.overflow ? last.turn : null;
}

export function runTokens(settings) {
  const s = { ...DEFAULTS, ...settings };
  const rows = simulate(s); const fx = fixedParts(s);
  const t = { input: 0, read: 0, write: 0, fresh: 0, output: 0, calls: 0, compactions: 0, peak: 0 };
  const add = (r) => { t.input += r.context; t.read += r.read; t.write += r.write; t.fresh += r.fresh; t.output += r.out; t.calls++; };
  for (const r of rows) {
    if (r.compact) { add(r.compact); t.compactions++; }
    if (r.overflow) continue;                     // the rejected request is not billed
    add(r); t.peak = Math.max(t.peak, r.context);
  }
  const last = rows[rows.length - 1];
  t.reread = t.input - t.fresh;
  t.rereadShare = t.input ? t.reread / t.input : 0;
  t.turnsCompleted = rows.filter(r => !r.overflow).length;
  t.failedAt = last.overflow ? last.turn : null;
  t.toolDefsPerTurn = fx.tools; t.toolDefsRun = fx.tools * t.calls;
  t.final = last; t.fixed = fx.total;
  return t;
}

export function runCost(settings, prices) {
  const p = { ...PRICES, ...prices }; const t = runTokens(settings);
  const out = t.output * p.output / 1e6;
  const uncached = t.input * p.input / 1e6 + out;
  const cached = (t.read * p.read + t.write * p.write) * p.input / 1e6 + out;
  const on = !!({ ...DEFAULTS, ...settings }).caching;
  let u = 0, c = 0;
  const cum = simulate(settings).map(r => {
    for (const x of [r.compact, r.overflow ? null : r]) if (x) {
      const o = (x.out ?? r.out) * p.output / 1e6;
      u += x.context * p.input / 1e6 + o; c += (x.read * p.read + x.write * p.write) * p.input / 1e6 + o;
    }
    return { turn: r.turn, uncached: u, cached: c };
  });
  return { uncached, cached, billed: on ? cached : uncached, saving: uncached - cached, outputCost: out, cum, tokens: t };
}

// ---------------------------------------------------------------- view
const N = (x) => Math.round(x).toLocaleString('en-US');
const K = (x) => x >= 1e6 ? (x / 1e6).toFixed(x % 1e6 ? 1 : 0) + 'M' : x >= 1000 ? (x / 1000).toFixed(x % 1000 ? 1 : 0) + 'k' : String(x);
const USD = (x) => '$' + x.toFixed(2);
const CONTROLS = [
  ['tools', 'nTools', 'Tools', 0, 100, 1], ['tools', 'tokPerTool', 'Tokens per tool definition', 50, 1500, 50],
  ['fixed', 'system', 'System prompt tokens', 0, 20000, 500], ['fixed', 'nSkills', 'Skills', 0, 40, 1, 'stepper'],
  ['fixed', 'tokPerSkill', 'Tokens per skill description', 20, 400, 10], ['fixed', 'files', 'Files preloaded (tokens)', 0, 100000, 1000],
  ['turn', 'turns', 'Turns in the run', 1, 200, 1], ['turn', 'result', 'Tool-result tokens per turn', 0, 25000, 250],
  ['turn', 'output', 'Model output tokens per turn', 50, 4000, 50],
  ['clearing', 'keep', 'Keep the last m results', 1, 10, 1, 'stepper'],
  ['compaction', 'threshold', 'Compact at this share of the window', 0.5, 0.95, 0.05], ['compaction', 'summary', 'Summary size (tokens)', 500, 10000, 500],
  ['isolation', 'share', 'Share of turns in a subagent', 0.1, 0.8, 0.1], ['isolation', 'subSummary', 'Summary returned (tokens)', 500, 5000, 250],
];
const GROUPS = { tools: 'Tool definitions', fixed: 'Fixed part, sent every turn', turn: 'The run' };
const POLICIES = [['caching', 'Prompt caching'], ['clearing', 'Tool-result clearing'], ['compaction', 'Compaction'], ['isolation', 'Subagent isolation']];
const PRICE_FIELDS = [['input', 'Input, $ per million tokens', 0.01], ['output', 'Output, $ per million tokens', 0.01], ['read', 'Cached-read multiplier', 0.01], ['write', 'Cache-write multiplier', 0.01]];
const SEGS = [['system', '--bgColor-accent-emphasis', 'system prompt'], ['tools', '--bgColor-done-emphasis', 'tool definitions'], ['pre', '--bgColor-attention-emphasis', 'skills and files'],
  ['said', '--bgColor-success-emphasis', 'outputs and summaries'], ['results', '--bgColor-neutral-emphasis', 'tool results']];
const TOUCH = { nTools: 'tools', tokPerTool: 'tools', system: 'system', nSkills: 'pre', tokPerSkill: 'pre', files: 'pre', output: 'said', summary: 'said', subSummary: 'said', result: 'results', keep: 'results' };
/* Octicons 19 (MIT), 16px path data copied from @primer/octicons/build/svg. */
const PATH = {
  dot: 'M8 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z',
  stop: 'M4.47.22A.749.749 0 0 1 5 0h6c.199 0 .389.079.53.22l4.25 4.25c.141.14.22.331.22.53v6a.749.749 0 0 1-.22.53l-4.25 4.25A.749.749 0 0 1 11 16H5a.749.749 0 0 1-.53-.22L.22 11.53A.749.749 0 0 1 0 11V5c0-.199.079-.389.22-.53Zm.84 1.28L1.5 5.31v5.38l3.81 3.81h5.38l3.81-3.81V5.31L10.69 1.5ZM8 4a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 4Zm0 8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z',
  info: 'M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z',
  chevron: 'M6.22 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042L9.94 8 6.22 4.28a.75.75 0 0 1 0-1.06Z',
};
const oct = (n, style = '') => `<svg class="octicon" viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"${style ? ` style="${style}"` : ''}><path d="${PATH[n]}"/></svg>`;
const SWITCH_LINE = 'M6 1a.75.75 0 0 1 .75.75v8.5a.75.75 0 0 1-1.5 0v-8.5A.75.75 0 0 1 6 1Z';
const SWITCH_CIRCLE = 'M6 2a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM.5 6a5.5 5.5 0 1 1 11 0 5.5 5.5 0 0 1-11 0Z';
/* Primer ToggleSwitch (view-components). labelId names the visible label. */
const toggleSwitch = (labelId, attr) => `<div class="ToggleSwitch ToggleSwitch--statusAtEnd">
  <span class="ToggleSwitch-status" aria-hidden="true"><span class="ToggleSwitch-statusOn">On</span><span class="ToggleSwitch-statusOff">Off</span></span>
  <button class="ToggleSwitch-track" type="button" aria-pressed="false" aria-labelledby="${labelId}" ${attr}>
    <div class="ToggleSwitch-icons" aria-hidden="true"><div class="ToggleSwitch-lineIcon"><svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path fill-rule="evenodd" d="${SWITCH_LINE}"/></svg></div>
      <div class="ToggleSwitch-circleIcon"><svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path fill-rule="evenodd" d="${SWITCH_CIRCLE}"/></svg></div></div>
    <div class="ToggleSwitch-knob"></div></button></div>`;
const segItem = (value, label, attr) => `<li class="SegmentedControl-item" role="listitem"><button class="Button Button--invisible Button--medium" type="button" aria-current="false" ${attr}="${value}"><span class="Button-content"><span class="Button-label">${label}</span></span></button></li>`;

export default function mount(root, props, ctx) {
  const P = props && typeof props === 'object' ? props : {};
  const s = { ...DEFAULTS }; const prices = { ...PRICES };
  for (const [, key, , min, max] of CONTROLS) if (Number.isFinite(P[key])) s[key] = Math.min(max, Math.max(min, P[key]));
  for (const [key] of POLICIES) if (typeof P[key] === 'boolean') s[key] = P[key];
  if (Number.isFinite(P.window)) s.window = Math.min(2e6, Math.max(8000, Math.round(P.window)));
  const focus = P.focus === 'tools' || P.focus === 'cost' ? P.focus : 'context';
  let view = focus === 'cost' ? 'cost' : 'context'; let touched = focus === 'tools' ? 'tools' : null;
  let sent = false;
  const uid = 'cx' + Math.random().toString(36).slice(2, 7);
  const fmt = (key, v) => key === 'threshold' || key === 'share' ? Math.round(v * 100) + '%' : N(v);

  const control = ([, key, label, min, max, step]) => `<div class="form-group my-0">
      <div class="form-group-header d-flex flex-justify-between flex-items-baseline lab-context-gap"><label for="${uid}-${key}">${label}</label><output for="${uid}-${key}" class="text-mono text-semibold" data-show="${key}"></output></div>
      <div class="form-group-body"><input type="range" id="${uid}-${key}" min="${min}" max="${max}" step="${step}" data-key="${key}">
        <div class="d-flex flex-justify-between f6 color-fg-muted text-mono" aria-hidden="true"><span>${fmt(key, min)}</span><span>${fmt(key, max)}</span></div></div></div>`;
  const fields = (g) => `<div class="lab-context-fields">${CONTROLS.filter(c => c[0] === g).map(control).join('')}</div>`;
  const group = (g) => `<div class="Box"><div class="Box-header"><h3 class="Box-title">${GROUPS[g]}</h3></div><div class="Box-body">${fields(g)}</div></div>`;
  const policy = ([key, label]) => `<li class="Box-row"><div class="d-flex flex-items-center flex-justify-between lab-context-gap"><span class="text-semibold" id="${uid}-p-${key}">${label}</span>${toggleSwitch(`${uid}-p-${key}`, `data-policy="${key}"`)}</div>
      <div class="mt-3" data-sub="${key}" hidden>${fields(key)}</div></li>`;
  const pricePanel = `<div class="Box"><div class="Box-header"><h3 class="Box-title">Prices</h3><p class="f6 color-fg-muted mb-0 mt-1">Illustrative prices. Edit them to match your model.</p></div>
      <div class="Box-body lab-context-fields lab-context-fields--2">${PRICE_FIELDS.map(([k, l, st]) => `<div class="form-group my-0"><div class="form-group-header"><label for="${uid}-${k}">${l}</label></div><div class="form-group-body"><input class="form-control lab-context-num" id="${uid}-${k}" type="number" inputmode="decimal" min="0" step="${st}" data-price="${k}"></div></div>`).join('')}</div></div>`;
  const policyPanel = `<div class="Box"><div class="Box-header"><h3 class="Box-title">Policies</h3></div><ul class="lab-context-list">${POLICIES.map(policy).join('')}</ul></div>`;
  const order = focus === 'tools' ? ['tools', 'fixed', 'turn'] : ['fixed', 'tools', 'turn'];
  const controls = [...order.map(group), policyPanel]; controls[focus === 'cost' ? 'unshift' : 'push'](pricePanel);

  root.classList.add('lab-context');
  root.innerHTML = `<p class="color-fg-muted mb-3"><span class="text-semibold color-fg-default">Run:</span> one agent works a shortlink issue. <span class="text-semibold color-fg-default">Our model, not a measurement:</span> every turn resends the whole context.</p>
    <div class="lab-context-grid">
      <div class="lab-context-col">
        <div class="d-flex flex-items-center flex-wrap lab-context-gap"><span class="text-semibold" id="${uid}-view">View</span>
          <ul class="SegmentedControl" role="list" aria-labelledby="${uid}-view">${segItem('context', 'Context', 'data-view')}${segItem('cost', 'Dollars', 'data-view')}</ul></div>
        <div class="flash" data-out="toolline"></div>
        <div data-out="main" class="lab-context-col"></div>
        <details class="Box lab-context-details"><summary class="Box-header d-flex flex-items-center lab-context-gap">${oct('chevron')}<span class="Box-title">The model behind these numbers</span></summary><div data-out="model" class="Box-body"></div></details>
      </div>
      <div class="lab-context-col" data-el="controls">${controls.join('')}</div>
    </div>
    <div class="lk-controls lk-controls--sticky"><p class="lk-status" role="status" aria-live="polite" data-out="status"></p></div>`;
  const $ = (q) => root.querySelector(q); const $$ = (q) => [...root.querySelectorAll(q)];
  const spec = Object.fromEntries(CONTROLS.map(c => [c[1], c]));

  function plot(series, tickMax, refs, label, yFmt) {
    const yMax = tickMax * 1.08;
    const all = series.flatMap(z => z.pts); const n = Math.max(2, ...all.map(p => p[0]));
    const X = (t) => 40 + (t - 1) / (n - 1) * 268, Y = (v) => 142 - v / yMax * 126;
    const path = (pts) => pts.map((p, i) => (p[2] || !i ? 'M' : 'L') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join('');
    const end = series[0].pts.length ? series[0].pts.reduce((a, p) => (p[0] >= a[0] ? p : a)) : null;
    return `<svg class="lk-plot lab-context-plot" viewBox="0 0 320 172" role="img" aria-label="${label}">
      <path class="lk-grid" d="M40 ${Y(tickMax / 2)}H308M40 ${Y(tickMax)}H308"/><path class="lk-axis" d="M40 10V142H308"/>
      <text class="lk-tick" x="35" y="${Y(tickMax) + 4}" text-anchor="end">${yFmt(tickMax)}</text><text class="lk-tick" x="35" y="${Y(tickMax / 2) + 4}" text-anchor="end">${yFmt(tickMax / 2)}</text>
      <text class="lk-tick" x="35" y="146" text-anchor="end">0</text><text class="lk-tick" x="40" y="158">1</text><text class="lk-tick" x="308" y="158" text-anchor="end">${n}</text>
      <text class="lk-plot-label" x="174" y="170" text-anchor="middle">turn</text>
      ${refs.map(([v, txt]) => `<path class="lk-ref" d="M40 ${Y(v).toFixed(1)}H308"/><text class="lk-plot-label" x="306" y="${(Y(v) - 4).toFixed(1)}" text-anchor="end">${txt}</text>`).join('')}
      ${series.map(z => z.pts.length ? `<path class="lk-series ${z.cls || ''}" d="${path(z.pts)}"/>` : '').join('')}
      ${end ? `<circle class="lk-marker" cx="${X(end[0]).toFixed(1)}" cy="${Y(end[1]).toFixed(1)}" r="5"/>` : ''}</svg>`;
  }
  const rowsBox = (title, rows) => `<div class="Box Box--condensed">${title ? `<div class="Box-header"><h3 class="Box-title">${title}</h3></div>` : ''}<ul class="lab-context-list">${rows.map(([label, value, note, label2]) =>
    `<li class="Box-row d-flex flex-justify-between flex-items-baseline lab-context-gap"><span>${label} <span class="f6 color-fg-muted">${note}</span>${label2 || ''}</span><span class="text-mono text-semibold no-wrap">${value}</span></li>`).join('')}</ul></div>`;

  function render() {
    for (const [, key] of CONTROLS) {
      const el = $(`[data-key="${key}"]`);
      el.value = s[key]; $(`[data-show="${key}"]`).textContent = fmt(key, s[key]); el.setAttribute('aria-valuetext', fmt(key, s[key]));
    }
    for (const [key] of POLICIES) {
      const b = $(`[data-policy="${key}"]`);
      b.setAttribute('aria-pressed', String(!!s[key])); b.closest('.ToggleSwitch').classList.toggle('ToggleSwitch--checked', !!s[key]);
      $(`[data-sub="${key}"]`).hidden = !s[key] || key === 'caching';
    }
    for (const el of $$('[data-price]')) if (document.activeElement !== el) el.value = prices[el.dataset.price];
    for (const b of $$('[data-view]')) { const on = b.dataset.view === view; b.setAttribute('aria-current', String(on)); b.parentElement.classList.toggle('SegmentedControl-item--selected', on); }

    const rows = contextByTurn(s), cost = runCost(s, prices), t = cost.tokens, fx = fixedParts(s);
    const last = t.final, g = s.output + s.result, plain = !s.clearing && !s.compaction && !s.isolation;
    const proj = overflowTurn(s);
    const seg = { system: last.parts.system, tools: last.parts.tools, pre: last.parts.skills + last.parts.files, said: last.parts.outputs + last.parts.summary, results: last.parts.results };
    const scale = Math.max(s.window, last.context);
    const lim = last.context > s.window ? s.window / scale * 100 : s.compaction ? s.threshold * 100 : null;
    const colour = k => touched === k ? '--bgColor-severe-emphasis' : SEGS.find(x => x[0] === k)[1];
    const meter = `<div class="Box" role="img" aria-label="Context at turn ${last.turn}: ${N(last.context)} of ${N(s.window)} tokens. ${SEGS.map(([k, , l]) => l + ' ' + N(seg[k])).join(', ')}.">
        <div class="Box-header d-flex flex-items-center flex-justify-between flex-wrap lab-context-gap"><h3 class="Box-title">Context at turn ${last.turn}${last.agent === 'sub' ? ' (subagent)' : ''}</h3><span class="text-mono f6 color-fg-muted">${N(last.context)} / ${N(s.window)} tokens</span></div>
        <div class="Box-body"><div class="lab-context-bar" aria-hidden="true"><span class="Progress Progress--large">${SEGS.map(([k]) => `<span class="Progress-item" style="width:${(seg[k] / scale * 100).toFixed(2)}%;background-color:var(${colour(k)})"></span>`).join('')}</span>
          ${lim === null ? '' : `<span class="lab-context-limit" style="left:${lim.toFixed(1)}%"></span>`}</div>
        <div class="d-flex flex-justify-between f6 color-fg-muted text-mono mt-1" aria-hidden="true"><span>0</span><span>${K(Math.round(scale / 2))}</span><span>${K(scale)}</span></div>
        <ul class="lab-context-key f6 mt-2" aria-hidden="true">${SEGS.map(([k, , l]) => `<li>${oct('dot', `color: var(${colour(k)})`)}<span class="text-semibold">${l}</span> <span class="text-mono color-fg-muted">${N(seg[k])}</span>${touched === k ? ' <span class="Label">changed</span>' : ''}</li>`).join('')}</ul></div></div>`;
    const mainPts = [], subPts = [];
    rows.forEach((r, i) => (r.agent === 'sub' ? subPts : mainPts).push([r.turn, r.context, r.agent === 'sub' && (i === 0 || rows[i - 1].agent !== 'sub')]));
    const top = Math.max(s.window, t.peak, last.context);
    const refs = [[s.window, 'window ' + K(s.window)]]; if (s.compaction) refs.push([s.threshold * s.window, 'compact']);
    const curve = `<div class="Box"><div class="Box-header d-flex flex-items-center flex-justify-between flex-wrap lab-context-gap"><h3 class="Box-title">Context size by turn</h3><span class="f6 color-fg-muted">${s.isolation ? 'solid: main agent, dashed: subagents' : 'tokens sent per request'}</span></div>
        <div class="Box-body">${plot([{ pts: mainPts }, { pts: subPts, cls: 'lk-series--2' }], top, refs, `Context grows from ${N(rows[0].context)} at turn 1 to ${N(last.context)} at turn ${last.turn}. Window ${N(s.window)}.`, K)}</div></div>`;
    const over = t.failedAt ? `turn ${t.failedAt}` : proj ? `turn ${N(proj)}` : 'none';
    const tokenOuts = rowsBox('Tokens', [['Total input', N(t.input), `tokens over ${t.calls} calls`], ['Re-reading', (t.rereadShare * 100).toFixed(1) + '%', 'of input was sent before'],
      ['Window overflows', t.failedAt ? `<span class="fgColor-danger">${over}</span>` : over, t.failedAt ? '' : proj ? 'if the run went on' : 'within 1,000 turns', t.failedAt ? ' <span class="Label Label--danger">run fails</span>' : '']]);
    const sum = plain && !t.failedAt
      ? `total input = T&middot;F + g&middot;T(T&minus;1)/2 = ${N(s.turns)} &times; ${N(fx.total)} + ${N(g)} &times; ${N(s.turns * (s.turns - 1) / 2)} = <b>${N(t.input)}</b>`
      : `total input = sum of context(t) over ${t.calls} billed calls${t.compactions ? ` (${t.compactions} of them compaction)` : ''} = <b>${N(t.input)}</b>`;
    const formula = `<div class="Box"><div class="Box-body text-mono f6 color-fg-muted lab-context-eq">F = ${N(fx.system)} + ${N(s.nTools)}&times;${N(s.tokPerTool)} + ${N(s.nSkills)}&times;${N(s.tokPerSkill)} + ${N(s.files)} = <b>${N(fx.total)}</b>; g = ${N(s.output)} + ${N(s.result)} = ${N(g)}<br>
        context(${last.turn}) = F + history = ${N(fx.total)} + ${N(last.context - fx.total)} = <b>${N(last.context)}</b><br>${sum}</div></div>`;
    const billed = on => on ? ' <span class="Label Label--accent">billed</span>' : '';
    const costOuts = rowsBox('Cost per run', [['Without caching', USD(cost.uncached), '', billed(!s.caching)], ['With caching', USD(cost.cached), '', billed(s.caching)],
      ['Caching changes the bill by', `${cost.saving >= 0 ? '&minus;' : '+'}${USD(Math.abs(cost.saving))}`, `${cost.uncached ? (Math.abs(cost.saving) / cost.uncached * 100).toFixed(0) : 0}% ${cost.saving >= 0 ? 'less' : 'more'}`]]);
    const costCurve = `<div class="Box"><div class="Box-header d-flex flex-items-center flex-justify-between flex-wrap lab-context-gap"><h3 class="Box-title">Dollars spent by turn</h3><span class="f6 color-fg-muted">solid: no caching, dashed: caching</span></div>
        <div class="Box-body">${plot([{ pts: cost.cum.map(c => [c.turn, c.uncached]) }, { pts: cost.cum.map(c => [c.turn, c.cached]), cls: 'lk-series--2' }], Math.max(cost.uncached, cost.cached, 0.01), [],
          `Cumulative cost reaches ${USD(cost.uncached)} without caching and ${USD(cost.cached)} with caching.`, (v) => '$' + v.toFixed(2))}</div></div>`;
    const costEq = `<div class="Box"><div class="Box-body text-mono f6 color-fg-muted lab-context-eq">no caching: ${N(t.input)} &times; $${prices.input}/M + ${N(t.output)} &times; $${prices.output}/M = <b>${USD(cost.uncached)}</b><br>
        caching: (${N(t.read)} read &times; ${prices.read} + ${N(t.write)} written &times; ${prices.write}) &times; $${prices.input}/M + ${N(t.output)} &times; $${prices.output}/M = <b>${USD(cost.cached)}</b></div></div>`;
    const fail = t.failedAt ? `<div class="flash flash-error">${oct('stop')}<div><strong>Context overflow.</strong> The request at turn ${t.failedAt} needs ${N(last.context)} tokens and the window holds ${N(s.window)}. The run stops there; ${t.turnsCompleted} turns were billed.</div></div>` : '';
    $('[data-out="main"]').innerHTML = view === 'cost' ? costOuts + costEq + costCurve + fail + tokenOuts : meter + fail + curve + tokenOuts + formula;
    $('[data-out="toolline"]').innerHTML = `${oct('info')}<div>Tool definitions cost <b>${N(t.toolDefsPerTurn)}</b> tokens on every turn, <b>${N(t.toolDefsRun)}</b> over this run (${N(s.nTools)} tools &times; ${N(s.tokPerTool)} tokens &times; ${t.calls} calls).</div>`;
    $('[data-out="toolline"]').hidden = focus !== 'tools' && touched !== 'tools';
    $('[data-out="model"]').innerHTML = `<p>Each turn is one model call that resends everything. Turn t sends F plus the history so far; a turn then appends its output and one tool result. Input billed per turn equals the context size. Assumes every turn has the average sizes you set.</p>
      <p><b>Caching.</b> The longest prefix already sent is billed at the read multiplier, the rest at the write multiplier. Anything that edits earlier context (clearing, compaction) breaks the prefix from that point.</p>
      <p><b>Clearing</b> deletes all but the last m tool results. <b>Compaction</b> triggers when the next request would pass the threshold: one extra call reads the context and writes the summary, which replaces the history. <b>Isolation</b> moves a share of turns into subagents of up to ${s.subBlock} turns; each starts from F alone and returns a summary that clearing leaves in place.</p>
      <p class="mb-0"><b>Overflow.</b> The run fails at the first request larger than the window. That request is not billed.</p>`;
    const bill = USD(cost.billed) + (s.caching ? ' with caching' : ' without caching');
    $('[data-out="status"]').innerHTML = t.failedAt
      ? `<b>Context overflow at turn ${t.failedAt}.</b> ${N(t.input)} input tokens billed before the failure, ${bill}.`
      : `<b>Run completes:</b> ${s.turns} turns, peak context ${N(t.peak)} of ${N(s.window)}. Input ${N(t.input)} tokens, ${bill}.`;
    if (!sent && !t.failedAt && ctx && ctx.onEvent && (s.caching || s.clearing || s.compaction || s.isolation)) { sent = true; ctx.onEvent('done', { input: t.input, cost: cost.billed }); }
  }

  const set = (key, v) => { const [, , , min, max, step] = spec[key]; s[key] = Math.min(max, Math.max(min, Math.round(v / step) * step)); s[key] = +s[key].toFixed(2); touched = TOUCH[key] || touched; render(); };
  const onInput = (e) => {
    const el = e.target;
    if (el.dataset.key) set(el.dataset.key, +el.value);
    else if (el.dataset.price) { const v = parseFloat(el.value); if (Number.isFinite(v) && v >= 0) { prices[el.dataset.price] = v; render(); } }
  };
  const onClick = (e) => {
    const p = e.target.closest('[data-policy]'), v = e.target.closest('[data-view]');
    if (p) { s[p.dataset.policy] = !s[p.dataset.policy]; render(); }
    else if (v) { view = v.dataset.view; render(); }
  };
  root.addEventListener('input', onInput); root.addEventListener('click', onClick);
  render();
  return { destroy() { root.removeEventListener('input', onInput); root.removeEventListener('click', onClick); root.classList.remove('lab-context'); } };
}
