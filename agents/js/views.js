// Views for the map, a module overview and the section reader. A view is an async function
// (route, course) -> { title, html, dock, sheet?, scroll?, mount?(root) -> cleanup }.
import { $, $$, esc, icon, segs, pad2, roman, mins, reducedMotion, plain } from './dom.js';
import { store, secRead, readCount, quizBest, minutesLeft, modState, isRead } from './store.js';
import { loadModule } from './data.js';
import { hydrate } from './hydrate.js';
import { due } from './review.js';

const NS = 'http://www.w3.org/2000/svg';
export const PRACTICE = [['quiz', 'Quiz'], ['cards', 'Flashcards'], ['exercise', 'Exercise'], ['sheet', 'Summary sheet']];
export const partOf = (course, m) => course.parts.find(p => p.n === m.part) || { n: m.part, title: '' };
const pct = x => Math.round(x * 100) + '%';
// ColorChecker Classic, the 18 chromatic patches in chart order. Module n owns patch n.
export const PATCH = ['#735244', '#C29682', '#627A9D', '#576C43', '#8580B1', '#67BDAA', '#D67E2C', '#505BA6', '#C15A63', '#5E3C6C', '#9DBC40', '#E0A32E', '#383D96', '#469449', '#AF363C', '#E7C71F', '#BB5695', '#0885A1'];
export const pcol = m => PATCH[m.n % PATCH.length];
// A patch exposed by progress: outline when new, filling from the bottom as sections are read, solid when read, marked when passed.
export const patch = (m, cls = '') => { const s = modState(m), f = s === 'read' || s === 'passed' ? 100 : Math.round(readCount(m) / m.sections.length * 100);
  return `<span class="pt pt--${s === 'current' && !readCount(m) ? 'new' : s} ${cls}" style="--p:${pcol(m)};--f:${f}%" aria-hidden="true"></span>`; };
// The running head: the module's patch and title, set in the black frame at the top of every module page.
export const runhead = (m, label, href) => `<nav class="runhead" aria-label="Module" style="--p:${pcol(m)}">${patch(m)}<a href="${href || `#/m/${m.id}`}">${label || m.title}</a></nav>`;
export const stateWord = m => ({ new: 'Not started', current: readCount(m) ? `Section ${Math.min(readCount(m) + 1, m.sections.length)} of ${m.sections.length}` : 'Started', read: 'Read', passed: `Passed, quiz ${pct(quizBest(m) || 0)}` }[modState(m)]);

// The reading order inside a module: overview, each section, then the practice steps.
export function chain(course, m) {
  const steps = [{ id: '', href: `#/m/${m.id}`, label: 'Overview' }, ...m.sections.map((s, i) => ({ id: s.id, href: `#/m/${m.id}/${s.id}`, label: s.title, n: `${m.n}.${i + 1}`, sec: s })), ...PRACTICE.map(([id, label]) => ({ id, href: `#/m/${m.id}/${id}`, label }))];
  const i = course.modules.indexOf(m), nx = course.modules[i + 1], pv = course.modules[i - 1];
  return { steps, nextModule: nx, prevModule: pv };
}
// Where "Continue" goes: the first unread section of the last module touched, else its quiz, else the next module.
export function resume(course) {
  const last = store.state.last, order = course.modules, start = Math.max(0, order.findIndex(m => m.id === last?.m));
  for (const m of [...order.slice(start), ...order.slice(0, start)]) {
    const i = m.sections.findIndex(s => !secRead(m, s.id));
    if (i >= 0) return { m, i, sec: m.sections[i], href: `#/m/${m.id}/${m.sections[i].id}`, left: minutesLeft(m), fresh: !last };
    if (modState(m) === 'read' && m.id === last?.m) return { m, quiz: true, href: `#/m/${m.id}/quiz`, left: 0 };
  }
  return null;
}

export function dockFor(course, m, at) {   // at: step id within the module chain
  const { steps, nextModule } = chain(course, m), i = steps.findIndex(s => s.id === at), cur = steps[i] || steps[0], nx = steps[i + 1];
  const secIdx = m.sections.findIndex(s => s.id === at);
  return { kind: 'lesson', m, at, title: cur.n ? cur.label : cur.id ? cur.label : m.title, count: secIdx >= 0 ? `${secIdx + 1} / ${m.sections.length}` : '', secIdx,
    next: nx ? { href: nx.href, label: nx.label } : nextModule ? { href: `#/m/${nextModule.id}`, label: `Module ${pad2(nextModule.n)}` } : { href: '#/', label: 'Map' } };
}
export function contentsSheet(course, m, at) {
  const { steps } = chain(course, m);
  return `<div class="sheet-head" style="--p:${pcol(m)}"><h2>${patch(m)}<span>${m.title}</span></h2><button class="iconbtn" type="button" data-close aria-label="Close contents">${icon('close')}</button></div>
    <ol class="sheet-list" style="--p:${pcol(m)}">${steps.map((s, i) => `<li class="${i === 1 + m.sections.length || i === 1 ? 'sep' : ''}"><a href="${s.href}" class="${s.id === at ? 'is-current' : ''} ${s.sec && secRead(m, s.id) ? 'is-done' : ''}" ${s.id === at ? 'aria-current="page"' : ''}><span class="n">${s.sec ? '<i class="sq"></i>' : ''}</span><span>${s.label}${s.sec && secRead(m, s.id) ? '<span class="vh">, read</span>' : ''}</span><span class="t">${s.sec ? s.sec.minutes + ' min' : ''}</span></a></li>`).join('')}</ol>
    <div class="sheet-more"><a href="#/search">${icon('search', 'icon--s')}Search</a><a href="#/glossary">${icon('glossary', 'icon--s')}Glossary</a><a href="#/m/${m.id}/sources">Sources</a></div>`;
}
export function rail(course, m, at) {
  const { steps } = chain(course, m);
  return `<aside class="rail" aria-label="Where you are"><nav class="chart chart--mini" aria-label="All modules">${course.modules.map(x => `<a class="chart-cell ${x.id === m.id ? 'is-here' : ''}" href="#/m/${x.id}" title="${esc(plain(x.title))}" ${x.id === m.id ? 'aria-current="true"' : ''}>${patch(x)}<span class="vh">Module ${x.n}, ${x.title}, ${stateWord(x)}</span></a>`).join('')}</nav>
    <nav class="rail-secs" aria-label="Sections of this module" style="--p:${pcol(m)}"><a class="rail-mod" href="#/m/${m.id}">${m.title}</a><ol>${steps.slice(1, 1 + m.sections.length).map(s => `<li><a href="${s.href}" class="${s.id === at ? 'is-current' : ''} ${secRead(m, s.id) ? 'is-done' : ''}" ${s.id === at ? 'aria-current="page"' : ''}><i class="sq" aria-hidden="true"></i><span>${s.label}</span></a></li>`).join('')}</ol></nav>
    <p class="rail-left">${PRACTICE.map(([id, label]) => `<a href="#/m/${m.id}/${id}" ${id === at ? 'aria-current="page"' : ''}>${label}</a>`).join('')}<a href="#/m/${m.id}/sources" ${at === 'sources' ? 'aria-current="page"' : ''}>Sources</a></p></aside>`;
}
export const pager = (prev, next) => `<nav class="pager" aria-label="Previous and next">${next ? `<a class="pager-next" href="${next.href}"><span><span class="pager-k">${next.k}</span><strong>${next.t}</strong></span>${icon('next')}</a>` : ''}${prev ? `<a class="pager-prev" href="${prev.href}">${icon('prev')}<span><span class="pager-k">${prev.k}</span><strong>${prev.t}</strong></span></a>` : ''}</nav>`;
export const missing = (what, id) => ({ title: 'Not found', dock: { kind: 'main' }, html: `<div class="page"><h1 class="page-title" tabindex="-1">${what} not found</h1><p class="lead">There is no ${what.toLowerCase()} at <code>${esc(id)}</code>. It may not be written yet.</p><p class="page-tools"><a class="btn btn--primary" href="#/">Back to the map</a></p></div>` });

// ---------------------------------------------------------------- home
export async function home(route, course) {
  const st = store.state, ms = course.modules, r = resume(course), nDue = due(course).length;
  const row = m => { const s = modState(m), cur = s === 'current', n = readCount(m);
    return `<li class="map-row is-${cur && !n && st.last?.m !== m.id ? 'new' : s}" id="row-${m.id}" style="--p:${pcol(m)}"><a class="map-link" href="#/m/${m.id}">${patch(m, 'map-node')}<span class="map-title"><span class="vh">Module ${m.n}. </span>${m.title}</span><span class="map-desc">${m.subtitle}</span><span class="map-outcome">${m.capability || ''}</span><span class="map-time">${cur && n ? minutesLeft(m) + ' min left' : m.minutes + ' min'}</span><span class="map-status">${stateWord(m)}</span></a></li>`; };
  const parts = course.parts.map(p => { const list = ms.filter(m => m.part === p.n); return list.length ? `<section class="map-part"><header class="map-part-head"><h3 class="map-part-t"><span class="vh">Part ${p.n}. </span>${p.title}</h3><span class="map-part-p">${list.filter(isRead).length} of ${list.length} read</span></header><ol class="map-list">${list.map(row).join('')}</ol></section>` : ''; }).join('');
  const cont = !r ? '' : `<a class="resume" href="${r.href}" style="--p:${pcol(r.m)}"><span><strong class="resume-title">${r.quiz ? 'Take the quiz for' : r.fresh ? 'Start with' : 'Continue with'} ${r.m.title}</strong>
      <span class="resume-where">${r.quiz ? 'All sections read. Pass the quiz to pass the module.' : `Section ${r.i + 1} of ${r.m.sections.length}: ${r.sec.title}. About ${r.left} min left.`}</span></span><span class="resume-go" aria-hidden="true">${icon('next')}</span></a>`;
  const entries = [['search', 'Search the course', 'press /'], ['glossary', 'Glossary', `${course.glossary.length} terms`], ['sources', 'Sources', `${ms.reduce((a, m) => a + m.sources.length, 0)} cited`], ['review', 'Review', nDue ? `${nDue} due` : 'nothing due'], ['notes', 'Notes', 'your answers'], ['colophon', 'How this course was built', '', 'built'], ['settings', 'Settings', '']];
  return {
    title: course.title, dock: { kind: 'main', current: 'map' },
    html: `<div class="home"><div class="home-side"><section class="cover" aria-labelledby="course-title">
      <h1 class="cover-title" id="course-title" tabindex="-1">${course.title}</h1>
      <p class="cover-premise">${course.tagline}</p>
      ${cont}${nDue ? `<a class="due" href="#/review"><span><b>Review due</b><span>${nDue} item${nDue > 1 ? 's' : ''} from modules you have read. About ${Math.max(1, Math.round(Math.min(nDue, 12) * 0.4))} min.</span></span><span class="resume-go" aria-hidden="true">${icon('next')}</span></a>` : ''}
      <nav class="chart" aria-label="Every module, by progress">${ms.map(m => `<a class="chart-cell" href="#/m/${m.id}" title="${esc(plain(m.title))}">${patch(m)}<span class="vh">Module ${m.n}, ${m.title}, ${stateWord(m)}</span></a>`).join('')}</nav>
      <p class="chart-key">One patch per module, in course order. The fill rises as you read; a corner mark means the quiz is passed.</p>
    </section>
    <nav class="entry" aria-label="Reference and tools"><h2>Reference</h2><ul class="rows">${entries.map(([id, t, d, ic]) => `<li><a href="#/${id}">${icon(ic || id)}<span class="row-t">${t}</span><span class="row-d">${d}</span></a></li>`).join('')}</ul></nav></div>
    <section class="map" id="map" aria-labelledby="map-title"><div class="map-head"><h2 id="map-title">Modules</h2><p>${ms.length} modules, ${mins(course.minutes)}</p></div>
      <div class="map-body">${parts}</div>
      <p class="foot">A course by Luis Merino. Your progress stays on this device.</p></section></div>`,
  };
}

// ---------------------------------------------------------------- module overview
export async function module(route, course) {
  const m = course.byId[route.m]; if (!m) return missing('Module', route.m);
  const part = partOf(course, m), { steps, nextModule, prevModule } = chain(course, m), q = quizBest(m), ex = store.mod(m.id).ex, cur = m.sections.findIndex(s => !secRead(m, s.id));
  const labs = m.labs?.length || 0, sources = m.sources.length;
  const practice = [['quiz', 'Quiz', q === null ? `${m.quiz.length} questions` : `best ${pct(q)}${q >= 0.8 ? ', passed' : ''}`], ['cards', 'Flashcards', `${m.cards.length} cards`], ['exercise', 'Exercise', ex.phone || ex.transfer ? 'answer saved' : m.exercise?.title || ''], ['sheet', 'Summary sheet', 'one screen, prints'], ['sources', 'Sources for this module', `${sources}`]];
  return {
    title: plain(m.title), dock: dockFor(course, m, ''), sheet: contentsSheet(course, m, ''),
    html: `<div class="lesson-layout">${rail(course, m, '')}<article class="lesson">${runhead(m, part.title, '#/')}<header class="lesson-head">
      <h1 class="lesson-title" tabindex="-1">${m.title}</h1><p class="lead">${m.subtitle}</p>
      <p class="facts">${m.sections.length} sections, ${readCount(m)} read. ${m.minutes} min. ${labs ? `${labs} ${labs === 1 ? 'lab' : 'labs'}` : 'No lab'}. Quiz ${q === null ? 'not taken' : `best ${pct(q)}`}.</p>
      ${/fixture/i.test(m.summary || '') ? `<p class="fixture">${m.summary}</p>` : ''}
      <div class="capability"><h2>After this module you can</h2><p>${m.capability || m.summary}</p></div>
      <div class="objectives"><h2>On the way there</h2><ul class="plain-list plain-list--mark">${m.objectives.map(o => `<li><span>${o}</span></li>`).join('')}</ul></div></header>
      <h2 class="h2">Sections</h2><ol class="seclist" style="--p:${pcol(m)}">${steps.slice(1, 1 + m.sections.length).map((s, i) => `<li class="${secRead(m, s.id) ? 'is-done' : i === cur ? 'is-current' : ''}"><a href="${s.href}"><i class="sq" aria-hidden="true"></i><span class="t"><span class="vh">Section ${i + 1}. </span>${s.label}</span><span class="d">${secRead(m, s.id) ? 'read' : s.sec.minutes + ' min'}</span></a></li>`).join('')}</ol>
      <h2 class="h2">Practice</h2><ul class="rows">${practice.map(([id, t, d]) => `<li><a href="#/m/${m.id}/${id}">${icon(id)}<span class="row-t">${t}</span><span class="row-d">${d}</span></a></li>`).join('')}</ul>
      ${pager(prevModule ? { href: `#/m/${prevModule.id}`, k: 'Previous module', t: prevModule.title } : { href: '#/', k: 'Back to', t: 'Module map' }, cur >= 0 ? { href: steps[cur + 1].href, k: readCount(m) ? `Continue, section ${cur + 1} of ${m.sections.length}` : `Start, ${m.sections[0].minutes} min`, t: m.sections[cur].title } : nextModule ? { href: `#/m/${nextModule.id}`, k: 'Next module', t: nextModule.title } : null)}
    </article></div>`,
  };
}

// ---------------------------------------------------------------- section reader
export async function section(route, course) {
  const m = course.byId[route.m]; if (!m) return missing('Module', route.m);
  const idx = m.sections.findIndex(s => s.id === route.s); if (idx < 0) return missing('Section', `${route.m}/${route.s}`);
  const sec = m.sections[idx], secs = await loadModule(m), node = secs.get(sec.id)?.cloneNode(true);
  if (!node) return missing('Section', `${route.m}/${route.s}`);
  node.querySelector('h2')?.remove();
  // the section title is the page's h1, so the section's own subheads step up one level
  node.querySelectorAll('h3').forEach(h => { const n = document.createElement('h2'); for (const a of h.attributes) n.setAttribute(a.name, a.value); n.classList.add('sub'); n.append(...h.childNodes); h.replaceWith(n); });
  const { steps } = chain(course, m), prev = steps[idx], next = steps[idx + 2], st = store.mod(m.id), was = st.secs[sec.id] || {};
  return {
    title: `${m.n}.${idx + 1} ${sec.title}`, dock: dockFor(course, m, sec.id), sheet: contentsSheet(course, m, sec.id), scroll: was.read ? 0 : was.y || 0,
    html: `<div class="lesson-layout">${rail(course, m, sec.id)}<article class="lesson">${runhead(m)}<header class="sec-top">
      <h1 class="sec-head" tabindex="-1">${sec.title}</h1><p class="sec-meta">Section ${idx + 1} of ${m.sections.length}, ${sec.minutes} min</p></header>
      <div class="prose" id="prose"></div>
      <p class="sec-end" id="sec-end" role="status">End of section ${idx + 1} of ${m.sections.length}. <b>${was.read ? 'Marked as read.' : 'Reaching this line marks it read.'}</b></p>
      ${pager({ href: prev.href, k: idx ? 'Previous section' : 'Back to', t: idx ? prev.label : 'Module overview' }, { href: next.href, k: next.sec ? `Next section, ${next.sec.minutes} min` : 'Sections done. Next, practice', t: next.label })}
    </article></div>`,
    mount(root) {
      const prose = $('#prose', root); prose.append(...node.childNodes);
      const undo = hydrate(prose, { course, m, sid: sec.id });
      store.state.last = { m: m.id, s: sec.id }; st.secs[sec.id] ??= {}; store.save(false);
      const end = $('#sec-end', root);
      const io = new IntersectionObserver(es => {
        if (!es.some(e => e.isIntersecting) || st.secs[sec.id].read) return;
        st.secs[sec.id].read = Date.now(); store.save();
        $('b', end).textContent = 'Marked as read.';
        document.dispatchEvent(new CustomEvent('progress', { detail: { m, sid: sec.id } }));
      }, { rootMargin: '0px 0px -72px 0px' });
      io.observe(end);
      let tick = 0;
      const onScroll = () => { if (tick) return; tick = setTimeout(() => { tick = 0; if (root.isConnected && $('#sec-end', root)) { st.secs[sec.id].y = Math.round(scrollY); store.save(false); } }, 250); };
      addEventListener('scroll', onScroll, { passive: true });
      return () => { removeEventListener('scroll', onScroll); clearTimeout(tick); io.disconnect(); undo(); store.flush(); };
    },
  };
}
