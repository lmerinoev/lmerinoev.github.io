// Turns compiled section HTML into working components: check questions, code copy and line numbers,
// citation and term popovers, key-idea highlights, evidence marks, margin definitions, labs.
import { $, $$, esc, icon, octicon, flash } from './dom.js';
import { store } from './store.js';
import { hostLab } from './labhost.js';

export const KIND = { primary: 'Primary source', secondary: 'Secondary source', report: "One practitioner's report", weak: 'Weak source' };
export const sourceLine = s => `<span class="src-title">${s.title}</span>. ${esc(s.by)}, ${esc(s.date)}.`;
const EVL = { primary: 'success', secondary: 'accent', report: 'attention', weak: 'secondary' };
export const evMark = kind => `<span class="Label Label--${EVL[kind] || 'secondary'}">${KIND[kind] || esc(kind)}</span>`;
// Course callouts -> GitHub markdown alerts. The course's own label stays the title.
const ALERT = { key: ['important', 'report'], math: ['note', 'info'], field: ['tip', 'light-bulb'], pitfall: ['warning', 'alert'], hype: ['caution', 'stop'] };

// ---- popover: one at a time, anchored under its trigger -------------------
let pop = null, popFor = null;
export function closePop(refocus) {
  if (!pop) return;
  pop.remove(); pop = null;
  popFor?.setAttribute('aria-expanded', 'false'); if (refocus) popFor?.focus(); popFor = null;
}
function openPop(anchor, html, label) {
  const same = popFor === anchor; closePop(); if (same) return;
  // Primer Popover: .Popover positions, .Popover-message draws the box and caret.
  pop = Object.assign(document.createElement('div'), { className: 'Popover app-pop', innerHTML: `<div class="Popover-message Popover-message--large p-3 text-left">${html}</div>` });
  pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', label); pop.tabIndex = -1;
  document.body.append(pop);
  const msg = pop.firstChild, r = anchor.getBoundingClientRect(), w = msg.offsetWidth, vw = document.documentElement.clientWidth;
  const centred = r.left + r.width / 2 - w / 2, left = Math.max(8, Math.min(centred, vw - w - 8));
  const below = r.bottom + msg.offsetHeight + 16 < innerHeight || r.top < msg.offsetHeight + 16;
  msg.classList.add(Math.abs(left - centred) > 2 ? 'Popover-message--no-caret' : below ? 'Popover-message--top' : 'Popover-message--bottom');
  pop.style.left = left + scrollX + 'px';
  pop.style.top = (below ? r.bottom + 10 : r.top - msg.offsetHeight - 10) + scrollY + 'px';
  popFor = anchor; anchor.setAttribute('aria-expanded', 'true'); pop.focus({ preventScroll: true });
}
addEventListener('keydown', e => { if (e.key === 'Escape' && pop) { e.preventDefault(); closePop(true); } });
addEventListener('click', e => { if (pop && !pop.contains(e.target) && !e.target.closest('[aria-expanded="true"]')) closePop(); });
addEventListener('hashchange', () => closePop());

// ---- check question (inline checks, quiz items and review items share it) ---
/* spec: { label, q, options[], answer, why, prior?, retry?, onAnswer(idx, ok) }. q, options, why are HTML. */
let uid = 0;
export function makeCheck(spec) {
  const name = 'chk' + ++uid, form = document.createElement('form');
  form.className = 'check Box'; form.noValidate = true; form.setAttribute('aria-labelledby', name);
  const short = spec.options.every(o => o.replace(/<[^>]+>/g, '').length < 26);
  form.innerHTML = `<div class="Box-body"><fieldset><legend class="check-legend"><span class="check-label" id="${name}">${esc(spec.label)}</span><span class="check-q">${spec.q}</span></legend>
    <div class="check-opts">${spec.options.map((o, i) => `<div class="form-checkbox check-opt"><label><input type="radio" name="${name}" value="${i}"> <span class="check-text">${o}</span></label><span class="check-verdict"></span></div>`).join('')}</div></fieldset></div>
    <div class="check-explain" hidden></div>
    <div class="check-actions Box-footer"><button class="btn btn-primary" type="submit" disabled>Check answer</button>${spec.retry ? '<button class="btn" type="button" data-retry hidden>Try again</button>' : ''}</div>`;
  const inputs = $$('input', form), submit = $('[type=submit]', form), retry = $('[data-retry]', form), explain = $('.check-explain', form);
  const show = (picked, announce) => {
    const ok = picked === spec.answer;
    form.classList.add('is-checked');
    inputs.forEach((inp, i) => {
      const opt = inp.closest('.check-opt');
      if (i === spec.answer) { opt.classList.add('is-right'); opt.querySelector('.check-verdict').innerHTML = '<span class="Label Label--success">Correct answer</span>'; }
      else if (i === picked) { opt.classList.add('is-wrong'); opt.querySelector('.check-verdict').innerHTML = '<span class="Label Label--danger">Your answer</span>'; }
      inp.checked = i === picked; inp.disabled = true;
    });
    explain.innerHTML = flash(ok ? 'success' : 'error', `<strong>${ok ? 'Correct.' : 'Not this one.'}</strong> ${spec.why}`, 'role="status"');
    explain.hidden = false; submit.hidden = true; if (retry) retry.hidden = false;
    if (announce) { spec.onAnswer?.(picked, ok, form); (retry || $('.check-actions .btn:not([hidden])', form))?.focus({ preventScroll: true }); }
  };
  form.addEventListener('change', () => { submit.disabled = false; });
  form.addEventListener('submit', e => { e.preventDefault(); const i = inputs.findIndex(x => x.checked); if (i >= 0 && !form.classList.contains('is-checked')) show(i, true); });
  retry?.addEventListener('click', () => {
    form.classList.remove('is-checked');
    inputs.forEach(inp => { inp.disabled = false; inp.checked = false; const o = inp.closest('.check-opt'); o.classList.remove('is-right', 'is-wrong'); o.querySelector('.check-verdict').innerHTML = ''; });
    explain.hidden = true; submit.hidden = false; submit.disabled = true; retry.hidden = true; inputs[0].focus();
  });
  if (Number.isInteger(spec.prior)) show(spec.prior, false);
  return form;
}

function codeLines(code) {   // one .cl span per line so line numbers stay put while the code scrolls
  const lines = [[]];
  for (const node of [...code.childNodes]) {
    const parts = node.textContent.split('\n');
    parts.forEach((txt, i) => {
      if (i) lines.push([]);
      if (!txt) return;
      if (node.nodeType === 1) { const c = node.cloneNode(false); c.textContent = txt; lines.at(-1).push(c); } else lines.at(-1).push(document.createTextNode(txt));
    });
  }
  code.replaceChildren(...lines.flatMap((l, i) => { const s = document.createElement('span'); s.className = 'cl'; s.append(...l); return i < lines.length - 1 ? [s, '\n'] : [s]; }));
}

/* ctx: { course, m, sid } */
export function hydrate(root, { course, m, sid }) {
  const st = store.mod(m.id), labs = [];

  $$('div.check', root).forEach((el, i) => {
    const key = `${sid}:${i}`;
    el.replaceWith(makeCheck({
      label: `Check ${el.dataset.n || ''}`, q: $('.q', el)?.innerHTML || '', options: $$('ol > li', el).map(li => li.innerHTML), answer: +el.dataset.answer, why: $('.why', el)?.innerHTML || '',
      prior: st.checks[key]?.a, retry: true, onAnswer: (a, ok) => { st.checks[key] = { a, ok }; store.save(); },
    }));
  });

  $$('figure.codeblock', root).forEach((fig, i) => {
    const code = $('code', fig), text = code.textContent, btn = $('.codeblock-copy', fig), lang = $('.codeblock-lang', fig);
    codeLines(code);
    lang.innerHTML = `<span class="text-bold">Listing ${m.n}.${fig.dataset.n || i + 1}</span> <span class="color-fg-muted">${esc(fig.dataset.lang || '')}</span>`;
    if (btn) { btn.className = 'btn btn-sm codeblock-copy'; btn.innerHTML = `${octicon('copy')} <span>Copy</span>`; }
    $('pre', fig).setAttribute('aria-label', `Listing, ${fig.dataset.lang || 'code'}`);
    // presentation: a toggle that wraps long lines instead of scrolling them
    if (btn && !$('.codeblock-wrap', fig)) {
      const w = Object.assign(document.createElement('button'), { className: 'btn btn-sm codeblock-wrap', type: 'button', textContent: 'Wrap lines' });
      w.setAttribute('aria-pressed', 'false');
      w.addEventListener('click', () => { const on = fig.classList.toggle('is-wrap'); w.setAttribute('aria-pressed', String(on)); });
      btn.before(w);
    }
    btn?.addEventListener('click', async () => {
      let ok = false;
      try { await navigator.clipboard.writeText(text); ok = true; } catch { const r = document.createRange(); r.selectNodeContents(code); const s = getSelection(); s.removeAllRanges(); s.addRange(r); try { ok = document.execCommand('copy'); } catch { /* selection stays for a manual copy */ } }
      const t = $('span', btn); t.textContent = ok ? 'Copied' : 'Selected, press copy'; setTimeout(() => { t.textContent = 'Copy'; }, 1600);
    });
  });

  $$('sup.cite a', root).forEach(a => {
    const n = +a.dataset.src, s = m.sources.find(x => x.n === n), href = `#/m/${m.id}/sources?n=${n}`;
    a.href = href; a.setAttribute('aria-label', `Source ${n}`); a.setAttribute('aria-haspopup', 'dialog'); a.setAttribute('aria-expanded', 'false');
    a.addEventListener('click', e => {
      if (!s || e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      openPop(a, `<div class="d-flex flex-items-center mb-2"><span class="text-bold flex-auto">Source ${n}</span>${evMark(s.kind)}</div><p class="mb-1">${s.title}</p><p class="f6 color-fg-muted mb-2">${esc(s.by)}, ${esc(s.date)}</p><p class="f6 mb-0 app-pop-links"><a href="${href}">In the source list</a><a href="${esc(s.url)}" target="_blank" rel="noopener">Open the source ${octicon('link-external')}</a></p>`, `Source ${n}`);
    });
  });

  $$('dfn', root).forEach(d => {
    const g = course.terms[(d.dataset.term || d.textContent).toLowerCase()]; if (!g) return;
    d.setAttribute('role', 'button'); d.setAttribute('aria-haspopup', 'dialog'); d.setAttribute('aria-expanded', 'false');
    const open = () => openPop(d, `<p class="text-bold mb-1">${esc(g.term[0].toUpperCase() + g.term.slice(1))}</p><p class="mb-2">${g.def}</p><p class="f6 mb-0"><a href="#/glossary?term=${encodeURIComponent(g.term)}">Open in the glossary</a></p>`, `Definition of ${g.term}`);
    d.addEventListener('click', open);
    d.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  });

  $$('.callout', root).forEach(c => {
    const [kind, ic] = ALERT[c.dataset.kind] || ALERT.math, head = $('.callout-head', c);
    const k = $('.callout-kind', head)?.textContent || '', t = $('.callout-title', head)?.innerHTML || '';
    c.classList.add('markdown-alert', `markdown-alert-${kind}`);
    const extra = c.dataset.kind === 'math' ? '<span class="Label">Our reasoning</span>' : c.dataset.kind === 'field' ? evMark('report') : '';
    head.outerHTML = `<p class="markdown-alert-title">${octicon(ic)}${esc(k)}${extra}</p>${t ? `<p class="callout-name"><strong>${t}</strong></p>` : ''}`;
  });
  $$('table', root).forEach(t => { if (t.closest('.table')) return; const w = document.createElement('div'); w.className = 'table'; w.tabIndex = 0; t.replaceWith(w); w.append(t); });
  $$('.table', root).forEach(t => { t.setAttribute('role', 'region'); t.setAttribute('aria-label', 'Table'); });
  $$('.math-block', root).forEach(t => { t.setAttribute('role', 'group'); t.setAttribute('aria-label', 'Equation'); });
  $$('figure.fig', root).forEach((f, i) => { f.tabIndex = 0; f.setAttribute('role', 'group'); f.setAttribute('aria-label', $('.fig-n', f)?.textContent || `Figure ${i + 1}`); });
  // presentation: a block wider than the column fades at the edge it can still scroll toward
  const edges = el => { const over = el.scrollWidth - el.clientWidth > 2; el.classList.toggle('is-over', over); el.classList.toggle('is-end', !over || el.scrollLeft + el.clientWidth >= el.scrollWidth - 2); el.classList.toggle('is-start', el.scrollLeft <= 2); };
  const scrollers = $$('.math-block, .table, .fig', root);
  scrollers.forEach(el => { edges(el); el.addEventListener('scroll', () => edges(el), { passive: true }); });
  document.fonts?.ready.then(() => scrollers.forEach(edges));

  $$('div.lab', root).forEach((el, i) => {
    const key = `${sid}:${i}`;
    labs.push(hostLab(el, { label: `Lab ${el.dataset.n || ''}`, gateDone: !!st.labs[key], onGate: () => { st.labs[key] = 1; store.save(); }, onEvent: (n) => { if (n === 'done') { st.labs[key] = 2; store.save(); } } }));
  });

  return () => { closePop(); labs.forEach(l => l.destroy()); };
}
