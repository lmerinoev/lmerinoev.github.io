// Lab: reliability. Two models, both "our model", neither a measurement.
// Chain: n sequential steps, each succeeds with probability p, independent, no recovery.
// Retry: attempt, evaluate, stop at the first accept or after k attempts, with an imperfect evaluator.
export const title = 'Chain and retry';

/* ---------- pure model functions (tested in _build/test-lab-reliability.mjs) ---------- */

/** P(all n independent steps succeed) = p^n. */
export function taskSuccess(p, n) { return Math.pow(p, n); }

/** Real n at which p^n = 0.5: ln 0.5 / ln p. Infinity when p = 1, 0 when p = 0. */
export function halfLife(p) {
  if (p >= 1) return Infinity;
  if (p <= 0) return 0;
  return Math.log(0.5) / Math.log(p);
}

/** Smallest whole n with p^n < 0.5 (Infinity when p = 1). */
export function firstBelowHalf(p) {
  if (p >= 1) return Infinity;
  if (p < 0.5) return 1;
  let n = Math.max(1, Math.floor(halfLife(p)));
  while (n > 1 && Math.pow(p, n - 1) < 0.5) n -= 1;
  while (Math.pow(p, n) >= 0.5) n += 1;
  return n;
}

/** sum_{j=0}^{k-1} (1-x)^j = (1-(1-x)^k)/x, and k when x = 0. Expected attempts when each attempt stops the loop with probability x. */
export function geomSum(x, k) { return x <= 0 ? k : (1 - Math.pow(1 - x, k)) / x; }

/** Per-attempt probabilities on a solvable task: c accept and correct, w accept and wrong, h any accept. */
export function attempt(p, a, b) {
  const c = p * (1 - b), w = (1 - p) * a;
  return { c, w, h: c + w };
}

/**
 * The capped retry loop over a mix of tasks.
 * p   P(one attempt is correct | task solvable); on an unsolvable task every attempt is wrong
 * pi  share of solvable tasks;  k  attempt cap
 * a   P(evaluator accepts | attempt wrong);  b  P(evaluator rejects | attempt correct)
 */
export function retry({ p, pi = 1, k = 1, a = 0, b = 0 }) {
  const { c, w, h } = attempt(p, a, b);
  const gS = geomSum(h, k), gU = geomSum(a, k);
  const solv = { correct: c * gS, wrong: w * gS, attempts: gS };
  const unsolv = { correct: 0, wrong: a * gU, attempts: gU };     // a * gU = 1 - (1-a)^k
  const acceptedCorrect = pi * solv.correct;
  const acceptedWrong = pi * solv.wrong + (1 - pi) * unsolv.wrong;
  const completion = acceptedCorrect + acceptedWrong;
  const attempts = pi * solv.attempts + (1 - pi) * unsolv.attempts;
  return {
    c, w, h, solv, unsolv, acceptedCorrect, acceptedWrong, completion, attempts,
    precision: completion > 0 ? acceptedCorrect / completion : NaN,
    attemptsPerCorrect: acceptedCorrect > 0 ? attempts / acceptedCorrect : Infinity,
  };
}

/** The same loop as k grows without bound. */
export function retryLimit({ p, pi = 1, a = 0, b = 0 }) {
  const { c, h } = attempt(p, a, b);
  const acceptedCorrect = h > 0 ? pi * c / h : 0;
  const completion = (h > 0 ? pi : 0) + (a > 0 ? 1 - pi : 0);
  return { completion, acceptedCorrect, precision: completion > 0 ? acceptedCorrect / completion : NaN };
}

/* ---------- view: Primer markup ---------- */

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const given = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v));
const num = (v, d, lo, hi) => (given(v) ? clamp(Number(v), lo, hi) : d);
const fx = (x, d = 3) => (Number.isFinite(x) ? x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : (x === Infinity ? 'no limit' : 'n/a'));

// Octicons 19, 16px paths (MIT)
const OCT = {
  info: '<path d="M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/>',
  dash: '<path d="M2 7.75A.75.75 0 0 1 2.75 7h10a.75.75 0 0 1 0 1.5h-10A.75.75 0 0 1 2 7.75Z"/>',
  plus: '<path d="M7.75 2a.75.75 0 0 1 .75.75V7h4.25a.75.75 0 0 1 0 1.5H8.5v4.25a.75.75 0 0 1-1.5 0V8.5H2.75a.75.75 0 0 1 0-1.5H7V2.75A.75.75 0 0 1 7.75 2Z"/>',
  graph: '<path d="M1.5 1.75V13.5h13.75a.75.75 0 0 1 0 1.5H.75a.75.75 0 0 1-.75-.75V1.75a.75.75 0 0 1 1.5 0Zm14.28 2.53-5.25 5.25a.75.75 0 0 1-1.06 0L7 7.06 4.28 9.78a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042l3.25-3.25a.75.75 0 0 1 1.06 0L10 7.94l4.72-4.72a.751.751 0 0 1 1.042.018.751.751 0 0 1 .018 1.042Z"/>',
};
const oct = (n) => `<svg class="octicon" viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">${OCT[n]}</svg>`;

const SL = {   // slider specs: [label, min, max, step, decimals]
  cp: ['Per-step success p', 0.8, 0.999, 0.001, 3],
  n: ['Steps n', 1, 200, 1, 0],
  p: ['Per-attempt success p (solvable task)', 0.05, 1, 0.01, 2],
  pi: ['Share of solvable tasks \u03c0', 0, 1, 0.05, 2],
  a: ['False accept a = P(accept | wrong)', 0, 0.5, 0.01, 2],
  b: ['False reject b = P(reject | correct)', 0, 0.5, 0.01, 2],
};
const slider = (uid, key, v) => {
  const [label, min, max, step, d] = SL[key], id = `${uid}-${key}`;
  return `<div class="form-group">
    <div class="form-group-header d-flex flex-justify-between flex-items-baseline"><label for="${id}">${label}</label><output for="${id}" class="text-mono">${fx(v, d)}</output></div>
    <div class="form-group-body"><input type="range" id="${id}" data-k="${key}" min="${min}" max="${max}" step="${step}" value="${v}">
      <div class="d-flex flex-justify-between f6 fgColor-muted text-mono" aria-hidden="true"><span>${fx(min, d)}</span><span>${fx(max, d)}</span></div></div></div>`;
};
const seg = (uid, label, items, cur) => `<div class="lab-seg"><span class="text-bold" id="${uid}-seg">${label}</span>
  <ul class="SegmentedControl" role="list" aria-labelledby="${uid}-seg">${items.map(([v, t]) => `
    <li class="SegmentedControl-item${v === cur ? ' SegmentedControl-item--selected' : ''}" role="listitem">
      <button class="Button Button--invisible Button--medium" type="button" data-seg="${v}" aria-current="${v === cur}"><span class="Button-content"><span class="Button-label">${t}</span></span></button></li>`).join('')}
  </ul></div>`;
const row = (label, value, note, strong = false) =>
  `<tr${strong ? ' class="is-key"' : ''}><th scope="row">${label}</th><td class="text-right text-mono" data-value>${value}</td><td class="fgColor-muted">${note}</td></tr>`;
const table = (label, rows) => `<div class="lk-scroll" tabindex="0" role="region" aria-label="${label}"><table class="lab-table">
  <thead><tr><th scope="col">Quantity</th><th scope="col" class="text-right">Value</th><th scope="col">Note</th></tr></thead><tbody>${rows}</tbody></table></div>`;
const legend = (items) => `<ul class="lab-legend" aria-hidden="true">${items.map(([cls, t]) => `<li><span class="lab-legend-key ${cls}"></span>${t}</li>`).join('')}</ul>`;

// plot geometry: the viewBox is as wide as the chart box in CSS pixels, so text stays at 12px
let X1 = 310, W = 320;
const X0 = 40, Y0 = 156, Y1 = 22, H = 196;
const py = (v) => Y0 - clamp(v, 0, 1) * (Y0 - Y1);
const path = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
const frame = (xl, xm, xr, xlabel, ylabel) => `<path class="chart-grid" d="M${X0} ${py(1)}H${X1}M${X0} ${py(0.75)}H${X1}M${X0} ${py(0.5)}H${X1}M${X0} ${py(0.25)}H${X1}"/>
  <path class="chart-axis" d="M${X0} ${Y0}H${X1}"/>
  ${[1, 0.75, 0.5, 0.25, 0].map((t) => `<text class="chart-tick" x="${X0 - 8}" y="${py(t) + 4}" text-anchor="end">${t.toFixed(2)}</text>`).join('')}
  <text class="chart-tick" x="${X0}" y="${Y0 + 18}" text-anchor="middle">${xl}</text>
  <text class="chart-tick" x="${(X0 + X1) / 2}" y="${Y0 + 18}" text-anchor="middle">${xm}</text>
  <text class="chart-tick" x="${X1}" y="${Y0 + 18}" text-anchor="end">${xr}</text>
  <text class="chart-label" x="${(X0 + X1) / 2}" y="${Y0 + 36}" text-anchor="middle">${xlabel}</text>
  <text class="chart-label" x="0" y="10">${ylabel}</text>`;

export default function mount(root, props, ctx) {
  props = props && typeof props === 'object' ? props : {};
  ctx = ctx || {};
  const uid = 'rel' + Math.random().toString(36).slice(2, 8);
  const a0 = num(props.a, 0, 0, 0.5), k0 = Math.round(num(props.k, 1, 1, 20));
  const pIn = given(props.p) ? Number(props.p) : 0.95;
  const st = {
    panel: props.panel === 'chain' || props.panel === 'retry' ? props.panel : (a0 === 0 && k0 <= 1 ? 'chain' : 'retry'),
    cp: pIn >= 0.8 && pIn <= 0.999 ? pIn : 0.95,
    n: Math.round(num(props.n, 20, 1, 200)),
    p: clamp(pIn, 0.05, 1), k: k0, a: a0, b: num(props.b, 0, 0, 0.5),
    pi: num(props.pi, a0 > 0 ? 0.5 : 1, 0, 1),
  };
  let reported = false;

  root.innerHTML = `<div class="lab-reliability">
    ${seg(uid, 'Model', [['chain', 'Chain'], ['retry', 'Retry']], st.panel)}
    <div data-view></div></div>`;
  const view = root.querySelector('[data-view]');

  function build() {
    const controls = st.panel === 'chain'
      ? slider(uid, 'cp', st.cp) + slider(uid, 'n', st.n)
      : `${slider(uid, 'p', st.p)}${slider(uid, 'pi', st.pi)}
        <div class="form-group"><div class="form-group-header"><span class="text-bold" id="${uid}-kl">Attempt cap k</span></div>
          <div class="form-group-body"><div class="input-group lab-stepper" role="group" aria-labelledby="${uid}-kl" data-stepper>
            <span class="input-group-button"><button class="btn" type="button" data-step="down" aria-label="Fewer attempts">${oct('dash')}</button></span>
            <output class="form-control text-mono text-center" data-kout>${st.k}</output>
            <span class="input-group-button"><button class="btn" type="button" data-step="up" aria-label="More attempts">${oct('plus')}</button></span></div></div></div>
        ${slider(uid, 'a', st.a)}${slider(uid, 'b', st.b)}`;
    view.innerHTML = `<div class="lk-cols">
        <section class="Box" aria-labelledby="${uid}-ph"><div class="Box-header"><h3 class="Box-title" id="${uid}-ph">Parameters</h3></div>
          <div class="Box-body lab-form">${controls}</div></section>
        <section class="Box" aria-labelledby="${uid}-rh"><div class="Box-header"><h3 class="Box-title" id="${uid}-rh">Results</h3></div>
          <div class="Box-body"><p class="lab-status" role="status" aria-live="polite" data-status></p><div data-out></div></div>
          <details class="Box-footer lab-working"><summary>Show the working</summary><div class="text-mono f6 mt-2" data-eq></div></details></section>
        <section class="Box lk-span-all" aria-labelledby="${uid}-ch"><div class="Box-header d-flex flex-items-center flex-justify-between flex-wrap">
          <h3 class="Box-title" id="${uid}-ch" data-chart-title></h3><span class="f6 fgColor-muted text-mono" data-chart-meta></span></div>
          <div class="Box-body" data-plot></div></section>
        <div class="flash lk-span-all">${oct('info')}<span>${st.panel === 'chain'
    ? '<strong>Our model.</strong> Steps are independent and nothing recovers: one failed step fails the run. A step has no fixed size, so p and n are not measured quantities.'
    : '<strong>Our model.</strong> Attempts on one task are independent with the same p. The evaluator has fixed rates a and b. An unsolvable task only produces wrong attempts. The loop stops at the first accept or after k attempts.'}</span></div>
      </div>`;
    render();
  }

  function sizePlot() {
    const host = view.querySelector('[data-plot]'), w = host ? host.clientWidth - 32 : 0;
    W = w > 0 ? Math.max(160, Math.round(w)) : 320; X1 = W - 12;
  }
  const svg = (label, body) => `<svg class="lab-chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${label}">${body}</svg>`;

  function renderChain() {
    const { cp: p, n } = st, v = taskSuccess(p, n), nh = halfLife(p), nb = firstBelowHalf(p);
    const xmax = [20, 50, 100, 200].find((m) => m >= n), px = (i) => X0 + (i / xmax) * (X1 - X0);
    const pts = []; for (let i = 0; i <= xmax; i += 1) pts.push([px(i), py(taskSuccess(p, i))]);
    const nhIn = nh <= xmax;
    view.querySelector('[data-status]').innerHTML = `At p = ${fx(p)} per step, a run of ${n} ${n === 1 ? 'step' : 'steps'} finishes clean with probability <strong>${fx(v, 4)}</strong>. ${v < 0.5 ? '<span class="Label Label--attention">Below 0.5</span>' : '<span class="Label Label--success">At or above 0.5</span>'}`;
    view.querySelector('[data-out]').innerHTML = table('Chain results',
      row('P(run succeeds)', fx(v, 4), `about ${fx(v * 100, 1)} of 100 runs`, true)
      + row('n where p<sup>n</sup> = 0.5', fx(nh, 1), `first whole n below 0.5: ${fx(nb, 0)}`));
    view.querySelector('[data-eq]').innerHTML = `<div>p<sup>n</sup> = ${fx(p)}<sup>${n}</sup> = ${fx(v, 4)}</div>
      <div>ln 0.5 / ln p = ${fx(Math.log(0.5), 4)} / ${fx(Math.log(p), 4)} = ${fx(nh, 2)}</div>`;
    view.querySelector('[data-chart-title]').innerHTML = 'Run success p<sup>n</sup> by number of steps';
    view.querySelector('[data-chart-meta]').textContent = `p = ${fx(p)}`;
    view.querySelector('[data-plot]').innerHTML = svg(`Run success falls from 1 at n = 0 to ${fx(taskSuccess(p, xmax), 3)} at n = ${xmax}. Current point: n = ${n}, success ${fx(v, 4)}. It crosses 0.5 at n = ${fx(nh, 1)}.`, `
        ${frame(0, xmax / 2, xmax, 'Steps n', 'P(run succeeds)')}
        <path class="chart-ref" d="M${X0} ${py(0.5)}H${X1}"/>
        ${nhIn ? `<path class="chart-ref" d="M${px(nh).toFixed(1)} ${py(0.5)}V${Y0}"/>
          <text class="chart-label" x="${Math.min(px(nh) + 6, X1 - 96).toFixed(1)}" y="${py(0.5) - 6}">0.5 at n = ${fx(nh, 1)}</text>` : ''}
        <path class="chart-line chart-line--1" d="${path(pts)}"/>
        <circle class="chart-dot chart-dot--1" cx="${px(n).toFixed(1)}" cy="${py(v).toFixed(1)}" r="4.5"/>`)
      + legend([['chart-key--1', 'Run success'], ['chart-key--dot', `Current n = ${n}`], ['chart-key--ref', `Success 0.5${nhIn ? '' : `, crossed at n = ${fx(nh, 1)} (off this axis)`}`]]);
  }

  function renderRetry() {
    const r = retry(st), lim = retryLimit(st), { p, pi, k, a, b } = st;
    const px = (i) => X0 + ((i - 1) / 19) * (X1 - X0);
    const comp = [], prec = [];
    for (let i = 1; i <= 20; i += 1) {
      const ri = retry({ ...st, k: i });
      comp.push([px(i), py(ri.completion)]);
      if (Number.isFinite(ri.precision)) prec.push([px(i), py(ri.precision)]);
    }
    const drop = retry({ ...st, k: 1 }).precision - lim.precision;
    view.querySelector('[data-kout]').textContent = k;
    view.querySelectorAll('[data-stepper] button').forEach((btn) => { btn.disabled = btn.dataset.step === 'down' ? k <= 1 : k >= 20; });
    view.querySelector('[data-status]').innerHTML = `With up to ${k} ${k === 1 ? 'attempt' : 'attempts'}, <strong>${fx(r.completion, 4)}</strong> of tasks end in an accept and <strong>${fx(r.precision, 4)}</strong> of those accepts are correct.`
      + (drop > 0.0005 ? ` Precision falls by ${fx(drop, 3)} from k = 1 to the limit. <span class="Label Label--attention">Precision falls with k</span>` : (Number.isFinite(drop) ? ' Precision does not depend on k here.' : ''));
    view.querySelector('[data-out]').innerHTML = table('Retry results',
      row('P(some accept within k)', fx(r.completion, 4), 'completion: the loop says done', true)
      + row('Precision of an accept', fx(r.precision, 4), 'P(correct | accepted)', true)
      + row('P(accepted and correct)', fx(r.acceptedCorrect, 4), `accepted and wrong: ${fx(r.acceptedWrong, 4)}`)
      + row('Expected attempts', fx(r.attempts, 2), `per correct accept: ${fx(r.attemptsPerCorrect, 2)}`)
      + row('Completion as k grows', fx(lim.completion, 4), 'limit')
      + row('Precision as k grows', fx(lim.precision, 4), 'limit'));
    view.querySelector('[data-eq]').innerHTML = `<div>c = p(1-b) = ${fx(r.c)}, w = (1-p)a = ${fx(r.w)}, h = c + w = ${fx(r.h)}</div>
        <div>solvable: P(accept, correct) = c(1-(1-h)<sup>k</sup>)/h = ${fx(r.solv.correct, 4)}</div>
        <div>solvable: P(accept, wrong) = w(1-(1-h)<sup>k</sup>)/h = ${fx(r.solv.wrong, 4)}</div>
        <div>unsolvable: P(accept) = 1-(1-a)<sup>k</sup> = ${fx(r.unsolv.wrong, 4)}</div>
        <div>precision = ${fx(pi, 2)} &times; ${fx(r.solv.correct, 4)} / (${fx(pi, 2)} &times; ${fx(r.solv.correct + r.solv.wrong, 4)} + ${fx(1 - pi, 2)} &times; ${fx(r.unsolv.wrong, 4)}) = ${fx(r.precision, 4)}</div>
        <div>attempts = ${fx(pi, 2)} &times; ${fx(r.solv.attempts, 3)} + ${fx(1 - pi, 2)} &times; ${fx(r.unsolv.attempts, 3)} = ${fx(r.attempts, 3)}</div>`;
    view.querySelector('[data-chart-title]').textContent = 'Completion and precision by attempt cap';
    view.querySelector('[data-chart-meta]').innerHTML = `p = ${fx(p, 2)}, \u03c0 = ${fx(pi, 2)}, a = ${fx(a, 2)}, b = ${fx(b, 2)}`;
    view.querySelector('[data-plot]').innerHTML = svg(`Attempt cap k from 1 to 20. Completion goes from ${fx(retry({ ...st, k: 1 }).completion, 3)} to ${fx(retry({ ...st, k: 20 }).completion, 3)}. Precision goes from ${fx(retry({ ...st, k: 1 }).precision, 3)} to ${fx(retry({ ...st, k: 20 }).precision, 3)}. At k = ${k}: completion ${fx(r.completion, 3)}, precision ${fx(r.precision, 3)}.`, `
        ${frame(1, 10, 20, 'Attempt cap k', 'Probability')}
        <path class="chart-line chart-line--1" d="${path(comp)}"/>
        ${prec.length ? `<path class="chart-line chart-line--2" d="${path(prec)}"/>` : ''}
        ${Number.isFinite(r.precision) ? `<circle class="chart-dot chart-dot--2" cx="${px(k).toFixed(1)}" cy="${py(r.precision).toFixed(1)}" r="4.5"/>` : ''}
        <circle class="chart-dot chart-dot--1" cx="${px(k).toFixed(1)}" cy="${py(r.completion).toFixed(1)}" r="4.5"/>`)
      + legend([['chart-key--1', 'Completion'], ['chart-key--2', 'Precision (dashed)'], ['chart-key--dot', `Current k = ${k}`]]);
  }

  function render() { sizePlot(); if (st.panel === 'chain') renderChain(); else renderRetry(); }
  function touched() {
    if (!reported && typeof ctx.onEvent === 'function') { reported = true; ctx.onEvent('done', { lab: 'reliability', panel: st.panel }); }
  }

  function onInput(e) {
    const t = e.target;
    if (!t.matches('input[data-k]')) return;
    const key = t.dataset.k, [, min, max, , d] = SL[key];
    st[key] = clamp(Number(t.value), min, max);
    t.closest('.form-group').querySelector('output').textContent = fx(st[key], d);
    render(); touched();
  }
  function onClick(e) {
    const sb = e.target.closest('button[data-seg]');
    if (sb) {
      if (sb.dataset.seg === st.panel) return;
      st.panel = sb.dataset.seg;
      root.querySelectorAll('.SegmentedControl-item').forEach((li) => {
        const on = li.querySelector('button').dataset.seg === st.panel;
        li.classList.toggle('SegmentedControl-item--selected', on); li.querySelector('button').setAttribute('aria-current', String(on));
      });
      build(); return;
    }
    const btn = e.target.closest('button[data-step]');
    if (!btn || btn.disabled) return;
    st.k = clamp(st.k + (btn.dataset.step === 'up' ? 1 : -1), 1, 20);
    render(); touched();
    if (btn.disabled) btn.closest('[data-stepper]').querySelector('button:not(:disabled)').focus();
  }
  let lastW = 0;
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    const w = root.clientWidth; if (w && Math.abs(w - lastW) > 2) { lastW = w; render(); }
  }) : null;
  root.addEventListener('input', onInput);
  root.addEventListener('click', onClick);
  build();
  lastW = root.clientWidth;
  if (ro) ro.observe(root);

  return {
    destroy() {
      if (ro) ro.disconnect();
      root.removeEventListener('input', onInput);
      root.removeEventListener('click', onClick);
      root.innerHTML = '';
    },
  };
}
