// Practice views: quiz, flashcards, exercise, summary sheet, per-module sources, spaced review.
import { $, $$, esc, icon, segs, pad2, plain, debounce } from './dom.js';
import { store, isRead, quizBest } from './store.js';
import { makeCheck, sourceLine, evMark } from './hydrate.js';
import { missing, rail, dockFor, contentsSheet, pager, chain } from './views.js';
import { due, grade, miss, upcoming, boxes, cardKey, INTERVALS, SESSION } from './review.js';

const pct = x => Math.round(x * 100) + '%';
const shell = (course, m, at, title, lead, body) => ({
  title: `${title}, module ${pad2(m.n)}`, dock: dockFor(course, m, at), sheet: contentsSheet(course, m, at),
  html: `<div class="lesson-layout">${rail(course, m, at)}<article class="lesson"><header class="sec-top"><p class="kicker"><a href="#/m/${m.id}">${pad2(m.n)} ${m.title}</a></p><h1 class="sec-head" tabindex="-1">${title}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}</header>${body}</article></div>`,
});
const progress = (i, n) => `<div class="progress">${segs(n, k => k < i, i)}<span>${Math.min(i + 1, n)} / ${n}</span></div>`;
const nextStep = (course, m, at) => { const { steps, nextModule } = chain(course, m), s = steps[steps.findIndex(x => x.id === at) + 1]; return s ? { href: s.href, t: s.label, k: 'Next' } : nextModule ? { href: `#/m/${nextModule.id}`, t: nextModule.title, k: `Next, module ${pad2(nextModule.n)}` } : { href: '#/', t: 'Module map', k: 'Back to' }; };
const flash = (it, n, total, back) => `<div class="card"><div class="card-face"><p class="card-k">Card ${n} of ${total}<span>${pad2(it.m.n)} ${plain(it.m.title)}</span></p><p class="card-q">${it.front}</p></div>
  ${back ? `<div class="card-face card-a" role="status"><p class="card-k">Answer</p><p>${it.back}</p></div><div class="card-actions"><button class="btn" type="button" data-g="0">Did not know</button><button class="btn btn--primary" type="button" data-g="1">Knew it</button></div>`
         : `<div class="card-actions card-actions--one"><button class="btn btn--primary" type="button" data-show>Show answer</button></div>`}</div>`;

/* Runs a deck of cards and quiz items one at a time inside host. done(results) returns the closing HTML. */
function session(host, deck, { onGrade, done }) {
  let i = 0; const res = [];
  const step = () => {
    if (i >= deck.length) { host.innerHTML = done(res); host.querySelector('h2, .btn, a')?.focus?.({ preventScroll: true }); return; }
    const it = deck[i], after = ok => { res.push({ it, ok }); onGrade(it, ok); };
    host.innerHTML = progress(i, deck.length) + '<div data-slot></div>';
    const slot = $('[data-slot]', host);
    if (it.kind === 'card') {
      const draw = back => { slot.innerHTML = flash(it, i + 1, deck.length, back); $(back ? '[data-g="1"]' : '[data-show]', slot).focus({ preventScroll: true }); };
      slot.onclick = e => { const b = e.target.closest('button'); if (!b) return; if ('show' in b.dataset) draw(true); else if (b.dataset.g) { after(b.dataset.g === '1'); i++; step(); } };
      draw(false);
    } else {
      slot.onclick = null;
      slot.append(makeCheck({ label: `Question ${i + 1} of ${deck.length}`, q: it.q, options: it.options, answer: it.answer, why: it.why, onAnswer: (a, ok, form) => {
        after(ok);
        const b = Object.assign(document.createElement('button'), { className: 'btn btn--primary', type: 'button', textContent: i + 1 < deck.length ? 'Next question' : 'See the result' });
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
          return `<dl class="tblock score"><div class="tblock-cell tblock-cell--num"><dt>Score</dt><dd>${pct(score)}</dd></div><div class="tblock-cell"><dt>Correct</dt><dd>${right} of ${res.length}</dd></div><div class="tblock-cell"><dt>Result</dt><dd>${score >= 0.8 ? 'Passed' : 'Not yet passed'}</dd></div><div class="tblock-cell"><dt>Best</dt><dd>${pct(st.quiz.best)}</dd></div><div class="tblock-cell"><dt>Attempts</dt><dd>${st.quiz.n}</dd></div></dl>
            ${wrong.length ? `<h2 class="h2" tabindex="-1">Missed<small>These return in review once the module is read.</small></h2><ol class="plain-list">${wrong.map(r => `<li><span>${r.it.q}<br><b class="ui">Answer:</b> ${r.it.options[r.it.answer]}</span></li>`).join('')}</ol>` : '<p class="lead" tabindex="-1">Every answer correct.</p>'}
            <p class="btns page-tools"><button class="btn" type="button" data-again>Take it again</button></p>${pager(null, nextStep(course, m, 'quiz'))}`;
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
        done: res => `<dl class="tblock score"><div class="tblock-cell tblock-cell--num"><dt>Known</dt><dd>${res.filter(r => r.ok).length}/${res.length}</dd></div><div class="tblock-cell"><dt>Back tomorrow</dt><dd>${res.filter(r => !r.ok).length}</dd></div><div class="tblock-cell"><dt>Spaced review</dt><dd>${isRead(m) ? 'scheduled' : 'after you read the module'}</dd></div></dl>
          <p class="btns page-tools"><button class="btn" type="button" data-again>Go through them again</button></p>${pager(null, nextStep(course, m, 'cards'))}`,
      });
      root.addEventListener('click', e => { if (e.target.closest('[data-again]')) run(); });
      run();
    } };
}

export async function exercise(route, course) {
  const m = course.byId[route.m]; if (!m) return missing('Module', route.m);
  const x = m.exercise || {}, d = x.desk || {}, ex = store.mod(m.id).ex;
  const box = (key, label) => `<label class="vh" for="ex-${key}">${label}</label><textarea class="textarea" id="ex-${key}" data-k="${key}" placeholder="Write your answer. It is saved on this device as you type.">${esc(ex[key] || '')}</textarea><p class="saved" data-saved="${key}" aria-live="polite">${ex[key] ? 'Saved' : ''}</p>`;
  return { ...shell(course, m, 'exercise', x.title || 'Exercise', '', `
      <section class="ex-part"><h2><small>Part 1, on your phone, about 5 min</small>Think it through</h2><p>${x.phone || ''}</p>${box('phone', 'Your answer to part 1')}</section>
      <section class="ex-part"><h2><small>Part 2, at a desk</small>Build it</h2><p>${d.brief || x.brief || ''}</p>
        <h3 class="h3">Steps</h3><ol class="todo">${(d.steps || x.steps || []).map((s, i) => `<li><label><input type="checkbox" data-step="${i}" ${ex.steps?.[i] ? 'checked' : ''}><span class="box" aria-hidden="true"></span><span>${s}</span></label></li>`).join('')}</ol>
        <h3 class="h3">Deliverable</h3><p>${d.deliverable || x.deliverable || ''}</p><h3 class="h3">Judge your result</h3><ul class="plain-list plain-list--mark">${(d.rubric || x.rubric || []).map(r => `<li><span>${r}</span></li>`).join('')}</ul></section>
      <section class="ex-part"><h2><small>Part 3, your own system</small>Transfer</h2><p>${x.transfer || ''}</p>${box('transfer', 'Your answer to part 3')}<p class="meta">This answer joins <a href="#/notes">your notes</a>, the audit of your own system.</p></section>
      ${pager(null, nextStep(course, m, 'exercise'))}`),
    mount(root) {
      const mark = debounce(k => { const el = $(`[data-saved="${k}"]`, root); if (el) el.textContent = store.persisted ? 'Saved' : 'Could not save on this device'; }, 500);
      root.addEventListener('input', e => { const k = e.target.dataset.k; if (!k) return; ex[k] = e.target.value; store.save(false); mark(k); });
      root.addEventListener('change', e => { const i = e.target.dataset.step; if (i === undefined) return; (ex.steps ??= [])[+i] = e.target.checked; store.save(); });
      return () => store.flush();
    } };
}

export async function sheet(route, course) {
  const m = course.byId[route.m]; if (!m) return missing('Module', route.m);
  const ex = store.mod(m.id).ex, x = m.exercise || {};
  return { ...shell(course, m, 'sheet', 'Summary sheet', '', `
      <p class="btns no-print"><button class="btn" type="button" data-print>Print this sheet</button></p>
      <h2 class="h2">You can now</h2><p class="lead">${m.capability || ''}</p>
      <h2 class="h2">Keep</h2><ol class="plain-list">${m.takeaways.map(t => `<li><span>${t}</span></li>`).join('')}</ol>
      <h2 class="h2">Terms</h2><dl class="terms">${m.glossary.map(g => `<div class="term"><dt>${g.term}</dt><dd>${g.def}</dd></div>`).join('')}</dl>
      <h2 class="h2">Your answers</h2>${ex.phone || ex.transfer ? [['phone', x.phone], ['transfer', x.transfer]].filter(([k]) => ex[k]).map(([k, q]) => `<div class="note"><p class="note-q">${q || ''}</p><p class="note-a">${esc(ex[k])}</p></div>`).join('') : `<p class="empty"><b>Nothing written yet.</b>Your answers to the <a href="#/m/${m.id}/exercise">exercise</a> appear here.</p>`}
      <div class="no-print">${pager(null, nextStep(course, m, 'sheet'))}</div>`),
    mount(root) { root.addEventListener('click', e => { if (e.target.closest('[data-print]')) print(); }); } };
}

export const sourceList = (m, target) => `<ol>${m.sources.map(s => `<li id="src-${m.id}-${s.n}" class="${s.n === target ? 'is-target' : ''}" data-kind="${esc(s.kind)}"><span class="src-n">[${s.n}]</span><div>${sourceLine(s)}<div class="src-meta">${evMark(s.kind)}<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a></div></div></li>`).join('')}</ol>`;
export async function msources(route, course) {
  const m = course.byId[route.m]; if (!m) return missing('Module', route.m);
  const n = +route.q.get('n') || 0;
  return { ...shell(course, m, 'sources', 'Sources', `${m.sources.length} sources, numbered in the order the module cites them.`, `<section class="sources">${sourceList(m, n)}</section><p class="meta page-tools"><a href="#/sources">Sources for every module</a></p>`),
    mount(root) { $('.is-target', root)?.scrollIntoView({ block: 'center' }); } };
}

const when = d => (d === 1 ? 'tomorrow' : `in ${d} days`);
export async function review(route, course) {
  const queue = due(course), deck = queue.slice(0, SESSION), b = boxes(course), read = course.modules.filter(isRead).length;
  const next = () => { const up = upcoming(course), left = due(course).length; return `<h2 class="h2" tabindex="-1">Due next</h2>${left ? `<p>${left} more item${left > 1 ? 's are' : ' is'} due now. <a href="#/review" data-more>Start another session</a>.</p>` : ''}${up.length ? `<ul class="rows">${up.slice(0, 5).map(u => `<li><div class="row"><span class="num">${u.n}</span><span class="row-t">item${u.n > 1 ? 's' : ''} ${when(u.days)}</span><span></span></div></li>`).join('')}</ul>` : left ? '' : '<p>Nothing is scheduled.</p>'}`; };
  const intro = `Cards and missed quiz items from modules you have read, at intervals of ${INTERVALS.join(', ')} days.`;
  const body = deck.length ? '<div id="run"></div>' : `<p class="empty"><b>Nothing is due.</b>${read ? 'Come back when the next items fall due.' : 'Review opens when you have read a module to its end. Its cards and the quiz items you miss are scheduled here.'}</p>${next()}`;
  return { title: 'Review', dock: { kind: 'main', current: 'review' },
    html: `<div class="page"><h1 class="page-title" tabindex="-1">Review</h1><p class="lead">${deck.length ? `${deck.length} item${deck.length > 1 ? 's' : ''} this session${queue.length > deck.length ? `, ${queue.length} due in all` : ''}. ` : ''}${intro}</p>${body}
      <h2 class="h2">Boxes</h2><dl class="tblock tblock--3">${['New', ...INTERVALS.map((d, i) => `Box ${i + 1}, ${d} d`)].map((l, i) => `<div class="tblock-cell"><dt>${l}</dt><dd>${b[i]}</dd></div>`).join('')}</dl></div>`,
    mount(root) {
      if (!deck.length) return;
      session($('#run', root), deck, { onGrade: (it, ok) => grade(it.key, ok), done: res => `<dl class="tblock score"><div class="tblock-cell tblock-cell--num"><dt>Recalled</dt><dd>${res.filter(r => r.ok).length}/${res.length}</dd></div><div class="tblock-cell"><dt>Moved up a box</dt><dd>${res.filter(r => r.ok).length}</dd></div><div class="tblock-cell"><dt>Back to box 1</dt><dd>${res.filter(r => !r.ok).length}</dd></div></dl>${next()}<p class="btns page-tools"><a class="btn btn--primary" href="#/">Back to the map</a></p>` });
      root.addEventListener('click', e => { if (e.target.closest('[data-more]')) { e.preventDefault(); document.dispatchEvent(new Event('rerender')); } });
    } };
}
