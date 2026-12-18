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
const SEGS = [['system', 'lk-sw--a', 'system prompt'], ['tools', 'lk-sw--b', 'tool definitions'], ['pre', 'lk-sw--d', 'skills and files'],
  ['said', 'lab-context-dots', 'outputs and summaries'], ['results', 'lk-sw--c', 'tool results']];
const TOUCH = { nTools: 'tools', tokPerTool: 'tools', system: 'system', nSkills: 'pre', tokPerSkill: 'pre', files: 'pre', output: 'said', summary: 'said', subSummary: 'said', result: 'results', keep: 'results' };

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

  const control = ([, key, label, min, max, step, kind]) => kind === 'stepper'
    ? `<div class="lk-field"><span class="lk-label" id="${uid}-${key}">${label}</span><div class="lk-stepper" role="group" aria-labelledby="${uid}-${key}" data-key="${key}">
        <button type="button" data-step="down" aria-label="Fewer">-</button><output aria-live="polite"></output><button type="button" data-step="up" aria-label="More">+</button></div></div>`
    : `<label class="lk-slider"><span class="lk-label">${label}</span><output></output>
        <input type="range" min="${min}" max="${max}" step="${step}" data-key="${key}">
        <span class="lk-scale" aria-hidden="true"><span>${fmt(key, min)}</span><span>${fmt(key, max)}</span></span></label>`;
  const fields = (g) => `<div class="lk-fields">${CONTROLS.filter(c => c[0] === g).map(control).join('')}</div>`;
  const group = (g) => `<div class="lk-panel lk-stack lk-stack--tight"><p class="lk-panel-head"><b>${GROUPS[g]}</b></p>${fields(g)}</div>`;
  const policy = ([key, label]) => `<div class="lk-stack lk-stack--tight"><label class="lk-toggle"><input type="checkbox" role="switch" data-policy="${key}">
      <span class="lk-toggle-track" aria-hidden="true"></span><span>${label} <span class="lk-toggle-state"></span></span></label>
      <div data-sub="${key}" hidden>${fields(key)}</div></div>`;
  const pricePanel = `<div class="lk-panel lk-stack lk-stack--tight"><p class="lk-panel-head"><b>Prices</b><span class="lk-hint">illustrative prices, edit to match your model</span></p>
      <div class="lk-fields">${PRICE_FIELDS.map(([k, l, st]) => `<label class="lk-field lab-context-num"><span class="lk-label">${l}</span><input type="number" inputmode="decimal" min="0" step="${st}" data-price="${k}"></label>`).join('')}</div></div>`;
  const policyPanel = `<div class="lk-panel lk-stack lk-stack--tight"><p class="lk-panel-head"><b>Policies</b></p>${POLICIES.map(policy).join('')}</div>`;
  const order = focus === 'tools' ? ['tools', 'fixed', 'turn'] : ['fixed', 'tools', 'turn'];
  const controls = [...order.map(group), policyPanel]; controls[focus === 'cost' ? 'unshift' : 'push'](pricePanel);

  root.classList.add('lab-context');
  root.innerHTML = `<p class="lk-task"><b>Run:</b> one agent works a shortlink issue. <b>Our model, not a measurement:</b> every turn resends the whole context.</p>
    <div class="lk-cols lk-cols--wide-first">
      <div class="lk-stack">
        <div class="lk-field"><span class="lk-label" id="${uid}-view">View</span><div class="lk-seg" role="radiogroup" aria-labelledby="${uid}-view">
          <label><input type="radio" name="${uid}-view" value="context"><span>Context</span></label>
          <label><input type="radio" name="${uid}-view" value="cost"><span>Dollars</span></label></div></div>
        <p class="lk-note lk-note--mark" data-out="toolline"></p>
        <div data-out="main" class="lk-stack"></div>
        <details class="lk-panel lab-context-model"><summary>The model behind these numbers</summary><div data-out="model" class="lk-stack lk-stack--tight"></div></details>
      </div>
      <div class="lk-stack">${controls.join('')}</div>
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
    return `<svg class="lk-plot" viewBox="0 0 320 172" role="img" aria-label="${label}">
      <path class="lk-grid" d="M40 ${Y(tickMax / 2)}H308M40 ${Y(tickMax)}H308"/><path class="lk-axis" d="M40 10V142H308"/>
      <text class="lk-tick" x="35" y="${Y(tickMax) + 4}" text-anchor="end">${yFmt(tickMax)}</text><text class="lk-tick" x="35" y="${Y(tickMax / 2) + 4}" text-anchor="end">${yFmt(tickMax / 2)}</text>
      <text class="lk-tick" x="35" y="146" text-anchor="end">0</text><text class="lk-tick" x="40" y="158">1</text><text class="lk-tick" x="308" y="158" text-anchor="end">${n}</text>
      <text class="lk-plot-label" x="174" y="170" text-anchor="middle">turn</text>
      ${refs.map(([v, txt]) => `<path class="lk-ref" d="M40 ${Y(v).toFixed(1)}H308"/><text class="lk-plot-label" x="306" y="${(Y(v) - 4).toFixed(1)}" text-anchor="end">${txt}</text>`).join('')}
      ${series.map(z => z.pts.length ? `<path class="lk-series ${z.cls || ''}" d="${path(z.pts)}"/>` : '').join('')}
      ${end ? `<circle class="lk-marker" cx="${X(end[0]).toFixed(1)}" cy="${Y(end[1]).toFixed(1)}" r="5"/>` : ''}</svg>`;
  }

  function render() {
    for (const [, key, , min, max, , kind] of CONTROLS) {
      const el = $(`[data-key="${key}"]`);
      if (kind === 'stepper') {
        el.querySelector('output').textContent = fmt(key, s[key]);
        el.querySelector('[data-step="down"]').disabled = s[key] <= min; el.querySelector('[data-step="up"]').disabled = s[key] >= max;
      } else { el.value = s[key]; el.previousElementSibling.textContent = fmt(key, s[key]); el.setAttribute('aria-valuetext', fmt(key, s[key])); }
    }
    for (const [key] of POLICIES) {
      const box = $(`[data-policy="${key}"]`); box.checked = s[key];
      box.parentElement.querySelector('.lk-toggle-state').textContent = s[key] ? 'on' : 'off';
      $(`[data-sub="${key}"]`).hidden = !s[key] || key === 'caching';
    }
    for (const el of $$('[data-price]')) if (document.activeElement !== el) el.value = prices[el.dataset.price];
    for (const el of $$(`input[name="${uid}-view"]`)) el.checked = el.value === view;

    const rows = contextByTurn(s), cost = runCost(s, prices), t = cost.tokens, fx = fixedParts(s);
    const last = t.final, g = s.output + s.result, plain = !s.clearing && !s.compaction && !s.isolation;
    const proj = overflowTurn(s);
    const seg = { system: last.parts.system, tools: last.parts.tools, pre: last.parts.skills + last.parts.files, said: last.parts.outputs + last.parts.summary, results: last.parts.results };
    const scale = Math.max(s.window, last.context);
    const lim = last.context > s.window ? s.window / scale * 100 : s.compaction ? s.threshold * 100 : null;
    const meter = `<div class="lk-panel" role="img" aria-label="Context at turn ${last.turn}: ${N(last.context)} of ${N(s.window)} tokens. ${SEGS.map(([k, , l]) => l + ' ' + N(seg[k])).join(', ')}.">
        <div class="lk-meter-head"><b>Context at turn ${last.turn}${last.agent === 'sub' ? ' (subagent)' : ''}</b><span>${N(last.context)} / ${N(s.window)} tokens</span></div>
        <div class="lk-meter-bar" aria-hidden="true">${SEGS.map(([k, cls]) => `<span class="lk-meter-seg ${touched === k ? 'lk-sw--mark' : cls}" style="--w:${(seg[k] / scale * 100).toFixed(2)}%"></span>`).join('')}
          ${lim === null ? '' : `<span class="lk-meter-limit" style="--at:${lim.toFixed(1)}%"></span>`}</div>
        <div class="lk-meter-scale" aria-hidden="true"><span>0</span><span>${K(Math.round(scale / 2))}</span><span>${K(scale)}</span></div>
        <ul class="lk-key">${SEGS.map(([k, cls, l]) => `<li><i class="${touched === k ? 'lk-sw--mark' : cls}"></i>${l} ${N(seg[k])}</li>`).join('')}</ul></div>`;
    const mainPts = [], subPts = [];
    rows.forEach((r, i) => (r.agent === 'sub' ? subPts : mainPts).push([r.turn, r.context, r.agent === 'sub' && (i === 0 || rows[i - 1].agent !== 'sub')]));
    const top = Math.max(s.window, t.peak, last.context);
    const refs = [[s.window, 'window ' + K(s.window)]]; if (s.compaction) refs.push([s.threshold * s.window, 'compact']);
    const curve = `<div class="lk-panel"><p class="lk-panel-head"><b>Context size by turn</b><span class="lk-hint">${s.isolation ? 'solid: main agent. Dashed: subagents' : 'tokens sent per request'}</span></p>
        ${plot([{ pts: mainPts }, { pts: subPts, cls: 'lk-series--2' }], top, refs, `Context grows from ${N(rows[0].context)} at turn 1 to ${N(last.context)} at turn ${last.turn}. Window ${N(s.window)}.`, K)}</div>`;
    const over = t.failedAt ? `turn ${t.failedAt}` : proj ? `turn ${N(proj)}` : 'none';
    const tokenOuts = `<div class="lk-readouts">
        <div class="lk-readout"><span class="lk-label">Total input</span><strong class="lk-value lk-value--s">${N(t.input)}</strong><span class="lk-unit">tokens over ${t.calls} calls</span></div>
        <div class="lk-readout"><span class="lk-label">Re-reading</span><strong class="lk-value lk-value--s">${(t.rereadShare * 100).toFixed(1)}%</strong><span class="lk-unit">of input was sent before</span></div>
        <div class="lk-readout ${t.failedAt ? 'is-fail' : ''}"><span class="lk-label">Window overflows</span><strong class="lk-value lk-value--s">${over}</strong><span class="lk-unit">${t.failedAt ? 'context overflow: run fails' : proj ? 'if the run went on' : 'within 1,000 turns'}</span></div></div>`;
    const sum = plain && !t.failedAt
      ? `total input = T&middot;F + g&middot;T(T&minus;1)/2 = ${N(s.turns)} &times; ${N(fx.total)} + ${N(g)} &times; ${N(s.turns * (s.turns - 1) / 2)} = <b>${N(t.input)}</b>`
      : `total input = sum of context(t) over ${t.calls} billed calls${t.compactions ? ` (${t.compactions} of them compaction)` : ''} = <b>${N(t.input)}</b>`;
    const formula = `<p class="lk-hint lab-context-eq">F = ${N(fx.system)} + ${N(s.nTools)}&times;${N(s.tokPerTool)} + ${N(s.nSkills)}&times;${N(s.tokPerSkill)} + ${N(s.files)} = <b>${N(fx.total)}</b>; g = ${N(s.output)} + ${N(s.result)} = ${N(g)}<br>
        context(${last.turn}) = F + history = ${N(fx.total)} + ${N(last.context - fx.total)} = <b>${N(last.context)}</b><br>${sum}</p>`;
    const costOuts = `<div class="lk-readouts">
        <div class="lk-readout ${s.caching ? '' : 'is-mark'}"><span class="lk-label">Without caching</span><strong class="lk-value">${USD(cost.uncached)}</strong><span class="lk-unit">per run${s.caching ? '' : ', billed'}</span></div>
        <div class="lk-readout ${s.caching ? 'is-mark' : ''}"><span class="lk-label">With caching</span><strong class="lk-value">${USD(cost.cached)}</strong><span class="lk-unit">per run${s.caching ? ', billed' : ''}</span></div>
        <div class="lk-readout"><span class="lk-label">Caching changes the bill by</span><strong class="lk-value lk-value--s">${cost.saving >= 0 ? '&minus;' : '+'}${USD(Math.abs(cost.saving))}</strong><span class="lk-unit">${cost.uncached ? (Math.abs(cost.saving) / cost.uncached * 100).toFixed(0) : 0}% ${cost.saving >= 0 ? 'less' : 'more'}</span></div></div>`;
    const costCurve = `<div class="lk-panel"><p class="lk-panel-head"><b>Dollars spent by turn</b><span class="lk-hint">solid: no caching. Dashed: caching</span></p>
        ${plot([{ pts: cost.cum.map(c => [c.turn, c.uncached]) }, { pts: cost.cum.map(c => [c.turn, c.cached]), cls: 'lk-series--2' }], Math.max(cost.uncached, cost.cached, 0.01), [],
          `Cumulative cost reaches ${USD(cost.uncached)} without caching and ${USD(cost.cached)} with caching.`, (v) => '$' + v.toFixed(2))}</div>`;
    const costEq = `<p class="lk-hint lab-context-eq">no caching: ${N(t.input)} &times; $${prices.input}/M + ${N(t.output)} &times; $${prices.output}/M = <b>${USD(cost.uncached)}</b><br>
        caching: (${N(t.read)} read &times; ${prices.read} + ${N(t.write)} written &times; ${prices.write}) &times; $${prices.input}/M + ${N(t.output)} &times; $${prices.output}/M = <b>${USD(cost.cached)}</b></p>`;
    const fail = t.failedAt ? `<p class="lk-note lk-note--fail"><b>Context overflow.</b> The request at turn ${t.failedAt} needs ${N(last.context)} tokens and the window holds ${N(s.window)}. The run stops there; ${t.turnsCompleted} turns were billed.</p>` : '';
    $('[data-out="main"]').innerHTML = view === 'cost' ? costOuts + costEq + costCurve + fail + tokenOuts : meter + fail + curve + tokenOuts + formula;
    $('[data-out="toolline"]').innerHTML = `Tool definitions cost <b>${N(t.toolDefsPerTurn)}</b> tokens on every turn, <b>${N(t.toolDefsRun)}</b> over this run (${N(s.nTools)} tools &times; ${N(s.tokPerTool)} tokens &times; ${t.calls} calls).`;
    $('[data-out="toolline"]').hidden = focus !== 'tools' && touched !== 'tools';
    $('[data-out="model"]').innerHTML = `<p class="lk-hint">Each turn is one model call that resends everything. Turn t sends F plus the history so far; a turn then appends its output and one tool result. Input billed per turn equals the context size. Assumes every turn has the average sizes you set.</p>
      <p class="lk-hint"><b>Caching.</b> The longest prefix already sent is billed at the read multiplier, the rest at the write multiplier. Anything that edits earlier context (clearing, compaction) breaks the prefix from that point.</p>
      <p class="lk-hint"><b>Clearing</b> deletes all but the last m tool results. <b>Compaction</b> triggers when the next request would pass the threshold: one extra call reads the context and writes the summary, which replaces the history. <b>Isolation</b> moves a share of turns into subagents of up to ${s.subBlock} turns; each starts from F alone and returns a summary that clearing leaves in place.</p>
      <p class="lk-hint"><b>Overflow.</b> The run fails at the first request larger than the window. That request is not billed.</p>`;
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
  const onChange = (e) => {
    const el = e.target;
    if (el.dataset.policy) { s[el.dataset.policy] = el.checked; render(); }
    else if (el.name === uid + '-view') { view = el.value; render(); }
  };
  const onClick = (e) => {
    const b = e.target.closest('[data-step]'); if (!b) return;
    const key = b.parentElement.dataset.key; set(key, s[key] + (b.dataset.step === 'up' ? 1 : -1) * spec[key][5]);
  };
  root.addEventListener('input', onInput); root.addEventListener('change', onChange); root.addEventListener('click', onClick);
  render();
  return { destroy() { root.removeEventListener('input', onInput); root.removeEventListener('change', onChange); root.removeEventListener('click', onClick); root.classList.remove('lab-context'); } };
}
