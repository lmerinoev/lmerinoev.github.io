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

/* ---------- view ---------- */

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const given = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v));
const num = (v, d, lo, hi) => (given(v) ? clamp(Number(v), lo, hi) : d);
const fx = (x, d = 3) => (Number.isFinite(x) ? x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : 'n/a');
const whole = (x) => (Number.isFinite(x) ? Math.ceil(x - 1e-9).toLocaleString('en-US') : 'n/a');

const SL = {   // slider specs: [label, min, max, step, decimals]
  p: ['True pass rate <i>p</i> used by Draw', 0.05, 0.95, 0.01, 2],
  pA: ['Agent A pass rate <i>p</i><sub>A</sub>', 0.05, 0.95, 0.001, 3],
  pB: ['Agent B pass rate <i>p</i><sub>B</sub>', 0.05, 0.95, 0.001, 3],
  cn: ['Tasks <i>n</i>', 10, 500, 1, 0],
  rho: ['Correlation <i>&rho;</i> of per-task outcomes', 0, 0.95, 0.05, 2],
  m: ['Share of easy tasks <i>m</i>', 0, 1, 0.05, 2],
  ph: ['Easy task, per-trial success <i>p</i><sub>easy</sub>', 0.5, 1, 0.01, 2],
  pl: ['Hard task, per-trial success <i>p</i><sub>hard</sub>', 0, 0.9, 0.01, 2],
};
const STEP = { x: [0, 500], n: [1, 500], k: [1, 20] };
const slider = (key, v) => {
  const [label, min, max, step, d] = SL[key];
  return `<div class="lk-field"><label class="lk-slider"><span class="lk-label">${label}</span><output>${fx(v, d)}</output>
    <input type="range" data-k="${key}" min="${min}" max="${max}" step="${step}" value="${v}">
    <span class="lk-scale" aria-hidden="true"><span>${fx(min, d)}</span><span>${fx(max, d)}</span></span></label></div>`;
};
const stepper = (uid, key, label, v, what) => `<div class="lk-field"><span class="lk-label" id="${uid}-${key}">${label}</span>
  <div class="lk-stepper" role="group" aria-labelledby="${uid}-${key}" data-k="${key}">
    <button type="button" data-step="down" aria-label="Fewer ${what}">-</button><output>${v}</output>
    <button type="button" data-step="up" aria-label="More ${what}">+</button></div></div>`;
const readout = (label, value, unit, cls = '', small = false) =>
  `<div class="lk-readout ${cls}"><span class="lk-label">${label}</span><strong class="lk-value${small ? ' lk-value--s' : ''}">${value}</strong><span class="lk-unit">${unit}</span></div>`;
const path = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
// horizontal interval bar from value lo to hi at height y, on a scale mapped by sx
const hbar = (sx, lo, hi, y) => `M${sx(lo).toFixed(1)} ${y - 4}V${y + 4}M${sx(lo).toFixed(1)} ${y}H${sx(hi).toFixed(1)}M${sx(hi).toFixed(1)} ${y - 4}V${y + 4}`;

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

  root.innerHTML = `<div class="lab-evalstats"><div class="lk-pad lk-field">
      <span class="lk-label" id="${uid}-vl">View</span>
      <div class="lk-seg" role="radiogroup" aria-labelledby="${uid}-vl">
        ${[['interval', 'Interval'], ['compare', 'Compare'], ['repeat', 'Repeat']].map(([v, t]) => `<label><input type="radio" name="${uid}-view" value="${v}"${st.view === v ? ' checked' : ''}><span>${t}</span></label>`).join('')}
      </div></div>
    <div data-view></div></div>`;
  const view = root.querySelector('[data-view]');
  const $ = (sel) => view.querySelector(sel);
  const NOTE = {
    interval: '<b>Estimand.</b> Both intervals treat the <i>n</i> tasks as independent draws from a population of tasks with pass rate <i>p</i>. If the claim is only about these <i>n</i> tasks, the remaining uncertainty is run-to-run noise, which is smaller. Draws are simulated from a seeded generator: Reset replays the same sequence.',
    compare: '<b>Estimand.</b> Choose one: these tasks fixed, or a population of tasks. The SEs here are for a population of tasks, with the <i>n</i> tasks an independent sample from it. With the tasks fixed, only run-to-run noise remains and these SEs overstate it. Pairing means both agents run the same tasks.',
    repeat: '<b>Our model.</b> Two kinds of task. Trials of one task are independent given its kind. The dashed figures use only the average <i>p</i>, as if every task had the same success rate. The gap is the effect of mixing tasks of different difficulty.',
  };

  function build() {
    const controls = {
      interval: `${stepper(uid, 'x', 'Passes <i>x</i>', st.x, 'passes')}${stepper(uid, 'n', 'Tasks <i>n</i>', st.n, 'tasks')}${slider('p', st.p)}`,
      compare: `${slider('pA', st.pA)}${slider('pB', st.pB)}${slider('cn', st.cn)}${slider('rho', st.rho)}`,
      repeat: `${slider('m', st.m)}${slider('ph', st.ph)}${slider('pl', st.pl)}${stepper(uid, 'k', 'Trials per task <i>k</i>', st.k, 'trials')}`,
    }[st.view];
    const actions = {
      interval: '<button class="btn btn--primary" type="button" data-act="draw">Draw</button><button class="btn btn--quiet" type="button" data-act="clear">Clear draws</button>',
      compare: '<button class="btn" type="button" data-act="pre1">0.70 vs 0.75</button><button class="btn" type="button" data-act="pre2">0.673 vs 0.658, n = 66</button>',
      repeat: '',
    }[st.view];
    view.innerHTML = `<div class="lk-cols">
        <div class="lk-panel"><div class="lk-fields">${controls}</div></div>
        <div class="lk-panel lk-stack" data-out></div>
        <div class="lk-panel lk-span-all" data-plot></div>
        <p class="lk-note lk-span-all">${NOTE[st.view]}</p>
      </div>
      <div class="lk-controls"><p class="lk-status" role="status" aria-live="polite" data-status></p>${actions}</div>`;
    render();
  }

  function renderInterval() {
    const { x, n, p } = st, w = wald(x, n), wi = wilson(x, n), edge = x === 0 || x === n;
    const sx = (v) => 16 + clamp(v, 0, 1) * 288;
    const cov = (iv) => draws.filter((d) => iv(d).lo <= d.p && d.p <= iv(d).hi).length;
    const covW = cov((d) => wilson(d.x, d.n)), covA = cov((d) => wald(d.x, d.n));
    $('[data-status]').innerHTML = (drawn ? `Draw <b>${drawn}</b>: <b>${x}</b> of ${n} passed at true p = ${fx(p, 2)}. ` : `<b>${x}</b> of <b>${n}</b> passed. `)
      + `Wilson 95% interval <b>${fx(wi.lo, 3)} to ${fx(wi.hi, 3)}</b>.`
      + (draws.length ? ` Over the last ${draws.length} ${draws.length === 1 ? 'draw' : 'draws'}, Wilson covered p ${covW} times and Wald ${covA} times.` : ' Press <b>Draw</b> to sample n tasks at the true p.');
    $('[data-out]').innerHTML = `<div class="lk-readouts">
        ${readout('Estimate p&#770; = x / n', fx(w.phat, 4), `${x} of ${n}`, 'is-mark')}
        ${readout('SE = &radic;(p&#770;(1 &minus; p&#770;) / n)', fx(w.se, 4), `&radic;(${fx(w.phat, 3)} &times; ${fx(1 - w.phat, 3)} / ${n})`, '', true)}
      </div>
      <div class="lk-scroll" tabindex="0" role="region" aria-label="Wald and Wilson intervals"><table class="lk-table"><caption>95% intervals (z = 1.96)</caption>
        <thead><tr><th scope="col">Method</th><th scope="col" class="r">Lower</th><th scope="col" class="r">Upper</th><th scope="col" class="r">Width</th></tr></thead>
        <tbody><tr><th scope="row">Wald</th><td class="r">${fx(w.cl, 4)}</td><td class="r">${fx(w.ch, 4)}</td><td class="r">${fx(w.ch - w.cl, 4)}</td></tr>
        <tr class="is-active"><th scope="row">Wilson</th><td class="r">${fx(wi.lo, 4)}</td><td class="r">${fx(wi.hi, 4)}</td><td class="r">${fx(wi.hi - wi.lo, 4)}</td></tr></tbody></table></div>
      <svg class="lk-plot" viewBox="0 0 320 66" role="img" aria-label="Wald interval ${fx(w.cl, 3)} to ${fx(w.ch, 3)} and Wilson interval ${fx(wi.lo, 3)} to ${fx(wi.hi, 3)} on a scale from 0 to 1.">
        <path class="lk-axis" d="M16 44H304M16 40V48M160 40V48M304 40V48"/>
        <text class="lk-tick" x="16" y="62" text-anchor="middle">0</text><text class="lk-tick" x="160" y="62" text-anchor="middle">0.5</text><text class="lk-tick" x="304" y="62" text-anchor="middle">1</text>
        <path class="lk-whisker" d="${hbar(sx, w.cl, w.ch, 12)}"/><circle class="lk-marker lk-marker--solid" cx="${sx(w.phat).toFixed(1)}" cy="12" r="3.5"/>
        <path class="lk-whisker" d="${hbar(sx, wi.lo, wi.hi, 28)}"/><circle class="lk-marker lk-marker--open" cx="${sx(wi.mid).toFixed(1)}" cy="28" r="3.5"/>
      </svg>
      <ul class="lk-key" aria-hidden="true"><li>upper bar, solid dot: Wald, centred on p&#770;</li><li>lower bar, open dot: Wilson, centred on ${fx(wi.mid, 3)}</li></ul>
      ${w.clipped ? `<p class="lk-note"><b>Wald leaves [0, 1].</b> Unclipped it is ${fx(w.lo, 4)} to ${fx(w.hi, 4)}. The table shows it clipped.</p>` : ''}
      ${edge ? `<p class="lk-note lk-note--mark"><b>Rule of three.</b> ${x === 0 ? 'No passes' : 'No failures'} in ${n} tasks. The 95% one-sided upper bound on the ${x === 0 ? 'pass' : 'failure'} rate is about 3 / n = ${fx(ruleOfThree(n), 3)}. Exact: 1 &minus; 0.05<sup>1/n</sup> = ${fx(exactZeroBound(n), 4)}. The Wald interval has zero width here.</p>` : ''}
      <div class="lk-stack lk-stack--tight lk-mono lab-evalstats-eq">
        <span>Wald: p&#770; &plusmn; 1.96 SE = ${fx(w.phat, 4)} &plusmn; ${fx(Z95 * w.se, 4)}</span>
        <span>Wilson: (p&#770; + z<sup>2</sup>/2n &plusmn; z&radic;(p&#770;(1-p&#770;)/n + z<sup>2</sup>/4n<sup>2</sup>)) / (1 + z<sup>2</sup>/n)</span>
      </div>`;
    const sy = (v) => 120 - clamp(v, 0, 1) * 108, bx = (i) => 44 + i * 13.6;
    $('[data-plot]').innerHTML = `<p class="lk-panel-head"><b>Last ${draws.length || 20} draws against the true p</b><span class="lk-hint">${draws.length ? `Wilson covers p in ${covW} of ${draws.length}, Wald in ${covA} of ${draws.length}` : 'no draws yet'}</span></p>
      <svg class="lk-plot" viewBox="0 0 320 150" role="img" aria-label="${draws.length ? `Wilson intervals of the last ${draws.length} draws. ${covW} contain the true pass rate, ${draws.length - covW} miss it.` : 'No draws yet.'}">
        <path class="lk-grid" d="M34 ${sy(1)}H310M34 ${sy(0.5)}H310"/><path class="lk-axis" d="M34 ${sy(1) - 4}V${sy(0)}H310"/>
        <text class="lk-tick" x="29" y="${sy(1) + 4}" text-anchor="end">1.0</text><text class="lk-tick" x="29" y="${sy(0.5) + 4}" text-anchor="end">0.5</text><text class="lk-tick" x="29" y="${sy(0) + 4}" text-anchor="end">0</text>
        <text class="lk-plot-label" x="310" y="142" text-anchor="end">draws, oldest to newest</text>
        ${draws.map((d, i) => {
    const iv = wilson(d.x, d.n), hit = iv.lo <= d.p && d.p <= iv.hi, X = bx(i).toFixed(1);
    return `<path class="${hit ? 'lk-whisker' : 'lk-series lk-series--fail'}" d="M${X} ${sy(iv.lo).toFixed(1)}V${sy(iv.hi).toFixed(1)}"/><circle class="lk-marker ${i === draws.length - 1 ? '' : hit ? 'lk-marker--solid' : 'lk-marker--open'}" cx="${X}" cy="${sy(d.x / d.n).toFixed(1)}" r="${i === draws.length - 1 ? 4.5 : 2.5}"/>`;
  }).join('')}
        ${draws.length ? `<path class="lk-ref" d="M34 ${sy(draws[draws.length - 1].p).toFixed(1)}H310"/>` : `<path class="lk-ref" d="M34 ${sy(p).toFixed(1)}H310"/>`}
      </svg>
      <ul class="lk-key" aria-hidden="true"><li><i class="lk-sw--a"></i>Wilson interval that contains p (solid dot)</li><li><i class="lk-sw--fail"></i>interval that misses p (open dot)</li><li><i class="lk-sw--mark"></i>newest draw</li><li><i class="lk-sw--none"></i>level line: true p</li></ul>`;
  }

  function renderCompare() {
    const { pA, pB, cn: n } = st, rb = rhoBounds(pA, pB), rho = clamp(st.rho, Math.max(0, rb.lo), Math.max(0, rb.hi));
    const d = pA - pB, su = unpairedSE(pA, pB, n), sp = pairedSE(pA, pB, n, rho), zu = d / su, zp = sp > 0 ? d / sp : NaN;
    const nu = d === 0 ? NaN : nPerArm(pA, pB), np = d === 0 ? NaN : nPaired(pA, pB, rho);
    const vA = pA * (1 - pA), vB = pB * (1 - pB), verdict = (z) => (Math.abs(z) >= Z95 ? 'clears 1.96' : 'below 1.96');
    const half = Math.max(Math.abs(d) + Z95 * su, 0.02) * 1.15, sx = (v) => 160 + (clamp(v, -half, half) / half) * 144;
    $('[data-status]').innerHTML = `A gap of <b>${fx(d, 3)}</b> on <b>${n}</b> tasks: z = <b>${fx(zu, 2)}</b> unpaired, <b>${fx(zp, 2)}</b> paired at &rho; = ${fx(rho, 2)}. `
      + (Number.isFinite(nu) ? `Detecting it unpaired takes about <b>${whole(nu)}</b> tasks per arm.` : 'There is no gap to detect.');
    $('[data-out]').innerHTML = `<div class="lk-readouts">
        ${readout('Difference p<sub>A</sub> &minus; p<sub>B</sub>', fx(d, 3), `${fx(pA, 3)} &minus; ${fx(pB, 3)}`, '', true)}
        ${readout('Tasks per arm to detect it', whole(nu), 'unpaired, &alpha; = 0.05 two-sided, power 0.8', 'is-mark', true)}
      </div>
      <div class="lk-scroll" tabindex="0" role="region" aria-label="Unpaired and paired designs"><table class="lk-table"><caption>Two designs, n = ${n}, &rho; = ${fx(rho, 2)}</caption>
        <thead><tr><th scope="col">Design</th><th scope="col" class="r">SE</th><th scope="col" class="r">z</th><th scope="col" class="r">n needed</th></tr></thead>
        <tbody><tr><th scope="row">Unpaired</th><td class="r">${fx(su, 4)}</td><td class="r">${fx(zu, 2)}</td><td class="r">${whole(nu)}</td></tr>
        <tr class="is-active"><th scope="row">Paired</th><td class="r">${fx(sp, 4)}</td><td class="r">${fx(zp, 2)}</td><td class="r">${whole(np)}</td></tr></tbody></table></div>
      <p class="lk-hint">|z| ${verdict(zu)} unpaired and ${verdict(zp)} paired. "n needed" is per arm when unpaired, and shared tasks when paired.${rho !== st.rho ? ` These pass rates allow &rho; up to ${fx(rb.hi, 2)}, so ${fx(rho, 2)} is used.` : ''}</p>
      <div class="lk-stack lk-stack--tight lk-mono lab-evalstats-eq">
        <span>v = p(1-p): v<sub>A</sub> = ${fx(vA, 4)}, v<sub>B</sub> = ${fx(vB, 4)}</span>
        <span>unpaired SE = &radic;((v<sub>A</sub> + v<sub>B</sub>) / n) = &radic;(${fx(vA + vB, 4)} / ${n}) = ${fx(su, 4)}</span>
        <span>paired SE = &radic;((v<sub>A</sub> + v<sub>B</sub> - 2&rho;&radic;(v<sub>A</sub>v<sub>B</sub>)) / n) = &radic;(${fx(vA + vB - 2 * rho * Math.sqrt(vA * vB), 4)} / ${n}) = ${fx(sp, 4)}</span>
        <span>n per arm = (1.96 + 0.8416)<sup>2</sup> (v<sub>A</sub> + v<sub>B</sub>) / (p<sub>A</sub> - p<sub>B</sub>)<sup>2</sup> = ${fx((Z95 + Z80) ** 2, 4)} &times; ${fx(vA + vB, 4)} / ${fx(d * d, 6)} = ${Number.isFinite(nu) ? fx(nu, 1) : 'n/a'}</span>
      </div>`;
    $('[data-plot]').innerHTML = `<p class="lk-panel-head"><b>Difference with &plusmn; 1.96 SE</b><span class="lk-hint">an interval that crosses 0 does not separate the agents</span></p>
      <svg class="lk-plot" viewBox="0 0 320 84" role="img" aria-label="Difference ${fx(d, 3)}. Unpaired 95% interval ${fx(d - Z95 * su, 3)} to ${fx(d + Z95 * su, 3)}. Paired 95% interval ${fx(d - Z95 * sp, 3)} to ${fx(d + Z95 * sp, 3)}.">
        <path class="lk-axis" d="M16 58H304M16 54V62M304 54V62"/><path class="lk-ref" d="M160 6V58"/>
        <text class="lk-tick" x="16" y="76" text-anchor="start">${fx(-half, 2)}</text><text class="lk-tick" x="160" y="76" text-anchor="middle">0</text><text class="lk-tick" x="304" y="76" text-anchor="end">${fx(half, 2)}</text>
        <path class="lk-whisker" d="${hbar(sx, d - Z95 * su, d + Z95 * su, 18)}"/><circle class="lk-marker lk-marker--solid" cx="${sx(d).toFixed(1)}" cy="18" r="3.5"/>
        <path class="lk-whisker" d="${hbar(sx, d - Z95 * sp, d + Z95 * sp, 38)}"/><circle class="lk-marker lk-marker--open" cx="${sx(d).toFixed(1)}" cy="38" r="3.5"/>
      </svg>
      <ul class="lk-key" aria-hidden="true"><li>upper bar, solid dot: unpaired</li><li>lower bar, open dot: paired at &rho; = ${fx(rho, 2)}</li></ul>`;
  }

  function renderRepeat() {
    const { m, ph, pl, k } = st, p = mixMean(m, ph, pl);
    const pow = passPowK(m, ph, pl, k), at = passAtK(m, ph, pl, k), npow = p ** k, nat = 1 - (1 - p) ** k;
    const px = (i) => 34 + ((i - 1) / 19) * 276, py = (v) => 150 - clamp(v, 0, 1) * 138;
    const S = [[], [], [], []];
    for (let i = 1; i <= 20; i += 1) [passPowK(m, ph, pl, i), mixMean(m, ph, pl) ** i, passAtK(m, ph, pl, i), 1 - (1 - p) ** i].forEach((v, j) => S[j].push([px(i), py(v)]));
    $('[data-status]').innerHTML = `Average per-trial success <b>${fx(p, 3)}</b>. With <b>${k}</b> ${k === 1 ? 'trial' : 'trials'} per task, pass^k is <b>${fx(pow, 4)}</b> where the average alone predicts ${fx(npow, 4)}, and pass@k is <b>${fx(at, 4)}</b> where it predicts ${fx(nat, 4)}.`;
    $('[data-out]').innerHTML = `<div class="lk-readouts">
        ${readout('pass^k, all k trials pass', fx(pow, 4), 'this mix of tasks', 'is-mark')}
        ${readout('From the average: p<sup>k</sup>', fx(npow, 4), `mixing adds ${fx(pow - npow, 4)}`, '', true)}
        ${readout('pass@k, at least one passes', fx(at, 4), 'this mix of tasks', '', true)}
        ${readout('From the average: 1 &minus; (1 &minus; p)<sup>k</sup>', fx(nat, 4), `mixing removes ${fx(nat - at, 4)}`, '', true)}
      </div>
      <div class="lk-stack lk-stack--tight lk-mono lab-evalstats-eq">
        <span>p = m p<sub>easy</sub> + (1-m) p<sub>hard</sub> = ${fx(m, 2)} &times; ${fx(ph, 2)} + ${fx(1 - m, 2)} &times; ${fx(pl, 2)} = ${fx(p, 4)}</span>
        <span>pass^k = m p<sub>easy</sub><sup>k</sup> + (1-m) p<sub>hard</sub><sup>k</sup> = ${fx(m, 2)} &times; ${fx(ph ** k, 4)} + ${fx(1 - m, 2)} &times; ${fx(pl ** k, 4)} = ${fx(pow, 4)}</span>
        <span>pass@k = 1 - (m(1-p<sub>easy</sub>)<sup>k</sup> + (1-m)(1-p<sub>hard</sub>)<sup>k</sup>) = 1 - (${fx(m * (1 - ph) ** k, 4)} + ${fx((1 - m) * (1 - pl) ** k, 4)}) = ${fx(at, 4)}</span>
        <span>from the average: p<sup>k</sup> = ${fx(p, 3)}<sup>${k}</sup> = ${fx(npow, 4)}, 1-(1-p)<sup>k</sup> = ${fx(nat, 4)}</span>
      </div>`;
    $('[data-plot]').innerHTML = `<p class="lk-panel-head"><b>pass@k and pass^k against k</b><span class="lk-hint">m = ${fx(m, 2)}, p<sub>easy</sub> = ${fx(ph, 2)}, p<sub>hard</sub> = ${fx(pl, 2)}</span></p>
      <svg class="lk-plot" viewBox="0 0 320 190" role="img" aria-label="Trials k from 1 to 20. pass^k on this mix falls from ${fx(passPowK(m, ph, pl, 1), 3)} to ${fx(passPowK(m, ph, pl, 20), 3)}; the average alone predicts ${fx(p ** 20, 3)} at k = 20. pass@k rises from ${fx(passAtK(m, ph, pl, 1), 3)} to ${fx(passAtK(m, ph, pl, 20), 3)}; the average alone predicts ${fx(1 - (1 - p) ** 20, 3)}.">
        <path class="lk-grid" d="M34 ${py(1)}H310M34 ${py(0.5)}H310"/><path class="lk-axis" d="M34 8V150H310"/>
        <text class="lk-tick" x="29" y="${py(1) + 4}" text-anchor="end">1.0</text><text class="lk-tick" x="29" y="${py(0.5) + 4}" text-anchor="end">0.5</text><text class="lk-tick" x="29" y="154" text-anchor="end">0</text>
        <text class="lk-tick" x="34" y="166" text-anchor="middle">1</text><text class="lk-tick" x="${px(10).toFixed(1)}" y="166" text-anchor="middle">10</text><text class="lk-tick" x="310" y="166" text-anchor="end">20</text>
        <text class="lk-plot-label" x="310" y="184" text-anchor="end">trials per task k</text>
        <path class="lk-series lk-series--2" d="${path(S[1])}"/><path class="lk-series lk-series--2" d="${path(S[3])}"/>
        <path class="lk-series" d="${path(S[0])}"/><path class="lk-series" d="${path(S[2])}"/>
        <circle class="lk-marker lk-marker--open" cx="${px(k).toFixed(1)}" cy="${py(at).toFixed(1)}" r="4.5"/><circle class="lk-marker" cx="${px(k).toFixed(1)}" cy="${py(pow).toFixed(1)}" r="5"/>
      </svg>
      <ul class="lk-key" aria-hidden="true"><li><i class="lk-sw--a"></i>this mix (solid): pass@k rises, pass^k falls</li><li><i class="lk-sw--b"></i>from the average p alone (dashed)</li><li><i class="lk-sw--mark"></i>pass^k at current k</li></ul>`;
  }

  function render() {
    ({ interval: renderInterval, compare: renderCompare, repeat: renderRepeat })[st.view]();
    view.querySelectorAll('.lk-stepper').forEach((box) => {
      const key = box.dataset.k, hi = key === 'x' ? st.n : STEP[key][1];
      box.querySelector('output').textContent = st[key];
      box.querySelector('[data-step="down"]').disabled = st[key] <= STEP[key][0];
      box.querySelector('[data-step="up"]').disabled = st[key] >= hi;
    });
    view.querySelectorAll('input[data-k]').forEach((inp) => {
      const key = inp.dataset.k;
      if (Number(inp.value) !== st[key]) inp.value = st[key];
      inp.closest('.lk-slider').querySelector('output').textContent = fx(st[key], SL[key][4]);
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
    if (t.matches('input[type="radio"]')) { st.view = t.value; build(); return; }
    if (!t.matches('input[data-k]')) return;
    const key = t.dataset.k;
    st[key] = clamp(Number(t.value), SL[key][1], SL[key][2]);
    if (key === 'p') clearDraws();
    render(); touched();
  }
  function onClick(e) {
    const step = e.target.closest('button[data-step]'), act = e.target.closest('button[data-act]');
    if (step && !step.disabled) {
      if (!hold || !hold.fired) bump(step.parentElement.dataset.k, step.dataset.step === 'up' ? 1 : -1);
      stopHold(); render(); touched();
      if (step.disabled) step.parentElement.querySelector('button:not(:disabled)').focus();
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
    const key = step.parentElement.dataset.k, dir = step.dataset.step === 'up' ? 1 : -1;
    const h = { fired: false, i: null, end: null, t: null };
    h.t = setTimeout(() => { h.fired = true; h.i = setInterval(() => { if (bump(key, dir)) render(); else clearInterval(h.i); }, 70); }, 450);
    hold = h;
  }
  root.addEventListener('input', onInput);
  root.addEventListener('click', onClick);
  root.addEventListener('pointerdown', onDown);
  root.addEventListener('pointerup', endHold);
  root.addEventListener('pointerleave', endHold);
  root.addEventListener('pointercancel', endHold);
  build();

  return {
    destroy() {
      stopHold();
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
