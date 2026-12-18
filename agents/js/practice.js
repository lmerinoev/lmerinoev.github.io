// Practice views: quiz, flashcards, exercise, summary sheet, per-module sources, spaced review.
import { $, $$, esc, icon, octicon, plain, debounce, pct, progressBar, label, flash, blankslate } from './dom.js';
import { store, isRead, quizBest } from './store.js';
import { makeCheck, sourceLine, evMark } from './hydrate.js';
import { missing, pager, chain, crumbs, article } from './views.js';
import { due, grade, miss, upcoming, boxes, cardKey, INTERVALS, SESSION } from './review.js';

const shell = (course, m, at, title, lead, body) => ({
  title: `${title}, ${plain(m.title)}`, nav: { m, at },
  html: article(`${crumbs(course, m, [`#/m/${m.id}/${at}`, title])}<h1 class="app-title" tabindex="-1">${title}</h1>${lead ? `<p class="app-lead">${lead}</p>` : ''}${body}`),
});
const progress = (i, n, what) => `<div class="app-readstate">${progressBar([{ v: i / n, cls: 'bgColor-accent-emphasis' }], `${i} of ${n} ${what} done`)}<span class="f6 color-fg-muted">${i} of ${n} ${what} done</span></div>`;
const nextStep = (course, m, at) => { const { steps, nextModule } = chain(course, m), s = steps[steps.findIndex(x => x.id === at) + 1]; return s ? { href: s.href, t: s.label, k: 'Next' } : nextModule ? { href: `#/m/${nextModule.id}`, t: nextModule.title, k: 'Next module' } : { href: '#/', t: 'Module map', k: 'Back to' }; };
const card = (it, n, total, back) => `<section class="Box card" aria-label="Card ${n} of ${total}"><div class="Box-header d-flex flex-items-center"><h2 class="Box-title flex-auto">Card ${n} of ${total}</h2><span class="f6 color-fg-muted">${it.m.n}. ${plain(it.m.title)}</span></div>
  <div class="Box-body card-q">${it.front}</div>
  ${back ? `<div class="Box-body card-a" role="status"><p class="f6 text-bold color-fg-muted mb-1">Answer</p><div>${it.back}</div></div><div class="Box-footer card-actions"><button class="btn" type="button" data-g="0">Did not know</button><button class="btn btn-primary" type="button" data-g="1">Knew it</button></div>`
         : `<div class="Box-footer card-actions"><button class="btn btn-primary" type="button" data-show>Show answer</button></div>`}</section>`;

/* Runs a deck of cards and quiz items one at a time inside host. done(results) returns the closing HTML. */
function session(host, deck, { onGrade, done }) {
  let i = 0; const res = [];
  const step = () => {
    if (i >= deck.length) { host.innerHTML = done(res); host.querySelector('h2, .btn, a')?.focus?.({ preventScroll: true }); return; }
    const it = deck[i], after = ok => { res.push({ it, ok }); onGrade(it, ok); };
    host.innerHTML = progress(i, deck.length, deck.every(d => d.kind === 'card') ? 'cards' : deck.every(d => d.kind === 'quiz') ? 'questions' : 'items') + '<div data-slot></div>';
    const slot = $('[data-slot]', host);
    if (it.kind === 'card') {
      const draw = back => { slot.innerHTML = card(it, i + 1, deck.length, back); $(back ? '[data-g="1"]' : '[data-show]', slot).focus({ preventScroll: true }); };
      slot.onclick = e => { const b = e.target.closest('button'); if (!b) return; if ('show' in b.dataset) draw(true); else if (b.dataset.g) { after(b.dataset.g === '1'); i++; step(); } };
      draw(false);
    } else {
      slot.onclick = null;
      slot.append(makeCheck({ label: `Question ${i + 1} of ${deck.length}`, q: it.q, options: it.options, answer: it.answer, why: it.why, onAnswer: (a, ok, form) => {
        after(ok);
        const b = Object.assign(document.createElement('button'), { className: 'btn btn-primary', type: 'button', textContent: i + 1 < deck.length ? 'Next question' : 'See the result' });
        b.addEventListener('click', () => { i++; step(); scrollTo({ top: 0 }); }); $('.check-actions', form).append(b); b.focus({ preventScroll: true });
      } }));
    }
  };
  step();
}

export async function quiz(route, course) {
  const m = course.byId[route.m]; if (!m) return missing('Module', route.m);
  const best = quizBest(m);
  return { ...shell(course, m, 'quiz', 'Quiz', `${m.quiz.length} questions, one at a time. 80% passes the module.${best !== null ? ` Your best so far: ${pct(best)}.` : ''}`, '<div id="run"></div>'),
    mount(root) {
      const run = () => session($('#run', root), m.quiz.map(q => ({ kind: 'quiz', m, ...q })), {
        onGrade: (it, ok) => { if (!ok) miss(m, it); },
        done: res => {
          const right = res.filter(r => r.ok).length, score = right / res.length, st = store.mod(m.id), wrong = res.filter(r => !r.ok);
          st.quiz = { best: Math.max(st.quiz?.best || 0, score), last: score, n: (st.quiz?.n || 0) + 1, t: Date.now() }; store.save();
          document.dispatchEvent(new CustomEvent('progress', { detail: { m } }));
          return `<div class="result">${flash(score >= 0.8 ? 'success' : 'warn', `<h2 class="result-h" tabindex="-1">${score >= 0.8 ? 'Passed' : 'Not yet passed'}: ${right} of ${res.length} correct</h2><p class="mb-0">Score ${pct(score)}. Best ${pct(st.quiz.best)} over ${st.quiz.n} attempt${st.quiz.n > 1 ? 's' : ''}. 80% passes the module.</p>`, 'role="status"')}</div>
            ${wrong.length ? `<h2 class="app-h2">Missed</h2><p class="color-fg-muted">These return in review once the module is read.</p><ol class="Box">${wrong.map(r => `<li class="Box-row"><div>${r.it.q}</div><div class="mt-1"><span class="text-bold">Answer:</span> ${r.it.options[r.it.answer]}</div></li>`).join('')}</ol>` : '<p class="mt-3">Every answer correct.</p>'}
            <p class="mt-3"><button class="btn" type="button" data-again>${octicon('sync')} Take it again</button></p>${pager(null, nextStep(course, m, 'quiz'))}`;
        },
      });
      root.addEventListener('click', e => { if (e.target.closest('[data-again]')) run(); });
      run();
    } };
}

export async function cards(route, course) {
  const m = course.byId[route.m]; if (!m) return missing('Module', route.m);
  return { ...shell(course, m, 'cards', 'Flashcards', 'Answer in your head, then turn the card.', '<div id="run"></div>'),
    mount(root) {
      const run = () => session($('#run', root), m.cards.map(c => ({ kind: 'card', m, key: cardKey(m, c), ...c })), {
        onGrade: (it, ok) => { if (!it.dated) grade(it.key, ok); },
        done: res => `<div class="result">${flash('success', `<h2 class="result-h" tabindex="-1">You knew ${res.filter(r => r.ok).length} of ${res.length}</h2><p class="mb-0">${res.filter(r => !r.ok).length} back tomorrow. Spaced review ${isRead(m) ? 'is scheduled' : 'starts after you read the module'}.</p>`, 'role="status"')}</div>
          <p class="mt-3"><button class="btn" type="button" data-again>${octicon('sync')} Go through them again</button></p>${pager(null, nextStep(course, m, 'cards'))}`,
      });
      root.addEventListener('click', e => { if (e.target.closest('[data-again]')) run(); });
      run();
    } };
}

export async function exercise(route, course) {
  const m = course.byId[route.m]; if (!m) return missing('Module', route.m);
  const x = m.exercise || {}, d = x.desk || {}, ex = store.mod(m.id).ex;
  const box = (key, l) => `<div class="form-group"><div class="form-group-header"><label for="ex-${key}">${l}</label></div><div class="form-group-body"><textarea class="form-control input-block" id="ex-${key}" data-k="${key}" rows="6" aria-describedby="saved-${key}">${esc(ex[key] || '')}</textarea></div><p class="note" id="saved-${key}" data-saved="${key}" aria-live="polite">${ex[key] ? 'Saved on this device.' : 'Saved on this device as you type.'}</p></div>`;
  return { ...shell(course, m, 'exercise', x.title || 'Exercise', '', `
      <section class="app-sec"><div class="Subhead"><h2 class="Subhead-heading">1. Think it through</h2><div class="Subhead-description">On your phone, about 5 min</div></div><p>${x.phone || ''}</p>${box('phone', 'Your answer to part 1')}</section>
      <section class="app-sec"><div class="Subhead"><h2 class="Subhead-heading">2. Build it</h2><div class="Subhead-description">At a desk</div></div><p>${d.brief || x.brief || ''}</p>
        <fieldset class="mb-3"><legend class="app-h3">Steps</legend>${(d.steps || x.steps || []).map((s, i) => `<div class="form-checkbox"><label><input type="checkbox" data-step="${i}" ${ex.steps?.[i] ? 'checked' : ''}> <span class="app-check-text">${s}</span></label></div>`).join('')}</fieldset>
        <h3 class="app-h3">Deliverable</h3><p>${d.deliverable || x.deliverable || ''}</p><h3 class="app-h3">Judge your result</h3><ul class="app-ul">${(d.rubric || x.rubric || []).map(r => `<li>${r}</li>`).join('')}</ul></section>
      <section class="app-sec"><div class="Subhead"><h2 class="Subhead-heading">3. Transfer</h2><div class="Subhead-description">Your own system</div></div><p>${x.transfer || ''}</p>${box('transfer', 'Your answer to part 3')}<p class="color-fg-muted">This answer joins <a href="#/notes">your notes</a>, the audit of your own system.</p></section>
      ${pager(null, nextStep(course, m, 'exercise'))}`),
    mount(root) {
      const mark = debounce(k => { const el = $(`[data-saved="${k}"]`, root); if (el) el.textContent = store.persisted ? 'Saved on this device.' : 'Could not save on this device.'; }, 500);
      root.addEventListener('input', e => { const k = e.target.dataset.k; if (!k) return; ex[k] = e.target.value; store.save(false); mark(k); });
      root.addEventListener('change', e => { const i = e.target.dataset.step; if (i === undefined) return; (ex.steps ??= [])[+i] = e.target.checked; store.save(); });
      return () => store.flush();
    } };
}

export async function sheet(route, course) {
  const m = course.byId[route.m]; if (!m) return missing('Module', route.m);
  const ex = store.mod(m.id).ex, x = m.exercise || {};
  return { ...shell(course, m, 'sheet', 'Summary sheet', '', `
      <p class="no-print"><button class="btn" type="button" data-print>${octicon('file')} Print this sheet</button></p>
      <div class="markdown-body app-md"><h2>You can now</h2><p>${m.capability || ''}</p>
      <h2>Keep</h2><ol>${m.takeaways.map(t => `<li>${t}</li>`).join('')}</ol>
      <h2>Terms</h2><dl>${m.glossary.map(g => `<dt>${g.term}</dt><dd>${g.def}</dd>`).join('')}</dl>
      <h2>Your answers</h2></div>${ex.phone || ex.transfer ? [['phone', x.phone], ['transfer', x.transfer]].filter(([k]) => ex[k]).map(([k, q]) => `<div class="Box mb-3"><div class="Box-header f6 color-fg-muted">${q || ''}</div><div class="Box-body app-pre">${esc(ex[k])}</div></div>`).join('') : blankslate('pencil', 'Nothing written yet', `Your answers to the <a href="#/m/${m.id}/exercise">exercise</a> appear here.`)}
      <div class="no-print">${pager(null, nextStep(course, m, 'sheet'))}</div>`),
    mount(root) { root.addEventListener('click', e => { if (e.target.closest('[data-print]')) print(); }); } };
}

export const sourceList = (m, target) => `<ol class="Box app-sources">${m.sources.map(s => `<li id="src-${m.id}-${s.n}" class="Box-row app-src${s.n === target ? ' Box-row--yellow is-target' : ''}" data-kind="${esc(s.kind)}"><span class="app-src-n color-fg-muted">[${s.n}]</span><div class="app-src-body"><div>${sourceLine(s)}</div><div class="app-src-meta">${evMark(s.kind)}<a class="f6 app-src-url" href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a></div></div></li>`).join('')}</ol>`;
export async function msources(route, course) {
  const m = course.byId[route.m]; if (!m) return missing('Module', route.m);
  const n = +route.q.get('n') || 0;
  return { ...shell(course, m, 'sources', 'Sources', `${m.sources.length} sources, numbered in the order the module cites them.`, `${sourceList(m, n)}<p class="mt-3"><a href="#/sources">Sources for every module</a></p>`),
    mount(root) { $('.is-target', root)?.scrollIntoView({ block: 'center' }); } };
}

const when = d => (d === 1 ? 'tomorrow' : `in ${d} days`);
export async function review(route, course) {
  const queue = due(course), deck = queue.slice(0, SESSION), b = boxes(course), read = course.modules.filter(isRead).length;
  const next = () => { const up = upcoming(course), left = due(course).length; return `<h2 class="app-h2" tabindex="-1">Due next</h2>${left ? `<p>${left} more item${left > 1 ? 's are' : ' is'} due now. <a href="#/review" data-more>Start another session</a>.</p>` : ''}${up.length ? `<ul class="Box">${up.slice(0, 5).map(u => `<li class="Box-row d-flex flex-items-center"><span class="Counter mr-2">${u.n}</span>item${u.n > 1 ? 's' : ''} ${when(u.days)}</li>`).join('')}</ul>` : left ? '' : '<p class="color-fg-muted">Nothing is scheduled.</p>'}`; };
  const intro = `Cards and missed quiz items from modules you have read, at intervals of ${INTERVALS.join(', ')} days.`;
  const body = deck.length ? '<div id="run"></div>' : `<div class="Box mb-4">${blankslate('sync', 'Nothing is due', read ? 'Come back when the next items fall due.' : 'Review opens when you have read a module to its end. Its cards and the quiz items you miss are scheduled here.', read ? '' : '<a class="btn btn-primary" href="#/">Go to the modules</a>')}</div>${next()}`;
  return { title: 'Review', nav: { page: 'review' },
    html: article(`<h1 class="app-title" tabindex="-1">Review</h1><p class="app-lead">${deck.length ? `${deck.length} item${deck.length > 1 ? 's' : ''} this session${queue.length > deck.length ? `, ${queue.length} due in all` : ''}. ` : ''}${intro}</p>${body}
      <h2 class="app-h2">Boxes</h2><div class="markdown-body app-md"><div class="table" tabindex="0" role="region" aria-label="Items per box"><table><thead><tr>${['New', ...INTERVALS.map((d, i) => `Box ${i + 1}, ${d} d`)].map(l => `<th scope="col">${l}</th>`).join('')}</tr></thead><tbody><tr>${b.map(x => `<td>${x}</td>`).join('')}</tr></tbody></table></div></div>`),
    mount(root) {
      if (!deck.length) return;
      session($('#run', root), deck, { onGrade: (it, ok) => grade(it.key, ok), done: res => `<div class="result">${flash('success', `<h2 class="result-h" tabindex="-1">You recalled ${res.filter(r => r.ok).length} of ${res.length}</h2><p class="mb-0">${res.filter(r => r.ok).length} moved up a box. ${res.filter(r => !r.ok).length} went back to box 1.</p>`, 'role="status"')}</div>${next()}<p class="mt-3"><a class="btn btn-primary" href="#/">Go to the course home</a></p>` });
      root.addEventListener('click', e => { if (e.target.closest('[data-more]')) { e.preventDefault(); document.dispatchEvent(new Event('rerender')); } });
    } };
}
