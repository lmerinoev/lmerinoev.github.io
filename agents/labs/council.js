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

const SL = {   // slider specs: [label, min, max, step]
  q: ['Catch rate q of one reviewer', 0.05, 0.95, 0.05],
  s: ['Shared blind-spot share s', 0, 0.9, 0.05],
  q2: ['Outside reviewer catch rate q\u2082', 0.05, 0.95, 0.05],
  e: ['Share of easy questions e', 0, 1, 0.05],
  pe: ['Voter accuracy on easy questions', 0.05, 1, 0.05],
  ph: ['Voter accuracy on hard questions', 0, 0.95, 0.05],
};
const slider = (uid, key, v, off = false) => {
  const [label, min, max, step] = SL[key], id = `${uid}-${key}`;
  return `<div class="form-group">
    <div class="form-group-header d-flex flex-justify-between flex-items-baseline"><label for="${id}">${label}</label><output for="${id}" class="text-mono">${fx(v, 2)}</output></div>
    <div class="form-group-body"><input type="range" id="${id}" data-k="${key}" min="${min}" max="${max}" step="${step}" value="${v}"${off ? ' disabled' : ''}>
      <div class="d-flex flex-justify-between f6 fgColor-muted text-mono" aria-hidden="true"><span>${fx(min, 2)}</span><span>${fx(max, 2)}</span></div></div></div>`;
};
const stepper = (uid, key, label, v, less, more) => `<div class="form-group"><div class="form-group-header"><span class="text-bold" id="${uid}-${key}">${label}</span></div>
  <div class="form-group-body"><div class="input-group lab-stepper" role="group" aria-labelledby="${uid}-${key}" data-stepper data-k="${key}">
    <span class="input-group-button"><button class="btn" type="button" data-step="down" aria-label="${less}">${oct('dash')}</button></span>
    <output class="form-control text-mono text-center">${v}</output>
    <span class="input-group-button"><button class="btn" type="button" data-step="up" aria-label="${more}">${oct('plus')}</button></span></div></div></div>`;
const toggle = (uid, key, label, on) => `<div class="form-group lab-toggle"><div class="d-flex flex-items-center flex-justify-between">
  <span class="text-bold" id="${uid}-${key}">${label}</span>
  <div class="ToggleSwitch ToggleSwitch--statusAtEnd${on ? ' ToggleSwitch--checked' : ''}">
    <span class="ToggleSwitch-status" aria-hidden="true"><span class="ToggleSwitch-statusOn">On</span><span class="ToggleSwitch-statusOff">Off</span></span>
    <button class="ToggleSwitch-track" type="button" aria-pressed="${on}" aria-labelledby="${uid}-${key}" data-toggle="${key}">
      <div class="ToggleSwitch-icons" aria-hidden="true">
        <div class="ToggleSwitch-lineIcon"><svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path fill-rule="evenodd" d="M6 1a.75.75 0 0 1 .75.75v8.5a.75.75 0 0 1-1.5 0v-8.5A.75.75 0 0 1 6 1Z"/></svg></div>
        <div class="ToggleSwitch-circleIcon"><svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path fill-rule="evenodd" d="M6 2a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM.5 6a5.5 5.5 0 1 1 11 0 5.5 5.5 0 0 1-11 0Z"/></svg></div>
      </div><div class="ToggleSwitch-knob"></div></button></div></div></div>`;

// plot geometry: the viewBox is as wide as the chart box in CSS pixels, so text stays at 12px
let X1 = 310, W = 320;
const X0 = 40, Y0 = 156, Y1 = 22, H = 196;
const py = (v) => Y0 - clamp(v, 0, 1) * (Y0 - Y1);
const path = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
const dots = (pts, cls) => pts.map(([x, y]) => `<circle class="chart-dot ${cls}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.5"/>`).join('');
const frame = (ticks, xlabel, ylabel) => `<path class="chart-grid" d="M${X0} ${py(1)}H${X1}M${X0} ${py(0.75)}H${X1}M${X0} ${py(0.5)}H${X1}M${X0} ${py(0.25)}H${X1}"/>
  <path class="chart-axis" d="M${X0} ${Y0}H${X1}"/>
  ${[1, 0.75, 0.5, 0.25, 0].map((t) => `<text class="chart-tick" x="${X0 - 8}" y="${py(t) + 4}" text-anchor="end">${t.toFixed(2)}</text>`).join('')}
  ${ticks.map(([x, t]) => `<text class="chart-tick" x="${x.toFixed(1)}" y="${Y0 + 18}" text-anchor="middle">${t}</text>`).join('')}
  <text class="chart-label" x="${(X0 + X1) / 2}" y="${Y0 + 36}" text-anchor="middle">${xlabel}</text>
  <text class="chart-label" x="0" y="10">${ylabel}</text>`;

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

  root.innerHTML = `<div class="lab-council">
    ${seg(uid, 'Question', [['review', 'Reviewers'], ['voting', 'Voting']], st.view)}
    <div data-view></div></div>`;
  const view = root.querySelector('[data-view]');
  const $ = (sel) => view.querySelector(sel);

  function build() {
    const controls = st.view === 'review'
      ? `${stepper(uid, 'k', 'Reviewers k', st.k, 'Fewer reviewers', 'More reviewers')}${slider(uid, 'q', st.q)}${slider(uid, 's', st.s)}
        ${toggle(uid, 'out', 'Replace one reviewer with one outside the blind spot', st.out)}
        ${slider(uid, 'q2', st.q2, !st.out)}`
      : `${stepper(uid, 'n', 'Voters n (odd)', st.n, 'Two fewer voters', 'Two more voters')}${slider(uid, 'e', st.e)}${slider(uid, 'pe', st.pe)}${slider(uid, 'ph', st.ph)}`;
    view.innerHTML = `<div class="lk-cols">
        <section class="Box" aria-labelledby="${uid}-ph"><div class="Box-header"><h3 class="Box-title" id="${uid}-ph">Parameters</h3></div>
          <div class="Box-body lab-form">${controls}</div></section>
        <section class="Box" aria-labelledby="${uid}-rh"><div class="Box-header"><h3 class="Box-title" id="${uid}-rh">Results</h3></div>
          <div class="Box-body"><p class="lab-status" role="status" aria-live="polite" data-status></p><div data-out-box></div></div>
          <details class="Box-footer lab-working"><summary>Show the working</summary><div class="text-mono f6 mt-2" data-eq></div></details></section>
        <section class="Box lk-span-all" aria-labelledby="${uid}-ch"><div class="Box-header d-flex flex-items-center flex-justify-between flex-wrap">
          <h3 class="Box-title" id="${uid}-ch" data-chart-title></h3><span class="f6 fgColor-muted text-mono" data-chart-meta></span></div>
          <div class="Box-body" data-plot></div></section>
        <div class="flash lk-span-all">${oct('info')}<span>${st.view === 'review'
    ? '<strong>Our model.</strong> A share s of defects is invisible to every reviewer of one kind (same model, same context, same brief). On the rest, each reviewer catches a defect independently with probability q. The outside reviewer catches any defect with probability q\u2082, independently of the others.'
    : '<strong>Our model.</strong> Voters are independent only given the question type. On an easy question each is right with probability p<sub>easy</sub>, on a hard one with p<sub>hard</sub>. The Condorcet figure treats every vote as an independent draw at the average accuracy, which is the wrong model for this mix.'}</span></div>
      </div>`;
    render();
  }

  function sizePlot() {
    const host = view.querySelector('[data-plot]'), w = host ? host.clientWidth - 32 : 0;
    W = w > 0 ? Math.max(160, Math.round(w)) : 320; X1 = W - 12;
  }
  const svg = (label, body) => `<svg class="lab-chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${label}">${body}</svg>`;

  function renderReview() {
    const { k, q, s, out, q2 } = st;
    const fam = caught(k, q, s), mix = caughtWithOutsider(k, q, s, q2), naive = naiveIndependent(k, q, s), now = out ? mix : fam;
    const px = (i) => X0 + 12 + ((i - 1) / 9) * (X1 - X0 - 24);
    const A = [], B = [], N = [];
    for (let i = 1; i <= 10; i += 1) { A.push([px(i), py(caught(i, q, s))]); B.push([px(i), py(caughtWithOutsider(i, q, s, q2))]); N.push([px(i), py(naiveIndependent(i, q, s))]); }
    $('input[data-k="q2"]').disabled = !out;
    $('input[data-k="q2"]').closest('.form-group').querySelector('output').textContent = fx(q2, 2);
    $('[data-status]').innerHTML = out
      ? `${k - 1} in-family ${k - 1 === 1 ? 'reviewer' : 'reviewers'} plus 1 outside catch a defect with probability <strong>${fx(mix, 4)}</strong>. The same seat filled in-family gives ${fx(fam, 4)}.`
      : `${k} ${k === 1 ? 'reviewer' : 'reviewers'} of one kind catch a defect with probability <strong>${fx(fam, 4)}</strong>. No number of them passes ${fx(1 - s, 2)}. <span class="Label Label--attention">Capped at ${fx(1 - s, 2)}</span>`;
    $('[data-out-box]').innerHTML = table('Review results',
      row('P(caught)', fx(now, 4), out ? `${k - 1} in-family + 1 outside` : `${k} in-family`, true)
      + row('Ceiling 1 &minus; s', fx(1 - s, 4), out ? `with the outsider: ${fx(ceiling(s, q2), 4)}` : 'in-family limit as k grows')
      + row('If misses were independent', fx(naive, 4), `1 &minus; (1 &minus; q(1 &minus; s))<sup>k</sup>, ${k} in-family`)
      + row(out ? 'All in-family instead' : 'With one outsider instead', fx(out ? fam : mix, 4), `difference ${fx(mix - fam, 4)}`));
    $('[data-eq]').innerHTML = `<div>in-family: (1-s)(1-(1-q)<sup>k</sup>) = ${fx(1 - s, 2)} &times; (1 - ${fx(1 - q, 2)}<sup>${k}</sup>) = ${fx(fam, 4)}</div>
        <div>with outsider: (1-s)(1-(1-q)<sup>k-1</sup>(1-q<sub>2</sub>)) + s q<sub>2</sub> = ${fx(1 - s, 2)} &times; (1 - ${fx(1 - q, 2)}<sup>${k - 1}</sup> &times; ${fx(1 - q2, 2)}) + ${fx(s, 2)} &times; ${fx(q2, 2)} = ${fx(mix, 4)}</div>
        <div>if independent: 1-(1-q(1-s))<sup>k</sup> = 1 - ${fx(1 - q * (1 - s), 3)}<sup>${k}</sup> = ${fx(naive, 4)}</div>`;
    $('[data-chart-title]').textContent = 'P(caught) by number of reviewers';
    $('[data-chart-meta]').innerHTML = `q = ${fx(q, 2)}, s = ${fx(s, 2)}, q<sub>2</sub> = ${fx(q2, 2)}`;
    $('[data-plot]').innerHTML = svg(`Reviewers k from 1 to 10. In-family: ${fx(caught(1, q, s), 3)} to ${fx(caught(10, q, s), 3)}, under the ceiling ${fx(1 - s, 2)}. With one outsider: ${fx(caughtWithOutsider(1, q, s, q2), 3)} to ${fx(caughtWithOutsider(10, q, s, q2), 3)}. If misses were independent: ${fx(naiveIndependent(1, q, s), 3)} to ${fx(naiveIndependent(10, q, s), 3)}. Current k = ${k}: ${fx(now, 4)}.`, `
        ${frame([[px(1), 1], [px(5), 5], [px(10), 10]], 'Reviewers k', 'P(caught)')}
        <path class="chart-ref" d="M${X0} ${py(1 - s).toFixed(1)}H${X1}"/>
        <path class="chart-line chart-line--3" d="${path(N)}"/>
        <path class="chart-line chart-line--2" d="${path(B)}"/>${dots(B, 'chart-dot--fill2')}
        <path class="chart-line chart-line--1" d="${path(A)}"/>${dots(A, 'chart-dot--fill1')}
        <circle class="chart-dot ${out ? 'chart-dot--2' : 'chart-dot--1'}" cx="${px(k).toFixed(1)}" cy="${py(now).toFixed(1)}" r="5"/>`)
      + legend([['chart-key--1', 'k in-family'], ['chart-key--2', 'k &minus; 1 in-family + 1 outside (dashed)'], ['chart-key--3', 'If misses were independent (dotted)'], ['chart-key--ref', `Ceiling 1 &minus; s = ${fx(1 - s, 2)}`], [out ? 'chart-key--dot chart-key--dot2' : 'chart-key--dot', `Current k = ${k}`]]);
  }

  function renderVoting() {
    const { n, e, pe, ph } = st;
    const one = singleVoter(e, pe, ph), maj = majorityMix(n, e, pe, ph), con = majority(n, one), lim = majorityLimit(e, pe, ph);
    const px = (i) => X0 + 12 + ((i - 1) / 14) * (X1 - X0 - 24);
    const M = [], C = [];
    for (let i = 1; i <= 15; i += 2) { M.push([px(i), py(majorityMix(i, e, pe, ph))]); C.push([px(i), py(majority(i, one))]); }
    const d = maj - one;
    $('[data-status]').innerHTML = `A majority of ${n} is right on <strong>${fx(maj, 4)}</strong> of questions. One voter is right on ${fx(one, 4)}. `
      + (Math.abs(d) < 0.00005 ? 'Voting changes nothing here.' : d > 0 ? `Voting adds ${fx(d, 4)}.` : `Voting loses ${fx(-d, 4)}.`)
      + ` Independent voters at the same average would reach ${fx(con, 4)}.`
      + (Math.abs(d) < 0.00005 ? '' : d > 0 ? ' <span class="Label Label--success">Voting helps</span>' : ' <span class="Label Label--danger">Voting hurts</span>');
    $('[data-out-box]').innerHTML = table('Voting results',
      row('Majority accuracy', fx(maj, 4), `${n} ${n === 1 ? 'voter' : 'voters'}, this mix`, true)
      + row('Single voter', fx(one, 4), 'e p<sub>easy</sub> + (1 &minus; e) p<sub>hard</sub>')
      + row('If votes were independent', fx(con, 4), `Condorcet: B(${n}, ${fx(one, 3)})`)
      + row('Majority as n grows', fx(lim, 4), 'each type goes to 1 or 0 by its side of 0.5'));
    $('[data-eq]').innerHTML = `<div>B(n, p) = P(more than n/2 of n are right) = &Sigma;<sub>j &gt; n/2</sub> C(n, j) p<sup>j</sup>(1-p)<sup>n-j</sup></div>
        <div>majority: e B(n, p<sub>easy</sub>) + (1-e) B(n, p<sub>hard</sub>) = ${fx(e, 2)} &times; ${fx(majority(n, pe), 4)} + ${fx(1 - e, 2)} &times; ${fx(majority(n, ph), 4)} = ${fx(maj, 4)}</div>
        <div>single: ${fx(e, 2)} &times; ${fx(pe, 2)} + ${fx(1 - e, 2)} &times; ${fx(ph, 2)} = ${fx(one, 4)}</div>
        <div>if independent: B(${n}, ${fx(one, 3)}) = ${fx(con, 4)}</div>`;
    $('[data-chart-title]').textContent = 'Majority accuracy by number of voters';
    $('[data-chart-meta]').innerHTML = `e = ${fx(e, 2)}, p<sub>easy</sub> = ${fx(pe, 2)}, p<sub>hard</sub> = ${fx(ph, 2)}`;
    $('[data-plot]').innerHTML = svg(`Voters n from 1 to 15, odd. Majority accuracy on this mix: ${fx(majorityMix(1, e, pe, ph), 3)} to ${fx(majorityMix(15, e, pe, ph), 3)}, limit ${fx(lim, 3)}. Independent voters at the same average: ${fx(majority(1, one), 3)} to ${fx(majority(15, one), 3)}. Current n = ${n}: ${fx(maj, 4)}.`, `
        ${frame([[px(1), 1], [px(5), 5], [px(9), 9], [px(15), 15]], 'Voters n', 'Accuracy')}
        <path class="chart-ref" d="M${X0} ${py(lim).toFixed(1)}H${X1}"/>
        <path class="chart-line chart-line--2" d="${path(C)}"/>${dots(C, 'chart-dot--fill2')}
        <path class="chart-line chart-line--1" d="${path(M)}"/>${dots(M, 'chart-dot--fill1')}
        <circle class="chart-dot chart-dot--1" cx="${px(n).toFixed(1)}" cy="${py(maj).toFixed(1)}" r="5"/>`)
      + legend([['chart-key--1', 'Majority on this mix'], ['chart-key--2', 'Independent voters at the same average (dashed)'], ['chart-key--ref', `Limit ${fx(lim, 2)}`], ['chart-key--dot', `Current n = ${n}`]]);
  }

  function render() {
    sizePlot();
    if (st.view === 'review') renderReview(); else renderVoting();
    view.querySelectorAll('[data-stepper]').forEach((box) => {
      const key = box.dataset.k, [lo, hi] = key === 'k' ? [1, 10] : [1, 15];
      box.querySelector('output').textContent = st[key];
      box.querySelector('[data-step="down"]').disabled = st[key] <= lo;
      box.querySelector('[data-step="up"]').disabled = st[key] >= hi;
    });
    view.querySelectorAll('[data-toggle]').forEach((b) => {
      b.setAttribute('aria-pressed', String(st.out)); b.closest('.ToggleSwitch').classList.toggle('ToggleSwitch--checked', st.out);
    });
  }
  function touched() {
    if (!reported && typeof ctx.onEvent === 'function') { reported = true; ctx.onEvent('done', { lab: 'council', view: st.view }); }
  }

  function onInput(e) {
    const t = e.target;
    if (!t.matches('input[data-k]')) return;
    const key = t.dataset.k, [, min, max] = SL[key];
    st[key] = clamp(Number(t.value), min, max);
    if (key === 'q2') st.q2Set = true;
    if (key === 'q' && !st.q2Set) { st.q2 = st.q; $('input[data-k="q2"]').value = st.q2; }   // q2 follows q until it is set by hand
    t.closest('.form-group').querySelector('output').textContent = fx(st[key], 2);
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
    if (e.target.closest('button[data-toggle]')) { st.out = !st.out; render(); touched(); return; }
    const btn = e.target.closest('button[data-step]');
    if (!btn || btn.disabled) return;
    const box = btn.closest('[data-stepper]'), key = box.dataset.k, dir = btn.dataset.step === 'up' ? 1 : -1;
    if (key === 'k') st.k = clamp(st.k + dir, 1, 10); else st.n = clamp(st.n + 2 * dir, 1, 15);
    render(); touched();
    if (btn.disabled) box.querySelector('button:not(:disabled)').focus();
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
