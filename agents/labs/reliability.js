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

/* ---------- view ---------- */

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const given = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v));
const num = (v, d, lo, hi) => (given(v) ? clamp(Number(v), lo, hi) : d);
const fx = (x, d = 3) => (Number.isFinite(x) ? x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : (x === Infinity ? 'no limit' : 'n/a'));

const SL = {   // slider specs: [label, min, max, step, decimals]
  cp: ['Per-step success <i>p</i>', 0.8, 0.999, 0.001, 3],
  n: ['Steps <i>n</i>', 1, 200, 1, 0],
  p: ['Per-attempt success <i>p</i> (solvable task)', 0.05, 1, 0.01, 2],
  pi: ['Share of solvable tasks <i>&pi;</i>', 0, 1, 0.05, 2],
  a: ['False-accept <i>a</i> = P(accept | wrong)', 0, 0.5, 0.01, 2],
  b: ['False-reject <i>b</i> = P(reject | correct)', 0, 0.5, 0.01, 2],
};
const slider = (key, v) => {
  const [label, min, max, step, d] = SL[key];
  return `<div class="lk-field"><label class="lk-slider"><span class="lk-label">${label}</span><output>${fx(v, d)}</output>
    <input type="range" data-k="${key}" min="${min}" max="${max}" step="${step}" value="${v}">
    <span class="lk-scale" aria-hidden="true"><span>${fx(min, d)}</span><span>${fx(max, d)}</span></span></label></div>`;
};
const readout = (label, value, unit, cls = '', small = false) =>
  `<div class="lk-readout ${cls}"><span class="lk-label">${label}</span><strong class="lk-value${small ? ' lk-value--s' : ''}">${value}</strong><span class="lk-unit">${unit}</span></div>`;

// plot geometry: viewBox 320 x 190, field x 34..310, y 12..150
const X0 = 34, X1 = 310, Y0 = 150, Y1 = 12;
const py = (v) => Y0 - clamp(v, 0, 1) * (Y0 - Y1);
const path = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
const frame = (xl, xm, xr, xlabel) => `<path class="lk-grid" d="M${X0} ${py(1)}H${X1}M${X0} ${py(0.5)}H${X1}"/>
  <path class="lk-axis" d="M${X0} ${Y1 - 4}V${Y0}H${X1}"/>
  <text class="lk-tick" x="${X0 - 5}" y="${py(1) + 4}" text-anchor="end">1.0</text>
  <text class="lk-tick" x="${X0 - 5}" y="${py(0.5) + 4}" text-anchor="end">0.5</text>
  <text class="lk-tick" x="${X0 - 5}" y="${Y0 + 4}" text-anchor="end">0</text>
  <text class="lk-tick" x="${X0}" y="${Y0 + 16}" text-anchor="middle">${xl}</text>
  <text class="lk-tick" x="${(X0 + X1) / 2}" y="${Y0 + 16}" text-anchor="middle">${xm}</text>
  <text class="lk-tick" x="${X1}" y="${Y0 + 16}" text-anchor="end">${xr}</text>
  <text class="lk-plot-label" x="${X1}" y="${Y0 + 34}" text-anchor="end">${xlabel}</text>`;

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

  root.innerHTML = `<div class="lab-reliability"><div class="lk-pad lk-field">
      <span class="lk-label" id="${uid}-pl">Model</span>
      <div class="lk-seg" role="radiogroup" aria-labelledby="${uid}-pl">
        <label><input type="radio" name="${uid}-panel" value="chain"${st.panel === 'chain' ? ' checked' : ''}><span>Chain</span></label>
        <label><input type="radio" name="${uid}-panel" value="retry"${st.panel === 'retry' ? ' checked' : ''}><span>Retry</span></label>
      </div></div>
    <div data-view></div></div>`;
  const view = root.querySelector('[data-view]');

  function build() {
    const controls = st.panel === 'chain'
      ? slider('cp', st.cp) + slider('n', st.n)
      : `${slider('p', st.p)}${slider('pi', st.pi)}
        <div class="lk-field"><span class="lk-label" id="${uid}-kl">Attempt cap <i>k</i></span>
          <div class="lk-stepper" role="group" aria-labelledby="${uid}-kl">
            <button type="button" data-step="down" aria-label="Fewer attempts">-</button><output data-kout>${st.k}</output>
            <button type="button" data-step="up" aria-label="More attempts">+</button></div></div>
        ${slider('a', st.a)}${slider('b', st.b)}`;
    view.innerHTML = `<div class="lk-cols">
        <div class="lk-panel"><div class="lk-fields">${controls}</div></div>
        <div class="lk-panel lk-stack">
          <p class="lk-status" role="status" aria-live="polite" data-status></p>
          <div data-out class="lk-stack"></div>
        </div>
        <div class="lk-panel lk-span-all" data-plot></div>
        <p class="lk-note lk-span-all">${st.panel === 'chain'
    ? '<b>Our model.</b> It assumes independent steps and no recovery: one failed step fails the run. A "step" has no fixed size, so <i>p</i> and <i>n</i> are not measured quantities.'
    : '<b>Our model.</b> Attempts on one task are independent with the same <i>p</i>, the evaluator has fixed rates <i>a</i> and <i>b</i>, and an unsolvable task only produces wrong attempts. The loop stops at the first accept or after <i>k</i> attempts.'}</p>
      </div>`;
    render();
  }

  function renderChain() {
    const { cp: p, n } = st, v = taskSuccess(p, n), nh = halfLife(p), nb = firstBelowHalf(p);
    const xmax = [20, 50, 100, 200].find((m) => m >= n), px = (i) => X0 + (i / xmax) * (X1 - X0);
    const pts = []; for (let i = 0; i <= xmax; i += 1) pts.push([px(i), py(taskSuccess(p, i))]);
    const nhIn = nh <= xmax;
    view.querySelector('[data-status]').innerHTML = `At <b>p = ${fx(p)}</b> per step, a run of <b>${n}</b> ${n === 1 ? 'step' : 'steps'} finishes clean with probability <b>${fx(v, 4)}</b>.`;
    view.querySelector('[data-out]').innerHTML = `<div class="lk-readouts">
        ${readout('P(run succeeds)', fx(v, 4), `about ${fx(v * 100, 1)} of 100 runs`, v < 0.5 ? 'is-mark' : '')}
        ${readout('n where p<sup>n</sup> = 0.5', fx(nh, 1), `first whole n below 0.5: ${fx(nb, 0)}`, '', true)}
      </div>
      <div class="lk-stack lk-stack--tight lk-mono lab-reliability-eq">
        <span>p<sup>n</sup> = ${fx(p)}<sup>${n}</sup> = ${fx(v, 4)}</span>
        <span>ln 0.5 / ln p = ${fx(Math.log(0.5), 4)} / ${fx(Math.log(p), 4)} = ${fx(nh, 2)}</span>
      </div>`;
    view.querySelector('[data-plot]').innerHTML = `<p class="lk-panel-head"><b>p<sup>n</sup> against n</b><span class="lk-hint">p = ${fx(p)}</span></p>
      <svg class="lk-plot" viewBox="0 0 320 190" role="img" aria-label="Run success falls from 1 at n = 0 to ${fx(taskSuccess(p, xmax), 3)} at n = ${xmax}. Current point: n = ${n}, success ${fx(v, 4)}. It crosses 0.5 at n = ${fx(nh, 1)}.">
        ${frame(0, xmax / 2, xmax, 'steps n')}
        <path class="lk-ref" d="M${X0} ${py(0.5)}H${X1}"/>
        ${nhIn ? `<path class="lk-ref" d="M${px(nh).toFixed(1)} ${py(0.5)}V${Y0}"/>
          <text class="lk-plot-label" x="${Math.min(px(nh) + 5, X1 - 60).toFixed(1)}" y="${Y0 - 6}">0.5 at n = ${fx(nh, 1)}</text>` : ''}
        <path class="lk-series" d="${path(pts)}"/>
        <circle class="lk-marker" cx="${px(n).toFixed(1)}" cy="${py(v).toFixed(1)}" r="5"/>
      </svg>
      <ul class="lk-key" aria-hidden="true"><li><i class="lk-sw--a"></i>run success</li><li><i class="lk-sw--mark"></i>current n</li><li><i class="lk-sw--none"></i>dotted: success 0.5${nhIn ? '' : `, crossed at n = ${fx(nh, 1)} (off this axis)`}</li></ul>`;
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
    view.querySelectorAll('.lk-stepper button').forEach((btn) => { btn.disabled = btn.dataset.step === 'down' ? k <= 1 : k >= 20; });
    view.querySelector('[data-status]').innerHTML = `With up to <b>${k}</b> ${k === 1 ? 'attempt' : 'attempts'}, <b>${fx(r.completion, 4)}</b> of tasks end in an accept and <b>${fx(r.precision, 4)}</b> of those accepts are correct.`
      + (drop > 0.0005 ? ` Precision falls by ${fx(drop, 3)} from k = 1 to the limit.` : (Number.isFinite(drop) ? ' Precision does not depend on k here.' : ''));
    view.querySelector('[data-out]').innerHTML = `<div class="lk-readouts">
        ${readout('P(some accept within k)', fx(r.completion, 4), 'completion: the loop says done')}
        ${readout('Precision of an accept', fx(r.precision, 4), 'P(correct | accepted)', Number.isFinite(drop) && drop > 0.0005 ? 'is-mark' : '')}
        ${readout('P(accepted and correct)', fx(r.acceptedCorrect, 4), `accepted and wrong: ${fx(r.acceptedWrong, 4)}`, '', true)}
        ${readout('Expected attempts', fx(r.attempts, 2), `per correct accept: ${fx(r.attemptsPerCorrect, 2)}`, '', true)}
        ${readout('Completion as k grows', fx(lim.completion, 4), 'limit', '', true)}
        ${readout('Precision as k grows', fx(lim.precision, 4), 'limit', '', true)}
      </div>
      <div class="lk-stack lk-stack--tight lk-mono lab-reliability-eq">
        <span>c = p(1-b) = ${fx(r.c)}, w = (1-p)a = ${fx(r.w)}, h = c + w = ${fx(r.h)}</span>
        <span>solvable: P(accept, correct) = c(1-(1-h)<sup>k</sup>)/h = ${fx(r.solv.correct, 4)}</span>
        <span>solvable: P(accept, wrong) = w(1-(1-h)<sup>k</sup>)/h = ${fx(r.solv.wrong, 4)}</span>
        <span>unsolvable: P(accept) = 1-(1-a)<sup>k</sup> = ${fx(r.unsolv.wrong, 4)}</span>
        <span>precision = ${fx(pi, 2)} &times; ${fx(r.solv.correct, 4)} / (${fx(pi, 2)} &times; ${fx(r.solv.correct + r.solv.wrong, 4)} + ${fx(1 - pi, 2)} &times; ${fx(r.unsolv.wrong, 4)}) = ${fx(r.precision, 4)}</span>
        <span>attempts = ${fx(pi, 2)} &times; ${fx(r.solv.attempts, 3)} + ${fx(1 - pi, 2)} &times; ${fx(r.unsolv.attempts, 3)} = ${fx(r.attempts, 3)}</span>
      </div>`;
    view.querySelector('[data-plot]').innerHTML = `<p class="lk-panel-head"><b>Completion and precision against k</b><span class="lk-hint">p = ${fx(p, 2)}, &pi; = ${fx(pi, 2)}, a = ${fx(a, 2)}, b = ${fx(b, 2)}</span></p>
      <svg class="lk-plot" viewBox="0 0 320 190" role="img" aria-label="Attempt cap k from 1 to 20. Completion goes from ${fx(retry({ ...st, k: 1 }).completion, 3)} to ${fx(retry({ ...st, k: 20 }).completion, 3)}. Precision goes from ${fx(retry({ ...st, k: 1 }).precision, 3)} to ${fx(retry({ ...st, k: 20 }).precision, 3)}. At k = ${k}: completion ${fx(r.completion, 3)}, precision ${fx(r.precision, 3)}.">
        ${frame(1, '', 20, 'attempt cap k')}
        <path class="lk-series" d="${path(comp)}"/>
        ${prec.length ? `<path class="lk-series lk-series--2" d="${path(prec)}"/>` : ''}
        ${Number.isFinite(r.precision) ? `<circle class="lk-marker lk-marker--open" cx="${px(k).toFixed(1)}" cy="${py(r.precision).toFixed(1)}" r="4.5"/>` : ''}
        <circle class="lk-marker" cx="${px(k).toFixed(1)}" cy="${py(r.completion).toFixed(1)}" r="5"/>
      </svg>
      <ul class="lk-key" aria-hidden="true"><li><i class="lk-sw--a"></i>completion (solid line)</li><li><i class="lk-sw--b"></i>precision (dashed line)</li><li><i class="lk-sw--mark"></i>current k</li></ul>`;
  }

  function render() { if (st.panel === 'chain') renderChain(); else renderRetry(); }
  function touched() {
    if (!reported && typeof ctx.onEvent === 'function') { reported = true; ctx.onEvent('done', { lab: 'reliability', panel: st.panel }); }
  }

  function onInput(e) {
    const t = e.target;
    if (t.matches('input[type="radio"]')) { st.panel = t.value; build(); return; }
    if (!t.matches('input[data-k]')) return;
    const key = t.dataset.k, [, min, max, , d] = SL[key];
    st[key] = clamp(Number(t.value), min, max);
    t.closest('.lk-slider').querySelector('output').textContent = fx(st[key], d);
    render(); touched();
  }
  function onClick(e) {
    const btn = e.target.closest('button[data-step]');
    if (!btn || btn.disabled) return;
    st.k = clamp(st.k + (btn.dataset.step === 'up' ? 1 : -1), 1, 20);
    render(); touched();
    if (btn.disabled) btn.parentElement.querySelector('button:not(:disabled)').focus();
  }
  root.addEventListener('input', onInput);
  root.addEventListener('click', onClick);
  build();

  return {
    destroy() {
      root.removeEventListener('input', onInput);
      root.removeEventListener('click', onClick);
      root.innerHTML = '';
    },
  };
}
