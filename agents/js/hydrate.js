// Turns compiled section HTML into working components: check questions, code copy and line numbers,
// citation and term popovers, key-idea highlights, evidence marks, margin definitions, labs.
import { $, $$, esc, icon } from './dom.js';
import { store } from './store.js';
import { hostLab } from './labhost.js';

export const KIND = { primary: 'Primary source', secondary: 'Secondary source', report: "One practitioner's report", weak: 'Weak source' };
export const sourceLine = s => `<span class="src-title">${s.title}</span>. ${esc(s.by)}, ${esc(s.date)}.`;
export const evMark = kind => `<span class="ev ev--${esc(kind)}">${KIND[kind] || esc(kind)}</span>`;

// ---- popover: one at a time, anchored under its trigger -------------------
let pop = null, popFor = null;
export function closePop(refocus) {
  if (!pop) return;
  pop.remove(); pop = null;
  popFor?.setAttribute('aria-expanded', 'false'); if (refocus) popFor?.focus(); popFor = null;
}
function openPop(anchor, html, label) {
  const same = popFor === anchor; closePop(); if (same) return;
  pop = Object.assign(document.createElement('div'), { className: 'pop', innerHTML: html });
  pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', label); pop.tabIndex = -1;
  document.body.append(pop);
  const r = anchor.getBoundingClientRect(), w = pop.offsetWidth, vw = document.documentElement.clientWidth;
  const left = Math.max(12, Math.min(r.left + r.width / 2 - w / 2, vw - w - 12));
  const below = r.bottom + pop.offsetHeight + 16 < innerHeight - 70 || r.top < pop.offsetHeight + 16;
  pop.style.left = left + scrollX + 'px';
  pop.style.top = (below ? r.bottom + 8 : r.top - pop.offsetHeight - 8) + scrollY + 'px';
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
  form.className = 'check'; form.noValidate = true; form.setAttribute('aria-labelledby', name);
  const short = spec.options.every(o => o.replace(/<[^>]+>/g, '').length < 26);
  form.innerHTML = `<fieldset><legend><span class="check-label" id="${name}">${esc(spec.label)}</span>${spec.q}</legend>
    <div class="check-opts ${short ? 'check-opts--short' : ''}">${spec.options.map((o, i) => `<label class="check-opt"><input type="radio" name="${name}" value="${i}"><span class="check-key" aria-hidden="true">${'abcdef'[i]}</span><span>${o}</span><span class="check-verdict">${icon(i === spec.answer ? 'tick' : 'close', 'icon--s')}<span></span></span></label>`).join('')}</div></fieldset>
    <div class="check-explain" role="status" hidden><p><b class="check-result"></b> ${spec.why}</p></div>
    <div class="check-actions"><button class="btn btn--primary" type="submit" disabled>Check answer</button>${spec.retry ? '<button class="btn" type="button" data-retry hidden>Try again</button>' : ''}</div>`;
  const inputs = $$('input', form), submit = $('[type=submit]', form), retry = $('[data-retry]', form), explain = $('.check-explain', form);
  const show = (picked, announce) => {
    const ok = picked === spec.answer;
    form.classList.add('is-checked');
    inputs.forEach((inp, i) => {
      const opt = inp.closest('.check-opt');
      if (i === spec.answer) { opt.classList.add('is-right'); opt.querySelector('.check-verdict span').textContent = 'Correct'; }
      else if (i === picked) { opt.classList.add('is-wrong'); opt.querySelector('.check-verdict span').textContent = 'Your answer'; }
      inp.checked = i === picked; inp.disabled = true;
    });
    $('.check-result', form).textContent = ok ? 'Correct.' : 'Not this one.';
    explain.hidden = false; submit.hidden = true; if (retry) retry.hidden = false;
    if (announce) { spec.onAnswer?.(picked, ok, form); (retry || $('.check-actions .btn:not([hidden])', form))?.focus({ preventScroll: true }); }
  };
  form.addEventListener('change', () => { submit.disabled = false; });
  form.addEventListener('submit', e => { e.preventDefault(); const i = inputs.findIndex(x => x.checked); if (i >= 0 && !form.classList.contains('is-checked')) show(i, true); });
  retry?.addEventListener('click', () => {
    form.classList.remove('is-checked');
    inputs.forEach(inp => { inp.disabled = false; inp.checked = false; inp.closest('.check-opt').classList.remove('is-right', 'is-wrong'); });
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
    lang.innerHTML = `<b>Listing ${m.n}.${fig.dataset.n || i + 1}</b>${esc(fig.dataset.lang || '')}`;
    $('pre', fig).setAttribute('aria-label', `Listing, ${fig.dataset.lang || 'code'}`);
    // presentation: a toggle that wraps long lines instead of scrolling them
    if (btn && !$('.codeblock-wrap', fig)) {
      const w = Object.assign(document.createElement('button'), { className: 'codeblock-wrap', type: 'button', textContent: 'Wrap' });
      w.setAttribute('aria-pressed', 'false');
      w.addEventListener('click', () => { const on = fig.classList.toggle('is-wrap'); w.setAttribute('aria-pressed', String(on)); });
      btn.before(w);
    }
    btn?.addEventListener('click', async () => {
      let ok = false;
      try { await navigator.clipboard.writeText(text); ok = true; } catch { const r = document.createRange(); r.selectNodeContents(code); const s = getSelection(); s.removeAllRanges(); s.addRange(r); try { ok = document.execCommand('copy'); } catch { /* selection stays for a manual copy */ } }
      btn.textContent = ok ? 'Copied' : 'Select all'; setTimeout(() => { btn.textContent = 'Copy'; }, 1600);
    });
  });

  $$('sup.cite a', root).forEach(a => {
    const n = +a.dataset.src, s = m.sources.find(x => x.n === n), href = `#/m/${m.id}/sources?n=${n}`;
    a.href = href; a.setAttribute('aria-label', `Source ${n}`); a.setAttribute('aria-haspopup', 'dialog'); a.setAttribute('aria-expanded', 'false');
    a.addEventListener('click', e => {
      if (!s || e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      openPop(a, `<p class="pop-k"><span>Source ${n}</span>${evMark(s.kind)}</p><p class="pop-t">${s.title}</p><p class="pop-m">${esc(s.by)}, ${esc(s.date)}</p><p class="pop-links"><a href="${href}">In the source list</a><a href="${esc(s.url)}" target="_blank" rel="noopener">Open the source</a></p>`, `Source ${n}`);
    });
  });

  const seen = new Set();
  $$('dfn', root).forEach(d => {
    const g = course.terms[(d.dataset.term || d.textContent).toLowerCase()]; if (!g) return;
    d.setAttribute('role', 'button'); d.setAttribute('aria-haspopup', 'dialog'); d.setAttribute('aria-expanded', 'false');
    const open = () => openPop(d, `<p class="pop-k"><span>${esc(g.term)}</span></p><p>${g.def}</p><p class="pop-links"><a href="#/glossary?term=${encodeURIComponent(g.term)}">Glossary</a></p>`, `Definition of ${g.term}`);
    d.addEventListener('click', open);
    d.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    const block = d.closest('.prose > p');   // desktop: the definition also sits in the margin column
    if (block && !seen.has(g.term)) { seen.add(g.term); const note = document.createElement('aside'); note.className = 'mnote'; note.innerHTML = `<b>${esc(g.term[0].toUpperCase() + g.term.slice(1))}.</b> ${g.def}`; block.before(note); }
  });

  $$('.callout[data-kind="key"] > p', root).forEach(p => { const mk = document.createElement('mark'); mk.append(...p.childNodes); p.append(mk); });
  $$('.callout[data-kind="math"] .callout-head', root).forEach(h => h.insertAdjacentHTML('beforeend', '<span class="ev">Our reasoning</span>'));
  $$('.callout[data-kind="field"] .callout-head', root).forEach(h => h.insertAdjacentHTML('beforeend', evMark('report')));
  $$('.table', root).forEach(t => { t.setAttribute('role', 'region'); t.setAttribute('aria-label', 'Table'); });
  $$('.math-block', root).forEach(t => { t.setAttribute('role', 'group'); t.setAttribute('aria-label', 'Equation'); });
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
