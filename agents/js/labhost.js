// Lab host. Wraps a <div class="lab" data-lab> placeholder in the standard frame, shows the predict
// gate, lazy-loads labs/<name>.js (and .css) and calls its mount(root, props, ctx). Used by the app
// and by labs/_dev.html, so a lab looks the same in both. A lab that is not built degrades to a note.
import { esc, reducedMotion } from './dom.js';

export const TITLES = { ladder: 'Pattern ladder', loop: 'Loop stepper', context: 'Context budget', reliability: 'Reliability calculator', brief: 'Brief builder', team: 'Team simulator', council: 'Reviewer council', graph: 'Graph runner', evalstats: 'Eval statistics', trifecta: 'Lethal trifecta', postmortem: 'Trace postmortem', _kit: 'Kit demo' };
const LABS = new URL('../labs/', import.meta.url);
const local = { _kit: new URL('./kitdemo.js', import.meta.url).href };
let assets;

// Which lab files are deployed? The generated sw.js lists every file, so read it once instead of
// probing with requests that would 404. Offline, fall back to what the service worker cached.
async function deployed(file) {
  assets ??= fetch(new URL('../sw.js', import.meta.url)).then(r => (r.ok ? r.text() : ''))
    .then(t => new Set([...t.matchAll(/"\.\/labs\/([\w.-]+)"/g)].map(m => m[1]))).catch(() => new Set());
  const set = await assets;
  if (set.size) return set.has(file);
  try { return !!(await caches.match(new URL(file, LABS).href)); } catch { return false; }
}
function css(name) {
  const href = new URL(name + '.css', LABS).href;
  if (!document.querySelector(`link[href="${href}"]`)) document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href }));
}

/* opts: label ("Lab 4.1"), direct (import without checking, for the dev page), gateDone (bool),
   onGate() when the learner dismisses the gate, onEvent(name, data) passed through to the lab. */
export function hostLab(el, opts = {}) {
  const name = el.dataset.lab, predict = opts.predict ?? el.dataset.predict ?? '';
  let props = {}, mod = null, handle = null, started = false, body;
  try { props = JSON.parse(el.dataset.props || '{}'); } catch { /* keep {} */ }
  const ctx = { get reducedMotion() { return reducedMotion(); }, onEvent: (n, d) => { try { opts.onEvent?.(n, d); } catch { /* never break a lab */ } } };

  const frame = (state, inner, title = TITLES[name] || name) => {
    el.dataset.state = state;
    el.innerHTML = `<header class="lab-head"><h2><span>${esc(opts.label || 'Lab')}</span>${esc(title)}</h2><button class="btn btn-sm lab-reset" type="button" hidden>Reset</button></header>${inner}`;
    el.setAttribute('role', 'group'); el.setAttribute('aria-label', `${opts.label || 'Lab'}: ${title}`);
  };
  const missing = why => frame('missing', `<p class="lab-missing">${esc(why)}</p>`);
  const run = () => {
    try { handle?.destroy?.(); } catch { /* ignore */ }
    body.replaceChildren();
    try { handle = mod.default(body, structuredClone(props), ctx) || null; }
    catch (e) { console.warn(`lab ${name} failed to mount`, e); missing('This lab failed to start. The text around it does not depend on it.'); }
  };
  const open = () => {
    frame('live', `${predict ? `<p class="lab-predict"><b>You predicted:</b> ${esc(predict)}</p>` : ''}<div class="lab-body"></div>`, mod.title);
    body = el.querySelector('.lab-body');
    const reset = el.querySelector('.lab-reset');
    reset.hidden = false; reset.addEventListener('click', run);
    run();
  };
  const start = async () => {
    if (started) return; started = true;
    try {
      const url = local[name] || new URL(name + '.js', LABS).href;
      if (!local[name] && !opts.direct && !(await deployed(name + '.js'))) return missing('This lab is not available yet. The section reads without it.');
      if (!local[name] && (opts.direct || await deployed(name + '.css'))) css(name);
      mod = await import(url);
      if (typeof mod.default !== 'function') throw new Error('no default export');
    } catch (e) { console.warn(`lab ${name} could not be loaded`, e); return missing('This lab is not available yet. The section reads without it.'); }
    if (!predict || opts.gateDone) return open();
    frame('gate', `<div class="lab-gate"><p class="lab-gate-k">Before you start</p><p class="lab-gate-q">${esc(predict)}</p><button class="btn btn-primary" type="button">Open the lab</button></div>`, mod.title);
    el.querySelector('.lab-gate .btn').addEventListener('click', () => { opts.onGate?.(); open(); el.querySelector('.lab-body').setAttribute('tabindex', '-1'); el.querySelector('.lab-body').focus({ preventScroll: true }); });
  };

  let io = null;
  if ('IntersectionObserver' in window && !opts.eager) { io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); start(); } }, { rootMargin: '500px 0px' }); io.observe(el); }
  else start();
  return { destroy() { io?.disconnect(); try { handle?.destroy?.(); } catch { /* ignore */ } } };
}
