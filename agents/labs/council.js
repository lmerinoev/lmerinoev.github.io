// Lab: council. What k reviewers add when they share a blind spot, and what a majority vote does
// when the voters' errors come from the question, not from independent noise. Our model, not a measurement.
export const title = 'Review council';

/* ---------- pure model functions (tested in _build/test-lab-council.mjs) ---------- */

/** k in-family reviewers. A share s of defects is invisible to all of them; on the rest each catches with probability q, independently. */
export function caught(k, q, s) { return (1 - s) * (1 - Math.pow(1 - q, k)); }

/** One of the k is replaced by a reviewer outside the blind spot, who catches any defect with probability q2, independently. */
export function caughtWithOutsider(k, q, s, q2) {
  return (1 - s) * (1 - Math.pow(1 - q, k - 1) * (1 - q2)) + s * q2;
}

/** The figure you would predict from one reviewer's marginal catch rate q(1-s) if misses were independent across reviewers. */
export function naiveIndependent(k, q, s) { return 1 - Math.pow(1 - q * (1 - s), k); }

/** Limits as k grows: 1-s in-family, (1-s) + s*q2 with the outsider (for q > 0). */
export function ceiling(s, q2 = 0) { return (1 - s) + s * q2; }

/** Binomial probability P(X = j), X ~ Bin(n, p). */
export function binom(n, j, p) {
  let c = 1;
  for (let i = 1; i <= j; i += 1) c = (c * (n - j + i)) / i;
  return c * Math.pow(p, j) * Math.pow(1 - p, n - j);
}

/** B(n, p): P(a strict majority of n independent voters is right), each right with probability p. n odd. */
export function majority(n, p) {
  let t = 0;
  for (let j = Math.floor(n / 2) + 1; j <= n; j += 1) t += binom(n, j, p);
  return t;
}

/** Single-voter accuracy on a mix: share e of easy questions (right with pe), the rest hard (right with ph). */
export function singleVoter(e, pe, ph) { return e * pe + (1 - e) * ph; }

/** Majority accuracy when voters are independent only given the question type. */
export function majorityMix(n, e, pe, ph) { return e * majority(n, pe) + (1 - e) * majority(n, ph); }

/** Majority accuracy on the mix as n grows: each type goes to 1, 0.5 or 0 by the side of one half it sits on. */
export function majorityLimit(e, pe, ph) {
  const lim = (p) => (p > 0.5 ? 1 : p < 0.5 ? 0 : 0.5);
  return e * lim(pe) + (1 - e) * lim(ph);
}

/* ---------- view ---------- */

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const given = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v));
const num = (v, d, lo, hi) => (given(v) ? clamp(Number(v), lo, hi) : d);
const fx = (x, d = 3) => (Number.isFinite(x) ? x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : 'n/a');

const SL = {   // slider specs: [label, min, max, step]
  q: ['Catch rate <i>q</i> of one reviewer', 0.05, 0.95, 0.05],
  s: ['Shared blind-spot share <i>s</i>', 0, 0.9, 0.05],
  q2: ['Outside reviewer catch rate <i>q</i><sub>2</sub>', 0.05, 0.95, 0.05],
  e: ['Share of easy questions <i>e</i>', 0, 1, 0.05],
  pe: ['Voter accuracy on easy <i>p</i><sub>easy</sub>', 0.05, 1, 0.05],
  ph: ['Voter accuracy on hard <i>p</i><sub>hard</sub>', 0, 0.95, 0.05],
};
const slider = (key, v, off = false) => {
  const [label, min, max, step] = SL[key];
  return `<div class="lk-field"><label class="lk-slider"><span class="lk-label">${label}</span><output>${fx(v, 2)}</output>
    <input type="range" data-k="${key}" min="${min}" max="${max}" step="${step}" value="${v}"${off ? ' disabled' : ''}>
    <span class="lk-scale" aria-hidden="true"><span>${fx(min, 2)}</span><span>${fx(max, 2)}</span></span></label></div>`;
};
const stepper = (uid, key, label, v, less, more) => `<div class="lk-field"><span class="lk-label" id="${uid}-${key}">${label}</span>
  <div class="lk-stepper" role="group" aria-labelledby="${uid}-${key}" data-k="${key}">
    <button type="button" data-step="down" aria-label="${less}">-</button><output>${v}</output>
    <button type="button" data-step="up" aria-label="${more}">+</button></div></div>`;
const readout = (label, value, unit, cls = '', small = false) =>
  `<div class="lk-readout ${cls}"><span class="lk-label">${label}</span><strong class="lk-value${small ? ' lk-value--s' : ''}">${value}</strong><span class="lk-unit">${unit}</span></div>`;

// plot geometry: viewBox 320 x 190, field x 34..310, y 12..150
const X0 = 34, X1 = 310, Y0 = 150, Y1 = 12;
const py = (v) => Y0 - clamp(v, 0, 1) * (Y0 - Y1);
const path = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
const dots = (pts, cls = 'lk-marker--solid') => pts.map(([x, y]) => `<circle class="lk-marker ${cls}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2"/>`).join('');
const frame = (ticks, xlabel) => `<path class="lk-grid" d="M${X0} ${py(1)}H${X1}M${X0} ${py(0.5)}H${X1}"/>
  <path class="lk-axis" d="M${X0} ${Y1 - 4}V${Y0}H${X1}"/>
  <text class="lk-tick" x="${X0 - 5}" y="${py(1) + 4}" text-anchor="end">1.0</text>
  <text class="lk-tick" x="${X0 - 5}" y="${py(0.5) + 4}" text-anchor="end">0.5</text>
  <text class="lk-tick" x="${X0 - 5}" y="${Y0 + 4}" text-anchor="end">0</text>
  ${ticks.map(([x, t]) => `<text class="lk-tick" x="${x.toFixed(1)}" y="${Y0 + 16}" text-anchor="middle">${t}</text>`).join('')}
  <text class="lk-plot-label" x="${X1}" y="${Y0 + 34}" text-anchor="end">${xlabel}</text>`;

export default function mount(root, props, ctx) {
  props = props && typeof props === 'object' ? props : {};
  ctx = ctx || {};
  const uid = 'cou' + Math.random().toString(36).slice(2, 8);
  const odd = (n) => { const m = Math.round(clamp(n, 1, 15)); return m % 2 ? m : m - 1; };
  const q0 = num(props.q, 0.5, 0.05, 0.95);
  const st = {
    view: props.view === 'voting' ? 'voting' : 'review',
    k: Math.round(num(props.k, 3, 1, 10)), q: q0, s: num(props.s, 0.3, 0, 0.9),
    out: props.outsider === true, q2: num(props.q2, q0, 0.05, 0.95), q2Set: given(props.q2),
    n: odd(num(props.n, 5, 1, 15)), e: num(props.e, 0.7, 0, 1), pe: num(props.pe, 0.9, 0.05, 1), ph: num(props.ph, 0.3, 0, 0.95),
  };
  let reported = false;

  root.innerHTML = `<div class="lab-council"><div class="lk-pad lk-field">
      <span class="lk-label" id="${uid}-vl">Question</span>
      <div class="lk-seg" role="radiogroup" aria-labelledby="${uid}-vl">
        <label><input type="radio" name="${uid}-view" value="review"${st.view === 'review' ? ' checked' : ''}><span>Reviewers</span></label>
        <label><input type="radio" name="${uid}-view" value="voting"${st.view === 'voting' ? ' checked' : ''}><span>Voting</span></label>
      </div></div>
    <div data-view></div></div>`;
  const view = root.querySelector('[data-view]');
  const $ = (sel) => view.querySelector(sel);

  function build() {
    const controls = st.view === 'review'
      ? `${stepper(uid, 'k', 'Reviewers <i>k</i>', st.k, 'Fewer reviewers', 'More reviewers')}${slider('q', st.q)}${slider('s', st.s)}
        <div class="lk-field"><label class="lk-toggle"><input type="checkbox" role="switch" data-out${st.out ? ' checked' : ''}>
          <span class="lk-toggle-track" aria-hidden="true"></span>
          <span>Replace one reviewer with one outside the blind spot <span class="lk-toggle-state" data-outstate></span></span></label></div>
        ${slider('q2', st.q2, !st.out)}`
      : `${stepper(uid, 'n', 'Voters <i>n</i> (odd)', st.n, 'Two fewer voters', 'Two more voters')}${slider('e', st.e)}${slider('pe', st.pe)}${slider('ph', st.ph)}`;
    view.innerHTML = `<div class="lk-cols">
        <div class="lk-panel"><div class="lk-fields">${controls}</div></div>
        <div class="lk-panel lk-stack">
          <p class="lk-status" role="status" aria-live="polite" data-status></p>
          <div data-out-box class="lk-stack"></div>
        </div>
        <div class="lk-panel lk-span-all" data-plot></div>
        <p class="lk-note lk-span-all">${st.view === 'review'
    ? '<b>Our model.</b> A share <i>s</i> of defects is invisible to every reviewer of one kind (same model, same context, same brief). On the rest, each reviewer catches a defect independently with probability <i>q</i>. The outside reviewer catches any defect with probability <i>q</i><sub>2</sub>, independently of the others.'
    : '<b>Our model.</b> Voters are independent only given the question type. On an easy question each is right with probability <i>p</i><sub>easy</sub>, on a hard one with <i>p</i><sub>hard</sub>. The Condorcet figure treats every vote as an independent draw at the average accuracy, which is the wrong model for this mix.'}</p>
      </div>`;
    render();
  }

  function renderReview() {
    const { k, q, s, out, q2 } = st;
    const fam = caught(k, q, s), mix = caughtWithOutsider(k, q, s, q2), naive = naiveIndependent(k, q, s), now = out ? mix : fam;
    const px = (i) => X0 + 12 + ((i - 1) / 9) * (X1 - X0 - 24);
    const A = [], B = [], N = [];
    for (let i = 1; i <= 10; i += 1) { A.push([px(i), py(caught(i, q, s))]); B.push([px(i), py(caughtWithOutsider(i, q, s, q2))]); N.push([px(i), py(naiveIndependent(i, q, s))]); }
    $('[data-outstate]').textContent = out ? 'on' : 'off';
    $('input[data-k="q2"]').disabled = !out;
    $('input[data-k="q2"]').closest('.lk-slider').querySelector('output').textContent = fx(q2, 2);
    $('[data-status]').innerHTML = out
      ? `<b>${k - 1}</b> in-family ${k - 1 === 1 ? 'reviewer' : 'reviewers'} plus <b>1</b> outside catch a defect with probability <b>${fx(mix, 4)}</b>. The same seat filled in-family gives ${fx(fam, 4)}.`
      : `<b>${k}</b> ${k === 1 ? 'reviewer' : 'reviewers'} of one kind catch a defect with probability <b>${fx(fam, 4)}</b>. No number of them passes <b>${fx(1 - s, 2)}</b>.`;
    $('[data-out-box]').innerHTML = `<div class="lk-readouts">
        ${readout('P(caught)', fx(now, 4), out ? `${k - 1} in-family + 1 outside` : `${k} in-family`, 'is-mark')}
        ${readout('Ceiling 1 &minus; s', fx(1 - s, 4), out ? `with the outsider: ${fx(ceiling(s, q2), 4)}` : 'in-family limit as k grows', '', true)}
        ${readout('If misses were independent', fx(naive, 4), `1 &minus; (1 &minus; q(1 &minus; s))<sup>k</sup>, ${k} in-family`, '', true)}
        ${readout(out ? 'All in-family instead' : 'With one outsider instead', fx(out ? fam : mix, 4), `difference ${fx(mix - fam, 4)}`, '', true)}
      </div>
      <div class="lk-stack lk-stack--tight lk-mono lab-council-eq">
        <span>in-family: (1-s)(1-(1-q)<sup>k</sup>) = ${fx(1 - s, 2)} &times; (1 - ${fx(1 - q, 2)}<sup>${k}</sup>) = ${fx(fam, 4)}</span>
        <span>with outsider: (1-s)(1-(1-q)<sup>k-1</sup>(1-q<sub>2</sub>)) + s q<sub>2</sub> = ${fx(1 - s, 2)} &times; (1 - ${fx(1 - q, 2)}<sup>${k - 1}</sup> &times; ${fx(1 - q2, 2)}) + ${fx(s, 2)} &times; ${fx(q2, 2)} = ${fx(mix, 4)}</span>
        <span>if independent: 1-(1-q(1-s))<sup>k</sup> = 1 - ${fx(1 - q * (1 - s), 3)}<sup>${k}</sup> = ${fx(naive, 4)}</span>
      </div>`;
    $('[data-plot]').innerHTML = `<p class="lk-panel-head"><b>P(caught) against k</b><span class="lk-hint">q = ${fx(q, 2)}, s = ${fx(s, 2)}, q<sub>2</sub> = ${fx(q2, 2)}</span></p>
      <svg class="lk-plot" viewBox="0 0 320 190" role="img" aria-label="Reviewers k from 1 to 10. In-family: ${fx(caught(1, q, s), 3)} to ${fx(caught(10, q, s), 3)}, under the ceiling ${fx(1 - s, 2)}. With one outsider: ${fx(caughtWithOutsider(1, q, s, q2), 3)} to ${fx(caughtWithOutsider(10, q, s, q2), 3)}. If misses were independent: ${fx(naiveIndependent(1, q, s), 3)} to ${fx(naiveIndependent(10, q, s), 3)}. Current k = ${k}: ${fx(now, 4)}.">
        ${frame([[px(1), 1], [px(5), 5], [px(10), 10]], 'reviewers k')}
        <path class="lk-ref" d="M${X0} ${py(1 - s).toFixed(1)}H${X1}"/>
        <path class="lk-series lk-series--3" d="${path(N)}"/>
        <path class="lk-series lk-series--2" d="${path(B)}"/>${dots(B, 'lk-marker--open')}
        <path class="lk-series" d="${path(A)}"/>${dots(A)}
        <circle class="lk-marker" cx="${px(k).toFixed(1)}" cy="${py(now).toFixed(1)}" r="5"/>
      </svg>
      <ul class="lk-key" aria-hidden="true"><li><i class="lk-sw--a"></i>k in-family (solid)</li><li><i class="lk-sw--b"></i>k &minus; 1 in-family + 1 outside (dashed)</li><li><i class="lk-sw--d"></i>if misses were independent (dotted)</li><li><i class="lk-sw--mark"></i>current k</li><li><i class="lk-sw--none"></i>level line: ceiling 1 &minus; s = ${fx(1 - s, 2)}</li></ul>`;
  }

  function renderVoting() {
    const { n, e, pe, ph } = st;
    const one = singleVoter(e, pe, ph), maj = majorityMix(n, e, pe, ph), con = majority(n, one), lim = majorityLimit(e, pe, ph);
    const px = (i) => X0 + 12 + ((i - 1) / 14) * (X1 - X0 - 24);
    const M = [], C = [];
    for (let i = 1; i <= 15; i += 2) { M.push([px(i), py(majorityMix(i, e, pe, ph))]); C.push([px(i), py(majority(i, one))]); }
    const d = maj - one;
    $('[data-status]').innerHTML = `A majority of <b>${n}</b> is right on <b>${fx(maj, 4)}</b> of questions. One voter is right on ${fx(one, 4)}. `
      + (Math.abs(d) < 0.00005 ? 'Voting changes nothing here.' : d > 0 ? `Voting adds ${fx(d, 4)}.` : `Voting loses ${fx(-d, 4)}.`)
      + ` Independent voters at the same average would reach ${fx(con, 4)}.`;
    $('[data-out-box]').innerHTML = `<div class="lk-readouts">
        ${readout('Majority accuracy', fx(maj, 4), `${n} ${n === 1 ? 'voter' : 'voters'}, this mix`, 'is-mark')}
        ${readout('Single voter', fx(one, 4), 'e p<sub>easy</sub> + (1 &minus; e) p<sub>hard</sub>', '', true)}
        ${readout('If votes were independent', fx(con, 4), `Condorcet: B(${n}, ${fx(one, 3)})`, '', true)}
        ${readout('Majority as n grows', fx(lim, 4), 'each type goes to 1 or 0 by its side of 0.5', '', true)}
      </div>
      <div class="lk-stack lk-stack--tight lk-mono lab-council-eq">
        <span>B(n, p) = P(more than n/2 of n are right) = &Sigma;<sub>j &gt; n/2</sub> C(n, j) p<sup>j</sup>(1-p)<sup>n-j</sup></span>
        <span>majority: e B(n, p<sub>easy</sub>) + (1-e) B(n, p<sub>hard</sub>) = ${fx(e, 2)} &times; ${fx(majority(n, pe), 4)} + ${fx(1 - e, 2)} &times; ${fx(majority(n, ph), 4)} = ${fx(maj, 4)}</span>
        <span>single: ${fx(e, 2)} &times; ${fx(pe, 2)} + ${fx(1 - e, 2)} &times; ${fx(ph, 2)} = ${fx(one, 4)}</span>
        <span>if independent: B(${n}, ${fx(one, 3)}) = ${fx(con, 4)}</span>
      </div>`;
    $('[data-plot]').innerHTML = `<p class="lk-panel-head"><b>Majority accuracy against n</b><span class="lk-hint">e = ${fx(e, 2)}, p<sub>easy</sub> = ${fx(pe, 2)}, p<sub>hard</sub> = ${fx(ph, 2)}</span></p>
      <svg class="lk-plot" viewBox="0 0 320 190" role="img" aria-label="Voters n from 1 to 15, odd. Majority accuracy on this mix: ${fx(majorityMix(1, e, pe, ph), 3)} to ${fx(majorityMix(15, e, pe, ph), 3)}, limit ${fx(lim, 3)}. Independent voters at the same average: ${fx(majority(1, one), 3)} to ${fx(majority(15, one), 3)}. Current n = ${n}: ${fx(maj, 4)}.">
        ${frame([[px(1), 1], [px(5), 5], [px(9), 9], [px(15), 15]], 'voters n')}
        <path class="lk-ref" d="M${X0} ${py(lim).toFixed(1)}H${X1}"/>
        <path class="lk-series lk-series--2" d="${path(C)}"/>${dots(C, 'lk-marker--open')}
        <path class="lk-series" d="${path(M)}"/>${dots(M)}
        <circle class="lk-marker" cx="${px(n).toFixed(1)}" cy="${py(maj).toFixed(1)}" r="5"/>
      </svg>
      <ul class="lk-key" aria-hidden="true"><li><i class="lk-sw--a"></i>majority on this mix (solid)</li><li><i class="lk-sw--b"></i>independent voters at the same average (dashed)</li><li><i class="lk-sw--mark"></i>current n</li><li><i class="lk-sw--none"></i>level line: limit ${fx(lim, 2)}</li></ul>`;
  }

  function render() {
    if (st.view === 'review') renderReview(); else renderVoting();
    view.querySelectorAll('.lk-stepper').forEach((box) => {
      const key = box.dataset.k, [lo, hi] = key === 'k' ? [1, 10] : [1, 15];
      box.querySelector('output').textContent = st[key];
      box.querySelector('[data-step="down"]').disabled = st[key] <= lo;
      box.querySelector('[data-step="up"]').disabled = st[key] >= hi;
    });
  }
  function touched() {
    if (!reported && typeof ctx.onEvent === 'function') { reported = true; ctx.onEvent('done', { lab: 'council', view: st.view }); }
  }

  function onInput(e) {
    const t = e.target;
    if (t.matches('input[type="radio"]')) { st.view = t.value; build(); return; }
    if (t.matches('input[data-out]')) { st.out = t.checked; render(); touched(); return; }
    if (!t.matches('input[data-k]')) return;
    const key = t.dataset.k, [, min, max] = SL[key];
    st[key] = clamp(Number(t.value), min, max);
    if (key === 'q2') st.q2Set = true;
    if (key === 'q' && !st.q2Set) { st.q2 = st.q; $('input[data-k="q2"]').value = st.q2; }   // q2 follows q until it is set by hand
    t.closest('.lk-slider').querySelector('output').textContent = fx(st[key], 2);
    render(); touched();
  }
  function onClick(e) {
    const btn = e.target.closest('button[data-step]');
    if (!btn || btn.disabled) return;
    const key = btn.parentElement.dataset.k, dir = btn.dataset.step === 'up' ? 1 : -1;
    if (key === 'k') st.k = clamp(st.k + dir, 1, 10); else st.n = clamp(st.n + 2 * dir, 1, 15);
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
