// Lab: evalstats. How sure a pass rate is, whether two agents differ, and what repeating a task does.
// Formulas are standard binomial results; the draws are simulated from a seeded generator, not measured.
export const title = 'Eval statistics';

/* ---------- pure model functions (tested in _build/test-lab-evalstats.mjs) ---------- */

export const Z95 = 1.96;      // two-sided alpha = 0.05
export const Z80 = 0.8416;    // power 0.8

/** Seeded generator (mulberry32). rng(seed) returns a function giving uniform numbers in [0, 1). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Passes in n Bernoulli(p) trials, using `next` as the uniform source. */
export function drawPasses(next, n, p) { let x = 0; for (let i = 0; i < n; i += 1) if (next() < p) x += 1; return x; }

/** Binomial standard error sqrt(p(1-p)/n). */
export function se(p, n) { return Math.sqrt((p * (1 - p)) / n); }

/** Wald interval p-hat +/- z SE(p-hat). lo and hi are raw; cl and ch are clipped to [0, 1]. */
export function wald(x, n, z = Z95) {
  const ph = x / n, s = se(ph, n), lo = ph - z * s, hi = ph + z * s;
  return { phat: ph, se: s, lo, hi, cl: Math.max(0, lo), ch: Math.min(1, hi), clipped: lo < 0 || hi > 1 };
}
/** Wilson score interval. */
export function wilson(x, n, z = Z95) {
  const ph = x / n, z2 = z * z, den = 1 + z2 / n;
  const mid = (ph + z2 / (2 * n)) / den, half = (z * Math.sqrt((ph * (1 - ph)) / n + z2 / (4 * n * n))) / den;
  return { lo: Math.max(0, mid - half), hi: Math.min(1, mid + half), mid };
}
/** Zero events in n trials: 95% one-sided upper bound on the event rate. Rule of three, and the exact value. */
export function ruleOfThree(n) { return 3 / n; }
export function exactZeroBound(n) { return 1 - Math.pow(0.05, 1 / n); }

/** SE of pA - pB, two independent samples of n tasks each. */
export function unpairedSE(pA, pB, n) { return Math.sqrt((pA * (1 - pA)) / n + (pB * (1 - pB)) / n); }
/** SE of pA - pB when both agents run the same n tasks and per-task outcomes correlate at rho. */
export function pairedSE(pA, pB, n, rho) {
  const vA = pA * (1 - pA), vB = pB * (1 - pB);
  return Math.sqrt(Math.max(0, vA + vB - 2 * rho * Math.sqrt(vA * vB)) / n);
}
/** Range of rho two Bernoulli outcomes with these pass rates can have (from 0 <= P(both pass) <= min(pA, pB)). */
export function rhoBounds(pA, pB) {
  const sd = Math.sqrt(pA * (1 - pA) * pB * (1 - pB));
  if (sd === 0) return { lo: 0, hi: 0 };
  return { lo: (Math.max(0, pA + pB - 1) - pA * pB) / sd, hi: (Math.min(pA, pB) - pA * pB) / sd };
}
/** Tasks per arm to detect pA vs pB, two-sided alpha 0.05, power 0.8, unpaired. Not rounded. */
export function nPerArm(pA, pB) {
  return ((Z95 + Z80) ** 2 * (pA * (1 - pA) + pB * (1 - pB))) / (pA - pB) ** 2;
}
/** Tasks for the same test when both agents run the same tasks with outcome correlation rho. Not rounded. */
export function nPaired(pA, pB, rho) {
  const vA = pA * (1 - pA), vB = pB * (1 - pB);
  return ((Z95 + Z80) ** 2 * (vA + vB - 2 * rho * Math.sqrt(vA * vB))) / (pA - pB) ** 2;
}

/** Share m of easy tasks (per-trial success ph), the rest hard (pl). */
export function mixMean(m, ph, pl) { return m * ph + (1 - m) * pl; }
/** pass^k: P(all k trials of a random task pass). */
export function passPowK(m, ph, pl, k) { return m * ph ** k + (1 - m) * pl ** k; }
/** pass@k: P(at least one of k trials of a random task passes). */
export function passAtK(m, ph, pl, k) { return 1 - (m * (1 - ph) ** k + (1 - m) * (1 - pl) ** k); }

/* ---------- view: Primer markup ---------- */

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const given = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v));
const num = (v, d, lo, hi) => (given(v) ? clamp(Number(v), lo, hi) : d);
const fx = (x, d = 3) => (Number.isFinite(x) ? x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : 'n/a');

// Octicons 19, 16px paths (MIT)
const OCT = {
  info: '<path d="M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/>',
  dash: '<path d="M2 7.75A.75.75 0 0 1 2.75 7h10a.75.75 0 0 1 0 1.5h-10A.75.75 0 0 1 2 7.75Z"/>',
  plus: '<path d="M7.75 2a.75.75 0 0 1 .75.75V7h4.25a.75.75 0 0 1 0 1.5H8.5v4.25a.75.75 0 0 1-1.5 0V8.5H2.75a.75.75 0 0 1 0-1.5H7V2.75A.75.75 0 0 1 7.75 2Z"/>',
  alert: '<path d="M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z"/>',
  graph: '<path d="M1.5 1.75V13.5h13.75a.75.75 0 0 1 0 1.5H.75a.75.75 0 0 1-.75-.75V1.75a.75.75 0 0 1 1.5 0Zm14.28 2.53-5.25 5.25a.75.75 0 0 1-1.06 0L7 7.06 4.28 9.78a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042l3.25-3.25a.75.75 0 0 1 1.06 0L10 7.94l4.72-4.72a.751.751 0 0 1 1.042.018.751.751 0 0 1 .018 1.042Z"/>',
};
const oct = (n) => `<svg class="octicon" viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">${OCT[n]}</svg>`;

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

const whole = (x) => (Number.isFinite(x) ? Math.ceil(x - 1e-9).toLocaleString('en-US') : 'n/a');

const SL = {   // slider specs: [label, min, max, step, decimals]
  p: ['True pass rate p used by Draw', 0.05, 0.95, 0.01, 2],
  pA: ['Agent A pass rate', 0.05, 0.95, 0.001, 3],
  pB: ['Agent B pass rate', 0.05, 0.95, 0.001, 3],
  cn: ['Tasks n', 10, 500, 1, 0],
  rho: ['Correlation \u03c1 of per-task outcomes', 0, 0.95, 0.05, 2],
  m: ['Share of easy tasks m', 0, 1, 0.05, 2],
  ph: ['Easy task, per-trial success', 0.5, 1, 0.01, 2],
  pl: ['Hard task, per-trial success', 0, 0.9, 0.01, 2],
};
const STEP = { x: [0, 500], n: [1, 500], k: [1, 20] };
const slider = (uid, key, v) => {
  const [label, min, max, step, d] = SL[key], id = `${uid}-${key}`;
  return `<div class="form-group">
    <div class="form-group-header d-flex flex-justify-between flex-items-baseline"><label for="${id}">${label}</label><output for="${id}" class="text-mono">${fx(v, d)}</output></div>
    <div class="form-group-body"><input type="range" id="${id}" data-k="${key}" min="${min}" max="${max}" step="${step}" value="${v}">
      <div class="d-flex flex-justify-between f6 fgColor-muted text-mono" aria-hidden="true"><span>${fx(min, d)}</span><span>${fx(max, d)}</span></div></div></div>`;
};
const stepper = (uid, key, label, v, what) => `<div class="form-group"><div class="form-group-header"><span class="text-bold" id="${uid}-${key}">${label}</span></div>
  <div class="form-group-body"><div class="input-group lab-stepper" role="group" aria-labelledby="${uid}-${key}" data-stepper data-k="${key}">
    <span class="input-group-button"><button class="btn" type="button" data-step="down" aria-label="Fewer ${what}">${oct('dash')}</button></span>
    <output class="form-control text-mono text-center">${v}</output>
    <span class="input-group-button"><button class="btn" type="button" data-step="up" aria-label="More ${what}">${oct('plus')}</button></span></div></div></div>`;
const path = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
// horizontal interval bar from value lo to hi at height y, on a scale mapped by sx
const hbar = (sx, lo, hi, y) => `M${sx(lo).toFixed(1)} ${y - 4}V${y + 4}M${sx(lo).toFixed(1)} ${y}H${sx(hi).toFixed(1)}M${sx(hi).toFixed(1)} ${y - 4}V${y + 4}`;
const yTicks = (X0, X1, sy) => `<path class="chart-grid" d="${[1, 0.75, 0.5, 0.25].map((t) => `M${X0} ${sy(t).toFixed(1)}H${X1}`).join('')}"/>
  <path class="chart-axis" d="M${X0} ${sy(0).toFixed(1)}H${X1}"/>
  ${[1, 0.75, 0.5, 0.25, 0].map((t) => `<text class="chart-tick" x="${X0 - 8}" y="${(sy(t) + 4).toFixed(1)}" text-anchor="end">${t.toFixed(2)}</text>`).join('')}`;

export default function mount(root, props, ctx) {
  props = props && typeof props === 'object' ? props : {};
  ctx = ctx || {};
  const uid = 'evs' + Math.random().toString(36).slice(2, 8);
  const p0 = num(props.p, 0.7, 0.05, 0.95), n0 = Math.round(num(props.n, 20, 1, 500));
  const pA0 = num(props.pA, p0, 0.05, 0.95), ph0 = Math.min(0.99, p0 + 0.25);
  const st = {
    view: ['interval', 'compare', 'repeat'].includes(props.mode) ? props.mode : 'interval',
    p: p0, n: n0, x: Math.round(num(props.x, Math.round(p0 * n0), 0, n0)),
    pA: pA0, pB: num(props.pB, clamp(pA0 + 0.05, 0.05, 0.95), 0.05, 0.95), cn: clamp(n0, 10, 500), rho: num(props.rho, 0.5, 0, 0.95),
    m: num(props.m, 0.5, 0, 1), ph: num(props.ph, ph0, 0.5, 1), pl: num(props.pl, clamp(2 * p0 - ph0, 0, 0.9), 0, 0.9), k: Math.round(num(props.k, 5, 1, 20)),
  };
  const seed = Math.round(num(props.seed, 20261217, 0, 4294967295));
  let next = rng(seed), draws = [], drawn = 0, reported = false, hold = null;

  root.innerHTML = `<div class="lab-evalstats">
    ${seg(uid, 'View', [['interval', 'Interval'], ['compare', 'Compare'], ['repeat', 'Repeat']], st.view)}
    <div data-view></div></div>`;
  const view = root.querySelector('[data-view]');
  const $ = (sel) => view.querySelector(sel);
  const NOTE = {
    interval: '<strong>Estimand.</strong> Both intervals treat the n tasks as independent draws from a population of tasks with pass rate p. If the claim is only about these n tasks, the remaining uncertainty is run-to-run noise, which is smaller. Draws are simulated from a seeded generator: Reset replays the same sequence.',
    compare: '<strong>Estimand.</strong> Choose one: these tasks fixed, or a population of tasks. The SEs here are for a population of tasks, with the n tasks an independent sample from it. With the tasks fixed, only run-to-run noise remains and these SEs overstate it. Pairing means both agents run the same tasks.',
    repeat: '<strong>Our model.</strong> Two kinds of task. Trials of one task are independent given its kind. The dashed figures use only the average p, as if every task had the same success rate. The gap is the effect of mixing tasks of different difficulty.',
  };

  function build() {
    const controls = {
      interval: `${stepper(uid, 'x', 'Passes x', st.x, 'passes')}${stepper(uid, 'n', 'Tasks n', st.n, 'tasks')}${slider(uid, 'p', st.p)}`,
      compare: `${slider(uid, 'pA', st.pA)}${slider(uid, 'pB', st.pB)}${slider(uid, 'cn', st.cn)}${slider(uid, 'rho', st.rho)}`,
      repeat: `${slider(uid, 'm', st.m)}${slider(uid, 'ph', st.ph)}${slider(uid, 'pl', st.pl)}${stepper(uid, 'k', 'Trials per task k', st.k, 'trials')}`,
    }[st.view];
    const actions = {
      interval: '<button class="btn btn-primary" type="button" data-act="draw">Draw</button><button class="btn btn-invisible" type="button" data-act="clear">Clear draws</button>',
      compare: '<span class="f6 fgColor-muted">Presets</span><button class="btn btn-sm" type="button" data-act="pre1">0.70 vs 0.75</button><button class="btn btn-sm" type="button" data-act="pre2">0.673 vs 0.658, n = 66</button>',
      repeat: '',
    }[st.view];
    view.innerHTML = `<div class="lk-cols">
        <section class="Box" aria-labelledby="${uid}-ph"><div class="Box-header"><h3 class="Box-title" id="${uid}-ph">Parameters</h3></div>
          <div class="Box-body lab-form">${controls}</div>
          ${actions ? `<div class="Box-footer lab-actions">${actions}</div>` : ''}</section>
        <section class="Box" aria-labelledby="${uid}-rh"><div class="Box-header"><h3 class="Box-title" id="${uid}-rh">Results</h3></div>
          <div class="Box-body"><p class="lab-status" role="status" aria-live="polite" data-status></p><div data-out></div></div>
          <details class="Box-footer lab-working"><summary>Show the working</summary><div class="text-mono f6 mt-2" data-eq></div></details></section>
        <section class="Box lk-span-all" aria-labelledby="${uid}-ch"><div class="Box-header d-flex flex-items-center flex-justify-between flex-wrap">
          <h3 class="Box-title" id="${uid}-ch" data-chart-title></h3><span class="f6 fgColor-muted" data-chart-meta></span></div>
          <div class="Box-body" data-plot></div></section>
        <div class="flash lk-span-all">${oct('info')}<span>${NOTE[st.view]}</span></div>
      </div>`;
    render();
  }

  let W = 320;
  function sizePlot() {
    const host = view.querySelector('[data-plot]'), w = host ? host.clientWidth - 32 : 0;
    W = w > 0 ? Math.max(160, Math.round(w)) : 320;
  }
  const svg = (w, h, label, body) => `<svg class="lab-chart" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${label}">${body}</svg>`;
  const tableHead = (cols) => `<thead><tr>${cols.map((c, i) => `<th scope="col"${i ? ' class="text-right"' : ''}>${c}</th>`).join('')}</tr></thead>`;

  function renderInterval() {
    const { x, n, p } = st, w = wald(x, n), wi = wilson(x, n), edge = x === 0 || x === n;
    const SW = Math.min(W, 420), sx = (v) => 16 + clamp(v, 0, 1) * (SW - 32);
    const cov = (iv) => draws.filter((d) => iv(d).lo <= d.p && d.p <= iv(d).hi).length;
    const covW = cov((d) => wilson(d.x, d.n)), covA = cov((d) => wald(d.x, d.n));
    $('[data-status]').innerHTML = (drawn ? `Draw ${drawn}: ${x} of ${n} passed at true p = ${fx(p, 2)}. ` : `${x} of ${n} passed. `)
      + `Wilson 95% interval <strong>${fx(wi.lo, 3)} to ${fx(wi.hi, 3)}</strong>.`
      + (draws.length ? ` Over the last ${draws.length} ${draws.length === 1 ? 'draw' : 'draws'}, Wilson covered p ${covW} times and Wald ${covA} times.` : ' Press Draw to sample n tasks at the true p.');
    $('[data-out]').innerHTML = table('Estimate',
      row('Estimate p&#770; = x / n', fx(w.phat, 4), `${x} of ${n}`, true)
      + row('SE = &radic;(p&#770;(1 &minus; p&#770;) / n)', fx(w.se, 4), `&radic;(${fx(w.phat, 3)} &times; ${fx(1 - w.phat, 3)} / ${n})`))
      + `<h4 class="f5 mt-3 mb-2">95% intervals (z = 1.96)</h4>
      <div class="lk-scroll" tabindex="0" role="region" aria-label="Wald and Wilson intervals"><table class="lab-table">${tableHead(['Method', 'Lower', 'Upper', 'Width'])}
        <tbody><tr><th scope="row">Wald</th><td class="text-right text-mono">${fx(w.cl, 4)}</td><td class="text-right text-mono">${fx(w.ch, 4)}</td><td class="text-right text-mono">${fx(w.ch - w.cl, 4)}</td></tr>
        <tr class="is-key"><th scope="row">Wilson</th><td class="text-right text-mono">${fx(wi.lo, 4)}</td><td class="text-right text-mono">${fx(wi.hi, 4)}</td><td class="text-right text-mono">${fx(wi.hi - wi.lo, 4)}</td></tr></tbody></table></div>
      <div class="mt-3">${svg(SW, 70, `Wald interval ${fx(w.cl, 3)} to ${fx(w.ch, 3)} and Wilson interval ${fx(wi.lo, 3)} to ${fx(wi.hi, 3)} on a scale from 0 to 1.`, `
        <path class="chart-axis" d="M16 48H${SW - 16}"/><path class="chart-grid" d="M16 4V48M${sx(0.5).toFixed(1)} 4V48M${SW - 16} 4V48"/>
        <text class="chart-tick" x="16" y="64" text-anchor="middle">0</text><text class="chart-tick" x="${sx(0.5).toFixed(1)}" y="64" text-anchor="middle">0.5</text><text class="chart-tick" x="${SW - 16}" y="64" text-anchor="middle">1</text>
        <path class="chart-line chart-line--2 chart-whisker" d="${hbar(sx, w.cl, w.ch, 14)}"/><circle class="chart-dot chart-dot--fill2" cx="${sx(w.phat).toFixed(1)}" cy="14" r="4"/>
        <path class="chart-line chart-line--1" d="${hbar(sx, wi.lo, wi.hi, 32)}"/><circle class="chart-dot chart-dot--1" cx="${sx(wi.mid).toFixed(1)}" cy="32" r="4"/>`)}</div>
      ${legend([['chart-key--2 is-solid', 'Wald, centred on p&#770; (upper)'], ['chart-key--1', `Wilson, centred on ${fx(wi.mid, 3)} (lower)`]])}
      ${w.clipped ? `<div class="flash flash-warn mt-3">${oct('alert')}<span><strong>Wald leaves [0, 1].</strong> Unclipped it is ${fx(w.lo, 4)} to ${fx(w.hi, 4)}. The table shows it clipped.</span></div>` : ''}
      ${edge ? `<div class="flash mt-3">${oct('info')}<span><strong>Rule of three.</strong> ${x === 0 ? 'No passes' : 'No failures'} in ${n} tasks. The 95% one-sided upper bound on the ${x === 0 ? 'pass' : 'failure'} rate is about 3 / n = ${fx(ruleOfThree(n), 3)}. Exact: 1 &minus; 0.05<sup>1/n</sup> = ${fx(exactZeroBound(n), 4)}. The Wald interval has zero width here.</span></div>` : ''}`;
    $('[data-eq]').innerHTML = `<div>Wald: p&#770; &plusmn; 1.96 SE = ${fx(w.phat, 4)} &plusmn; ${fx(Z95 * w.se, 4)}</div>
        <div>Wilson: (p&#770; + z<sup>2</sup>/2n &plusmn; z&radic;(p&#770;(1-p&#770;)/n + z<sup>2</sup>/4n<sup>2</sup>)) / (1 + z<sup>2</sup>/n)</div>`;
    const X0 = 40, X1 = W - 12, sy = (v) => 140 - clamp(v, 0, 1) * 118, bx = (i) => X0 + 10 + i * ((X1 - X0 - 20) / 19);
    $('[data-chart-title]').textContent = `Wilson intervals of the last ${draws.length || 20} draws`;
    $('[data-chart-meta]').textContent = draws.length ? `Wilson covers p in ${covW} of ${draws.length}, Wald in ${covA} of ${draws.length}` : 'No draws yet';
    $('[data-plot]').innerHTML = svg(W, 180, draws.length ? `Wilson intervals of the last ${draws.length} draws. ${covW} contain the true pass rate, ${draws.length - covW} miss it.` : 'No draws yet.', `
        ${yTicks(X0, X1, sy)}
        <text class="chart-label" x="0" y="10">Pass rate</text>
        <text class="chart-label" x="${(X0 + X1) / 2}" y="172" text-anchor="middle">Draws, oldest to newest</text>
        ${draws.length ? `<path class="chart-ref" d="M${X0} ${sy(draws[draws.length - 1].p).toFixed(1)}H${X1}"/>` : `<path class="chart-ref" d="M${X0} ${sy(p).toFixed(1)}H${X1}"/>`}
        ${draws.map((d, i) => {
    const iv = wilson(d.x, d.n), hit = iv.lo <= d.p && d.p <= iv.hi, X = bx(i).toFixed(1), last = i === draws.length - 1;
    return `<path class="${hit ? 'chart-whisker' : 'chart-whisker chart-miss'}" d="M${X} ${sy(iv.lo).toFixed(1)}V${sy(iv.hi).toFixed(1)}"/><circle class="chart-dot ${last ? 'chart-dot--1' : hit ? 'chart-dot--fill1' : 'chart-dot--miss'}" cx="${X}" cy="${sy(d.x / d.n).toFixed(1)}" r="${last ? 4.5 : 3}"/>`;
  }).join('')}`)
      + legend([['chart-key--1', 'Interval that contains p'], ['chart-key--miss', 'Interval that misses p (open dot)'], ['chart-key--dot', 'Newest draw'], ['chart-key--ref', 'True p']]);
  }

  function renderCompare() {
    const { pA, pB, cn: n } = st, rb = rhoBounds(pA, pB), rho = clamp(st.rho, Math.max(0, rb.lo), Math.max(0, rb.hi));
    const d = pA - pB, su = unpairedSE(pA, pB, n), sp = pairedSE(pA, pB, n, rho), zu = d / su, zp = sp > 0 ? d / sp : NaN;
    const nu = d === 0 ? NaN : nPerArm(pA, pB), np = d === 0 ? NaN : nPaired(pA, pB, rho);
    const vA = pA * (1 - pA), vB = pB * (1 - pB), clears = (z) => Math.abs(z) >= Z95;
    const lab = (z) => (clears(z) ? '<span class="Label Label--success">Clears 1.96</span>' : '<span class="Label">Below 1.96</span>');
    const half = Math.max(Math.abs(d) + Z95 * su, 0.02) * 1.15, SW = Math.min(W, 420), mid = SW / 2, sx = (v) => mid + (clamp(v, -half, half) / half) * (mid - 16);
    $('[data-status]').innerHTML = `A gap of <strong>${fx(d, 3)}</strong> on ${n} tasks: z = <strong>${fx(zu, 2)}</strong> unpaired, <strong>${fx(zp, 2)}</strong> paired at \u03c1 = ${fx(rho, 2)}. `
      + (Number.isFinite(nu) ? `Detecting it unpaired takes about <strong>${whole(nu)}</strong> tasks per arm.` : 'There is no gap to detect.');
    $('[data-out]').innerHTML = table('Difference',
      row('Difference p<sub>A</sub> &minus; p<sub>B</sub>', fx(d, 3), `${fx(pA, 3)} &minus; ${fx(pB, 3)}`, true)
      + row('Tasks per arm to detect it', whole(nu), 'unpaired, &alpha; = 0.05 two-sided, power 0.8'))
      + `<h4 class="f5 mt-3 mb-2">Two designs, n = ${n}, \u03c1 = ${fx(rho, 2)}</h4>
      <div class="lk-scroll" tabindex="0" role="region" aria-label="Unpaired and paired designs"><table class="lab-table">${tableHead(['Design', 'SE', 'z', 'n needed', '|z| vs 1.96'])}
        <tbody><tr><th scope="row">Unpaired</th><td class="text-right text-mono">${fx(su, 4)}</td><td class="text-right text-mono">${fx(zu, 2)}</td><td class="text-right text-mono">${whole(nu)}</td><td class="text-right">${lab(zu)}</td></tr>
        <tr class="is-key"><th scope="row">Paired</th><td class="text-right text-mono">${fx(sp, 4)}</td><td class="text-right text-mono">${fx(zp, 2)}</td><td class="text-right text-mono">${whole(np)}</td><td class="text-right">${lab(zp)}</td></tr></tbody></table></div>
      <p class="note">"n needed" is per arm when unpaired, and shared tasks when paired.${rho !== st.rho ? ` These pass rates allow \u03c1 up to ${fx(rb.hi, 2)}, so ${fx(rho, 2)} is used.` : ''}</p>`;
    $('[data-eq]').innerHTML = `<div>v = p(1-p): v<sub>A</sub> = ${fx(vA, 4)}, v<sub>B</sub> = ${fx(vB, 4)}</div>
        <div>unpaired SE = &radic;((v<sub>A</sub> + v<sub>B</sub>) / n) = &radic;(${fx(vA + vB, 4)} / ${n}) = ${fx(su, 4)}</div>
        <div>paired SE = &radic;((v<sub>A</sub> + v<sub>B</sub> - 2&rho;&radic;(v<sub>A</sub>v<sub>B</sub>)) / n) = &radic;(${fx(vA + vB - 2 * rho * Math.sqrt(vA * vB), 4)} / ${n}) = ${fx(sp, 4)}</div>
        <div>n per arm = (1.96 + 0.8416)<sup>2</sup> (v<sub>A</sub> + v<sub>B</sub>) / (p<sub>A</sub> - p<sub>B</sub>)<sup>2</sup> = ${fx((Z95 + Z80) ** 2, 4)} &times; ${fx(vA + vB, 4)} / ${fx(d * d, 6)} = ${Number.isFinite(nu) ? fx(nu, 1) : 'n/a'}</div>`;
    $('[data-chart-title]').textContent = 'Difference with \u00b1 1.96 SE';
    $('[data-chart-meta]').textContent = 'An interval that crosses 0 does not separate the agents';
    $('[data-plot]').innerHTML = svg(SW, 92, `Difference ${fx(d, 3)}. Unpaired 95% interval ${fx(d - Z95 * su, 3)} to ${fx(d + Z95 * su, 3)}. Paired 95% interval ${fx(d - Z95 * sp, 3)} to ${fx(d + Z95 * sp, 3)}.`, `
        <path class="chart-axis" d="M16 58H${SW - 16}"/><path class="chart-ref" d="M${mid} 4V58"/>
        <text class="chart-tick" x="16" y="74" text-anchor="start">${fx(-half, 2)}</text><text class="chart-tick" x="${mid}" y="74" text-anchor="middle">0</text><text class="chart-tick" x="${SW - 16}" y="74" text-anchor="end">${fx(half, 2)}</text>
        <text class="chart-label" x="${mid}" y="90" text-anchor="middle">p<tspan baseline-shift="sub" font-size="9">A</tspan> &minus; p<tspan baseline-shift="sub" font-size="9">B</tspan></text>
        <path class="chart-line chart-line--2 chart-whisker" d="${hbar(sx, d - Z95 * su, d + Z95 * su, 18)}"/><circle class="chart-dot chart-dot--fill2" cx="${sx(d).toFixed(1)}" cy="18" r="4"/>
        <path class="chart-line chart-line--1" d="${hbar(sx, d - Z95 * sp, d + Z95 * sp, 38)}"/><circle class="chart-dot chart-dot--1" cx="${sx(d).toFixed(1)}" cy="38" r="4"/>`)
      + legend([['chart-key--2 is-solid', 'Unpaired (upper)'], ['chart-key--1', `Paired at \u03c1 = ${fx(rho, 2)} (lower)`], ['chart-key--ref', 'Zero difference']]);
  }

  function renderRepeat() {
    const { m, ph, pl, k } = st, p = mixMean(m, ph, pl);
    const pow = passPowK(m, ph, pl, k), at = passAtK(m, ph, pl, k), npow = p ** k, nat = 1 - (1 - p) ** k;
    const X0 = 40, X1 = W - 12, px = (i) => X0 + ((i - 1) / 19) * (X1 - X0), py = (v) => 156 - clamp(v, 0, 1) * 134;
    const S = [[], [], [], []];
    for (let i = 1; i <= 20; i += 1) [passPowK(m, ph, pl, i), mixMean(m, ph, pl) ** i, passAtK(m, ph, pl, i), 1 - (1 - p) ** i].forEach((v, j) => S[j].push([px(i), py(v)]));
    $('[data-status]').innerHTML = `Average per-trial success ${fx(p, 3)}. With ${k} ${k === 1 ? 'trial' : 'trials'} per task, pass^k is <strong>${fx(pow, 4)}</strong> where the average alone predicts ${fx(npow, 4)}, and pass@k is <strong>${fx(at, 4)}</strong> where it predicts ${fx(nat, 4)}.`;
    $('[data-out]').innerHTML = table('Repeat results',
      row('pass^k, all k trials pass', fx(pow, 4), 'this mix of tasks', true)
      + row('From the average: p<sup>k</sup>', fx(npow, 4), `mixing adds ${fx(pow - npow, 4)}`)
      + row('pass@k, at least one passes', fx(at, 4), 'this mix of tasks', true)
      + row('From the average: 1 &minus; (1 &minus; p)<sup>k</sup>', fx(nat, 4), `mixing removes ${fx(nat - at, 4)}`));
    $('[data-eq]').innerHTML = `<div>p = m p<sub>easy</sub> + (1-m) p<sub>hard</sub> = ${fx(m, 2)} &times; ${fx(ph, 2)} + ${fx(1 - m, 2)} &times; ${fx(pl, 2)} = ${fx(p, 4)}</div>
        <div>pass^k = m p<sub>easy</sub><sup>k</sup> + (1-m) p<sub>hard</sub><sup>k</sup> = ${fx(m, 2)} &times; ${fx(ph ** k, 4)} + ${fx(1 - m, 2)} &times; ${fx(pl ** k, 4)} = ${fx(pow, 4)}</div>
        <div>pass@k = 1 - (m(1-p<sub>easy</sub>)<sup>k</sup> + (1-m)(1-p<sub>hard</sub>)<sup>k</sup>) = 1 - (${fx(m * (1 - ph) ** k, 4)} + ${fx((1 - m) * (1 - pl) ** k, 4)}) = ${fx(at, 4)}</div>
        <div>from the average: p<sup>k</sup> = ${fx(p, 3)}<sup>${k}</sup> = ${fx(npow, 4)}, 1-(1-p)<sup>k</sup> = ${fx(nat, 4)}</div>`;
    $('[data-chart-title]').textContent = 'pass@k and pass^k by trials per task';
    $('[data-chart-meta]').innerHTML = `m = ${fx(m, 2)}, p<sub>easy</sub> = ${fx(ph, 2)}, p<sub>hard</sub> = ${fx(pl, 2)}`;
    $('[data-plot]').innerHTML = svg(W, 196, `Trials k from 1 to 20. pass^k on this mix falls from ${fx(passPowK(m, ph, pl, 1), 3)} to ${fx(passPowK(m, ph, pl, 20), 3)}; the average alone predicts ${fx(p ** 20, 3)} at k = 20. pass@k rises from ${fx(passAtK(m, ph, pl, 1), 3)} to ${fx(passAtK(m, ph, pl, 20), 3)}; the average alone predicts ${fx(1 - (1 - p) ** 20, 3)}.`, `
        ${yTicks(X0, X1, py)}
        <text class="chart-label" x="0" y="10">Probability</text>
        <text class="chart-tick" x="${X0}" y="174" text-anchor="middle">1</text><text class="chart-tick" x="${px(10).toFixed(1)}" y="174" text-anchor="middle">10</text><text class="chart-tick" x="${X1}" y="174" text-anchor="end">20</text>
        <text class="chart-label" x="${(X0 + X1) / 2}" y="192" text-anchor="middle">Trials per task k</text>
        <path class="chart-line chart-line--3" d="${path(S[1])}"/><path class="chart-line chart-line--3" d="${path(S[3])}"/>
        <path class="chart-line chart-line--2" d="${path(S[2])}"/><path class="chart-line chart-line--1" d="${path(S[0])}"/>
        <circle class="chart-dot chart-dot--2" cx="${px(k).toFixed(1)}" cy="${py(at).toFixed(1)}" r="4.5"/><circle class="chart-dot chart-dot--1" cx="${px(k).toFixed(1)}" cy="${py(pow).toFixed(1)}" r="4.5"/>`)
      + legend([['chart-key--1', 'pass^k on this mix'], ['chart-key--2', 'pass@k on this mix (dashed)'], ['chart-key--3', 'From the average p alone (dotted)'], ['chart-key--dot', `Current k = ${k}`]]);
  }

  function render() {
    sizePlot();
    ({ interval: renderInterval, compare: renderCompare, repeat: renderRepeat })[st.view]();
    view.querySelectorAll('[data-stepper]').forEach((box) => {
      const key = box.dataset.k, hi = key === 'x' ? st.n : STEP[key][1];
      box.querySelector('output').textContent = st[key];
      box.querySelector('[data-step="down"]').disabled = st[key] <= STEP[key][0];
      box.querySelector('[data-step="up"]').disabled = st[key] >= hi;
    });
    view.querySelectorAll('input[data-k]').forEach((inp) => {
      const key = inp.dataset.k;
      if (Number(inp.value) !== st[key]) inp.value = st[key];
      inp.closest('.form-group').querySelector('output').textContent = fx(st[key], SL[key][4]);
    });
  }
  function touched() {
    if (!reported && typeof ctx.onEvent === 'function') { reported = true; ctx.onEvent('done', { lab: 'evalstats', view: st.view }); }
  }
  const clearDraws = () => { draws = []; drawn = 0; next = rng(seed); };

  function bump(key, dir) {
    const hi = key === 'x' ? st.n : STEP[key][1], was = st[key];
    st[key] = clamp(st[key] + dir, STEP[key][0], hi);
    if (key === 'n') { st.x = Math.min(st.x, st.n); clearDraws(); }
    if (key === 'x') drawn = 0;                      // x entered by hand is no longer the last draw
    return st[key] !== was;
  }
  function stopHold() { if (hold) { clearTimeout(hold.t); clearInterval(hold.i); clearTimeout(hold.end); hold = null; } }
  function endHold() {                               // pointer released: stop stepping, let the click that follows see hold.fired
    if (!hold) return;
    clearTimeout(hold.t); clearInterval(hold.i);
    const h = hold; h.end = setTimeout(() => { if (hold === h) hold = null; }, 60);
  }
  function onInput(e) {
    const t = e.target;
    if (!t.matches('input[data-k]')) return;
    const key = t.dataset.k;
    st[key] = clamp(Number(t.value), SL[key][1], SL[key][2]);
    if (key === 'p') clearDraws();
    render(); touched();
  }
  function onClick(e) {
    const sb = e.target.closest('button[data-seg]');
    if (sb) {
      if (sb.dataset.seg === st.view) return;
      st.view = sb.dataset.seg;
      root.querySelectorAll('.SegmentedControl-item').forEach((li) => {
        const on = li.querySelector('button').dataset.seg === st.view;
        li.classList.toggle('SegmentedControl-item--selected', on); li.querySelector('button').setAttribute('aria-current', String(on));
      });
      build(); return;
    }
    const step = e.target.closest('button[data-step]'), act = e.target.closest('button[data-act]');
    if (step && !step.disabled) {
      const box = step.closest('[data-stepper]');
      if (!hold || !hold.fired) bump(box.dataset.k, step.dataset.step === 'up' ? 1 : -1);
      stopHold(); render(); touched();
      if (step.disabled) box.querySelector('button:not(:disabled)').focus();
    } else if (act) {
      const a = act.dataset.act;
      if (a === 'draw') {
        st.x = drawPasses(next, st.n, st.p); drawn += 1;
        draws.push({ x: st.x, n: st.n, p: st.p }); if (draws.length > 20) draws.shift();
      } else if (a === 'clear') clearDraws();
      else if (a === 'pre1') Object.assign(st, { pA: 0.7, pB: 0.75 });
      else if (a === 'pre2') Object.assign(st, { pA: 0.673, pB: 0.658, cn: 66 });
      render(); touched();
    }
  }
  function onDown(e) {                               // press and hold a stepper to keep stepping
    const step = e.target.closest('button[data-step]');
    stopHold();
    if (!step || step.disabled) return;
    const key = step.closest('[data-stepper]').dataset.k, dir = step.dataset.step === 'up' ? 1 : -1;
    const h = { fired: false, i: null, end: null, t: null };
    h.t = setTimeout(() => { h.fired = true; h.i = setInterval(() => { if (bump(key, dir)) render(); else clearInterval(h.i); }, 70); }, 450);
    hold = h;
  }
  let lastW = 0;
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    const w = root.clientWidth; if (w && Math.abs(w - lastW) > 2) { lastW = w; render(); }
  }) : null;
  root.addEventListener('input', onInput);
  root.addEventListener('click', onClick);
  root.addEventListener('pointerdown', onDown);
  root.addEventListener('pointerup', endHold);
  root.addEventListener('pointerleave', endHold);
  root.addEventListener('pointercancel', endHold);
  build();
  lastW = root.clientWidth;
  if (ro) ro.observe(root);

  return {
    destroy() {
      stopHold();
      if (ro) ro.disconnect();
      root.removeEventListener('input', onInput);
      root.removeEventListener('click', onClick);
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointerup', endHold);
      root.removeEventListener('pointerleave', endHold);
      root.removeEventListener('pointercancel', endHold);
      root.innerHTML = '';
    },
  };
}
