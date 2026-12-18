// Kit demo: every lab kit primitive in one small working lab. It is the reference implementation
// for LABKIT.md and the lab the tests mount. Model: a chain of n steps at per-step reliability p,
// each step retried up to k times, so step success is 1-(1-p)^k and the task succeeds with that to the n.
export const title = 'Kit demo';
export default function mount(root, props, ctx) {
  const id = 'kd' + Math.random().toString(36).slice(2, 7);
  const s = { p: props.p ?? 0.95, n: props.n ?? 20, k: props.k ?? 1, view: 'chain', verify: true, step: 0 };
  const f3 = x => x.toFixed(3), step = () => 1 - (1 - s.p) ** (s.verify ? s.k : 1), task = n => step() ** n;
  root.innerHTML = `
    <p class="lk-task"><b>Task:</b> a chain of <span data-o="n"></span> steps. <b>Done when:</b> every step succeeds.</p>
    <div class="lk-cols">
      <div class="lk-panel lk-stack">
        <div class="lk-fields">
          <label class="lk-slider"><span class="lk-label">Per-step reliability p</span><output data-o="p"></output>
            <input type="range" min="0.5" max="1" step="0.005" data-i="p"><span class="lk-scale" aria-hidden="true"><span>0.50</span><span>0.75</span><span>1.00</span></span></label>
          <div class="lk-field"><span class="lk-label" id="${id}k">Attempts per step k</span>
            <div class="lk-stepper" role="group" aria-labelledby="${id}k"><button type="button" data-step="down" aria-label="Fewer attempts">-</button><output data-o="k" aria-live="polite"></output><button type="button" data-step="up" aria-label="More attempts">+</button></div></div>
          <div class="lk-field"><span class="lk-label" id="${id}v">View</span>
            <div class="lk-seg" role="radiogroup" aria-labelledby="${id}v"><label><input type="radio" name="${id}" value="chain" checked><span>Chain</span></label><label><input type="radio" name="${id}" value="lanes"><span>Lanes</span></label><label><input type="radio" name="${id}" value="trace"><span>Trace</span></label></div></div>
          <label class="lk-toggle"><input type="checkbox" role="switch" checked data-i="verify"><span class="lk-toggle-track" aria-hidden="true"></span><span>Retry on a failed check <span class="lk-toggle-state" data-o="verify"></span></span></label>
        </div>
        <div class="lk-readouts"><div class="lk-readout"><span class="lk-label">Step succeeds</span><strong class="lk-value lk-value--s" data-o="ps"></strong><span class="lk-unit">per step</span></div>
          <div class="lk-readout is-mark"><span class="lk-label">Task succeeds</span><strong class="lk-value" data-o="pt"></strong><span class="lk-unit">of runs</span></div></div>
        <div role="img" data-o="meter"><div class="lk-meter-head"><b>Where runs end</b><span data-o="mread"></span></div>
          <div class="lk-meter-bar" aria-hidden="true"><span class="lk-meter-seg lk-sw--a" data-o="m1"></span><span class="lk-meter-seg lk-sw--mark" data-o="m2"></span><span class="lk-meter-seg lk-sw--b" data-o="m3"></span></div>
          <div class="lk-meter-scale" aria-hidden="true"><span>0</span><span>25%</span><span>50%</span><span>75%</span><span>100%</span></div>
          <ul class="lk-key" aria-hidden="true"><li><i class="lk-sw--a"></i>clean without retries</li><li><i class="lk-sw--mark"></i>rescued by a retry</li><li><i class="lk-sw--b"></i>failed</li></ul></div>
        <p class="lk-note" data-o="note"></p>
      </div>
      <div class="lk-panel lk-stack" data-o="view"></div>
      <div class="lk-panel lk-span-all"><p class="lk-panel-head"><b>P(task) against steps</b><span class="lk-hint">dashed: without retries</span></p><div data-o="plot"></div></div>
    </div>
    <div class="lk-controls lk-controls--sticky"><p class="lk-status" role="status" aria-live="polite" data-o="status"></p>
      <button class="btn btn-primary" type="button" data-a="step">Step</button><button class="btn" type="button" data-a="more">Add 5 steps</button><button class="btn btn-invisible" type="button" data-a="clear">Rewind</button></div>`;
  const o = k => root.querySelector(`[data-o="${k}"]`);
  const X = n => 36 + (n / 50) * 274, Y = v => 150 - v * 130;
  const line = fn => Array.from({ length: 51 }, (_, n) => `${n ? 'L' : 'M'}${X(n).toFixed(1)} ${Y(fn(n)).toFixed(1)}`).join('');
  const views = {
    chain: () => `<ol class="lk-flow lk-flow--loop" aria-label="One step with a retry"><li class="lk-flow-back ${s.step % 3 === 2 && s.verify ? 'is-live' : ''}" style="--from:0;--to:2" aria-hidden="true"><span>retry</span></li>
      ${['Attempt the step', 'Check the result', 'Accept'].map((t, i) => `<li class="lk-box ${s.step % 3 === i ? 'is-active' : ''} ${i === 1 && !s.verify ? 'is-off' : ''}"><span class="lk-box-n">${i + 1}</span><span class="lk-box-name">${t}</span><span class="lk-box-val">${[`p = ${f3(s.p)}`, s.verify ? `up to ${s.k} tries` : 'skipped', `${f3(step())} per step`][i]}</span></li>`).join('')}
      <li class="lk-box lk-box--terminal"><span class="lk-box-name">Next step</span></li></ol>`,
    lanes: () => `<div class="lk-lanes" style="--cols:12" role="img" aria-label="Three attempts on one step over 12 ticks"><div class="lk-lane"><span class="lk-lane-name">Attempt 1</span><div class="lk-lane-track"><i class="lk-span" style="--from:0;--to:4">run</i><i class="lk-span lk-sw--fail" style="--from:4;--to:5"></i></div></div>
      <div class="lk-lane"><span class="lk-lane-name">Attempt 2</span><div class="lk-lane-track"><i class="lk-span lk-sw--c" style="--from:5;--to:9">run</i><i class="lk-span lk-sw--mark" style="--from:9;--to:10"></i><span class="lk-cursor" style="--at:${(s.step % 12) + 1}"></span></div></div>
      <div class="lk-lane"><span class="lk-lane-name">Checker</span><div class="lk-lane-track"><i class="lk-span lk-sw--b" style="--from:4;--to:5"></i><i class="lk-span lk-sw--b" style="--from:9;--to:10"></i></div></div>
      <div class="lk-lane-axis" aria-hidden="true"><span></span><span><span>0</span><span>6</span><span>12</span></span></div></div>
      <div class="lk-scroll" tabindex="0" role="region" aria-label="Task success by chain length"><table class="lk-table"><caption>P(task)</caption><thead><tr><th scope="col">Steps</th><th scope="col" class="r">No retry</th><th scope="col" class="r">k = ${s.k}</th></tr></thead><tbody>
      ${[10, 20, 50].map(n => `<tr class="${n === s.n ? 'is-active' : ''}"><th scope="row">${n}</th><td class="r">${f3(s.p ** n)}</td><td class="r">${f3(task(n))}</td></tr>`).join('')}</tbody></table></div>`,
    trace: () => s.step ? `<ol class="lk-trace" aria-label="Trace">${Array.from({ length: Math.min(s.step, 8) }, (_, i) => { const j = s.step - Math.min(s.step, 8) + i, st = j === s.step - 1 ? 'is-active' : j % 5 === 2 ? 'is-fail' : j % 4 === 1 ? 'is-warn' : 'is-ok'; return `<li class="${st}"><span class="lk-trace-n">${j + 1}</span><span class="lk-trace-t">step_${j + 1}()${st === 'is-fail' ? ' failed, retried' : st === 'is-warn' ? ' slow' : ''}</span><span class="lk-trace-v">${f3(task(j + 1))}</span></li>`; }).join('')}</ol>` : '<p class="lk-trace-empty">No steps yet. Each press of Step adds a row.</p>',
  };
  function render() {
    const base = s.p ** s.n, t = task(s.n);
    o('n').textContent = s.n; o('p').textContent = f3(s.p); o('k').textContent = s.k; o('verify').textContent = s.verify ? 'on' : 'off';
    root.querySelector('[data-i="p"]').value = s.p; root.querySelector('[data-step="down"]').disabled = s.k <= 1; root.querySelector('[data-step="up"]').disabled = s.k >= 5;
    o('ps').textContent = f3(step()); o('pt').textContent = f3(t);
    o('m1').style.setProperty('--w', base * 100 + '%'); o('m2').style.setProperty('--w', (t - base) * 100 + '%'); o('m3').style.setProperty('--w', (1 - t) * 100 + '%');
    o('mread').textContent = `${(t * 100).toFixed(1)}% finish`; o('meter').setAttribute('aria-label', `${(t * 100).toFixed(1)} percent of runs finish, ${(base * 100).toFixed(1)} percent without any retry`);
    o('note').className = 'lk-note' + (t < 0.5 ? ' lk-note--fail' : t > 0.9 ? ' lk-note--pass' : ''); o('note').innerHTML = `<b>${t < 0.5 ? 'Mostly fails.' : t > 0.9 ? 'Mostly finishes.' : 'A coin with a bias.'}</b> ${s.n} steps at ${f3(step())} each.`;
    o('view').innerHTML = views[s.view]();
    o('plot').innerHTML = `<svg class="lk-plot" viewBox="0 0 320 180" role="img" aria-label="Task success falls from 1 at 0 steps to ${f3(task(50))} at 50 steps"><path class="lk-grid" d="M36 20H310M36 85H310"/><path class="lk-ref" d="M36 ${Y(0.5)}H310"/><path class="lk-fill lk-fill--mark" d="${line(task)}L310 150L36 150Z"/><path class="lk-series lk-series--2" d="${line(n => s.p ** n)}"/><path class="lk-series" d="${line(task)}"/><path class="lk-axis" d="M36 12V150H314"/><circle class="lk-marker" cx="${X(Math.min(s.n, 50))}" cy="${Y(task(Math.min(s.n, 50)))}" r="5"/><text class="lk-tick" x="30" y="24" text-anchor="end">1.0</text><text class="lk-tick" x="30" y="${Y(0.5) + 4}" text-anchor="end">0.5</text><text class="lk-tick" x="30" y="154" text-anchor="end">0</text><text class="lk-tick" x="${X(25)}" y="166" text-anchor="middle">25</text><text class="lk-tick" x="310" y="166" text-anchor="end">50</text><text class="lk-plot-label" x="40" y="176">steps n</text></svg>`;
    o('status').innerHTML = s.step ? `<b>Step ${s.step}.</b> ${f3(task(s.step))} of runs are still clean.` : 'Press <b>Step</b> to walk the chain one step at a time.';
  }
  root.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.i === 'p') s.p = +t.value; else if (t.dataset.i === 'verify') s.verify = t.checked; else if (t.name === id) s.view = t.value;
    render();
  });
  root.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.step) s.k += b.dataset.step === 'up' ? 1 : -1;
    else if (b.dataset.a === 'step') { s.step++; if (s.step === s.n) ctx.onEvent('done', { p: s.p, n: s.n, k: s.k }); }
    else if (b.dataset.a === 'more') s.n = Math.min(50, s.n + 5); else if (b.dataset.a === 'clear') s.step = 0; else return;
    render();
    if (b.dataset.a === 'step') root.querySelector('.is-active')?.scrollIntoView({ block: 'nearest', behavior: ctx.reducedMotion ? 'auto' : 'smooth' });
  });
  render();
  return { destroy() { root.replaceChildren(); } };
}
