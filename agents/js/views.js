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
  return { kind: 'lesson', m, at, title: cur.n ? `${cur.n} ${cur.label}` : `${pad2(m.n)} ${cur.label}`, count: secIdx >= 0 ? `${secIdx + 1} / ${m.sections.length}` : '', secIdx,
    next: nx ? { href: nx.href, label: nx.label } : nextModule ? { href: `#/m/${nextModule.id}`, label: `Module ${pad2(nextModule.n)}` } : { href: '#/', label: 'Map' } };
}
export function contentsSheet(course, m, at) {
  const { steps } = chain(course, m);
  return `<div class="sheet-head"><h2>${pad2(m.n)} ${m.title}</h2><button class="iconbtn" type="button" data-close aria-label="Close contents">${icon('close')}</button></div>
    <ol class="sheet-list">${steps.map((s, i) => `<li class="${i === 1 + m.sections.length || i === 1 ? 'sep' : ''}"><a href="${s.href}" class="${s.id === at ? 'is-current' : ''} ${s.sec && secRead(m, s.id) ? 'is-done' : ''}" ${s.id === at ? 'aria-current="page"' : ''}><span class="n">${s.n || ''}</span><span>${s.label}${s.sec && secRead(m, s.id) ? '<span class="vh">, read</span>' : ''}</span><span class="t">${s.sec ? s.sec.minutes + ' min' : ''}</span></a></li>`).join('')}</ol>
    <div class="sheet-more"><a href="#/search">${icon('search', 'icon--s')}Search</a><a href="#/glossary">${icon('glossary', 'icon--s')}Glossary</a><a href="#/m/${m.id}/sources">Sources</a></div>`;
}
export function rail(course, m, at) {
  const { steps } = chain(course, m), cur = store.state.last?.m;
  const rows = course.parts.map(p => { const ms = course.modules.filter(x => x.part === p.n); return ms.length ? `<div class="minimap-row"><span class="minimap-part">${roman(p.n)}</span><span class="minimap-nodes">${ms.map(x => `<a class="mm is-${modState(x) === 'current' && x.id !== cur ? 'new' : modState(x)} ${x.id === m.id ? 'is-here' : ''}" href="#/m/${x.id}" title="${pad2(x.n)} ${esc(plain(x.title))}" ${x.id === m.id ? 'aria-current="true"' : ''}><span class="vh">${pad2(x.n)} ${x.title}, ${stateWord(x)}</span></a>`).join('')}</span></div>` : ''; }).join('');
  return `<aside class="rail" aria-label="Where you are"><h2>Course</h2><nav class="minimap" aria-label="All modules">${rows}</nav><p class="minimap-key">Ringed: this module. Heavy ring: where you left off.</p>
    <nav class="rail-secs" aria-label="Sections of this module"><a class="rail-mod" href="#/m/${m.id}">${pad2(m.n)} ${m.title}</a><ol>${steps.slice(1, 1 + m.sections.length).map(s => `<li><a href="${s.href}" class="${s.id === at ? 'is-current' : secRead(m, s.id) ? 'is-done' : ''}" ${s.id === at ? 'aria-current="page"' : ''}><span><span class="n">${s.n}</span>${s.label}</span></a></li>`).join('')}</ol></nav>
    <p class="rail-left">${PRACTICE.map(([id, label]) => `<a href="#/m/${m.id}/${id}" ${id === at ? 'aria-current="page"' : ''}>${label}</a>`).join('')}<a href="#/m/${m.id}/sources">Sources</a></p></aside>`;
}
export const pager = (prev, next) => `<nav class="pager" aria-label="Previous and next">${next ? `<a class="pager-next" href="${next.href}"><span><span class="pager-k">${next.k}</span><strong>${next.t}</strong></span>${icon('next')}</a>` : ''}${prev ? `<a class="pager-prev" href="${prev.href}">${icon('prev')}<span><span class="pager-k">${prev.k}</span><strong>${prev.t}</strong></span></a>` : ''}</nav>`;
export const missing = (what, id) => ({ title: 'Not found', dock: { kind: 'main' }, html: `<div class="page"><h1 class="page-title" tabindex="-1">${what} not found</h1><p class="lead">There is no ${what.toLowerCase()} at <code>${esc(id)}</code>. It may not be written yet.</p><p class="page-tools"><a class="btn btn--primary" href="#/">Back to the map</a></p></div>` });

// ---------------------------------------------------------------- home
let plotted = false;
function drawWires(map) {
  const body = $('.map-body', map), svg = $('.map-wires', map), box = body.getBoundingClientRect(), rows = $$('.map-row', map);
  svg.replaceChildren(); svg.setAttribute('viewBox', `0 0 ${svg.clientWidth} ${box.height}`); svg.setAttribute('height', box.height);
  const pos = rows.map(r => { const n = $('.map-node', r).getBoundingClientRect(); return { x: n.left - box.left + n.width / 2, y: n.top - box.top + n.height / 2, done: /is-(read|passed)/.test(r.className), big: r.classList.contains('is-current') }; });
  pos.slice(1).forEach((to, i) => {
    const from = pos[i], p = document.createElementNS(NS, 'path');
    p.setAttribute('d', `M${from.x} ${from.y + (from.big ? 12 : 8)}V${to.y - (to.big ? 12 : 8)}`); p.setAttribute('class', 'wire ' + (from.done ? 'wire--inked' : 'wire--open'));
    if (from.done) { p.setAttribute('pathLength', '1'); p.style.animationDelay = i * 70 + 'ms'; }
    svg.append(p);
  });
}
export async function home(route, course) {
  const st = store.state, ms = course.modules, nRead = ms.filter(isRead).length, nPass = ms.filter(m => modState(m) === 'passed').length, r = resume(course), nDue = due(course).length;
  const row = m => { const s = modState(m), cur = s === 'current', n = readCount(m);
    return `<li class="map-row is-${cur && !n && st.last?.m !== m.id ? 'new' : s}" id="row-${m.id}"><a class="map-link" href="#/m/${m.id}"><span class="map-node" aria-hidden="true"></span><span class="map-num">${pad2(m.n)}</span><span class="map-title">${m.title}</span><span class="map-desc">${m.subtitle}</span><span class="map-outcome">${m.capability || ''}</span><span class="map-time">${cur && n ? minutesLeft(m) + ' min left' : m.minutes + ' min'}</span><span class="map-status">${cur && n ? segs(m.sections.length, i => secRead(m, m.sections[i].id)) : ''}${stateWord(m)}</span></a></li>`; };
  const parts = course.parts.map(p => { const list = ms.filter(m => m.part === p.n); return list.length ? `<section class="map-part"><header class="map-part-head"><span class="map-part-n">Part ${roman(p.n)}</span><h3 class="map-part-t">${p.title}</h3><span class="map-part-p">${list.filter(isRead).length} of ${list.length}<span class="vh"> read</span></span></header><ol class="map-list">${list.map(row).join('')}</ol></section>` : ''; }).join('');
  const cont = !r ? '' : `<a class="resume" href="${r.href}"><span><span class="resume-kicker">${r.fresh ? 'Start with' : 'Continue'} module ${pad2(r.m.n)}</span><strong class="resume-title">${r.m.title}</strong>
      <span class="resume-where">${r.quiz ? 'All sections read. Take the quiz to pass the module.' : `Section ${r.i + 1} of ${r.m.sections.length}: ${r.sec.title}. About ${r.left} min left.`}</span>${r.quiz ? '' : segs(r.m.sections.length, i => secRead(r.m, r.m.sections[i].id), r.i)}</span><span class="resume-go" aria-hidden="true">${icon('next')}</span></a>`;
  const entries = [['search', 'Search the course', 'press /'], ['glossary', 'Glossary', `${course.glossary.length} terms`], ['sources', 'Sources', `${ms.reduce((a, m) => a + m.sources.length, 0)} cited`], ['review', 'Review', nDue ? `${nDue} due` : 'nothing due'], ['notes', 'Notes', 'your answers'], ['colophon', 'How this course was built', '', 'built'], ['settings', 'Settings', '']];
  return {
    title: course.title, dock: { kind: 'main', current: 'map' },
    html: `<div class="home"><div class="home-side"><section class="cover" aria-labelledby="course-title">
      <h1 class="cover-title" id="course-title" tabindex="-1">${course.title.split(' ').map(w => `<span>${w}</span>`).join(' ')}</h1>
      <p class="cover-premise">${course.tagline}</p>
      <dl class="tblock"><div class="tblock-cell"><dt>Modules</dt><dd>${ms.length} in ${new Set(ms.map(m => m.part)).size} parts</dd></div><div class="tblock-cell"><dt>Reading time</dt><dd>${mins(course.minutes)}</dd></div>
        <div class="tblock-cell"><dt>You have read</dt><dd>${nRead} of ${ms.length}</dd></div><div class="tblock-cell"><dt>Quizzes passed</dt><dd>${nPass} of ${ms.length}</dd></div></dl>
      ${cont}${nDue ? `<a class="due" href="#/review"><span><b>Review due</b><span>${nDue} item${nDue > 1 ? 's' : ''} from modules you have read. About ${Math.max(1, Math.round(Math.min(nDue, 12) * 0.4))} min.</span></span><span class="resume-go" aria-hidden="true">${icon('next')}</span></a>` : ''}
    </section>
    <nav class="entry" aria-label="Reference and tools"><h2>Reference</h2><ul class="rows">${entries.map(([id, t, d, ic]) => `<li><a href="#/${id}">${icon(ic || id)}<span class="row-t">${t}</span><span class="row-d">${d}</span></a></li>`).join('')}</ul></nav></div>
    <section class="map" id="map" aria-labelledby="map-title"><div class="map-head"><h2 id="map-title">Module map</h2><p>Lines connect a module to the one it builds on.</p></div>
      <div class="map-body"><svg class="map-wires" aria-hidden="true"></svg>${parts}</div>
      <ul class="legend" aria-label="Legend"><li><span class="map-node"></span><span>Open node: not started.</span></li><li class="is-current"><span class="map-node"></span><span>Marker: in progress. The ticks are its sections.</span></li><li class="is-read"><span class="map-node"></span><span>Solid: every section read.</span></li><li class="is-passed"><span class="map-node"></span><span>Solid in a ring: quiz passed at 80% or more.</span></li>
        <li><svg class="legend-wire" viewBox="0 0 24 20" aria-hidden="true"><path class="wire wire--inked" d="M12 1v18"/></svg><span>Inked wire: the module above is read.</span></li><li><svg class="legend-wire" viewBox="0 0 24 20" aria-hidden="true"><path class="wire wire--open" d="M12 1v18"/></svg><span>Dotted wire: it is not read yet. Nothing is locked.</span></li></ul>
      <p class="foot">A course by Luis Merino. Your progress stays on this device.</p></section></div>`,
    mount(root) {
      const map = $('.map', root), draw = () => drawWires(map);
      draw(); document.fonts?.ready.then(() => map.isConnected && draw());
      if (!plotted && !reducedMotion()) { map.classList.add('is-plotting'); setTimeout(() => map.classList.remove('is-plotting'), 1800); }
      plotted = true;
      const ro = new ResizeObserver(draw); ro.observe($('.map-body', map));
      return () => ro.disconnect();
    },
  };
}

// ---------------------------------------------------------------- module overview
export async function module(route, course) {
  const m = course.byId[route.m]; if (!m) return missing('Module', route.m);
  const part = partOf(course, m), { steps, nextModule, prevModule } = chain(course, m), q = quizBest(m), ex = store.mod(m.id).ex, cur = m.sections.findIndex(s => !secRead(m, s.id));
  const labs = m.labs?.length || 0, sources = m.sources.length;
  const practice = [['quiz', 'Quiz', q === null ? `${m.quiz.length} questions` : `best ${pct(q)}${q >= 0.8 ? ', passed' : ''}`], ['cards', 'Flashcards', `${m.cards.length} cards`], ['exercise', 'Exercise', ex.phone || ex.transfer ? 'answer saved' : m.exercise?.title || ''], ['sheet', 'Summary sheet', 'one screen, prints'], ['sources', 'Sources for this module', `${sources}`]];
  return {
    title: `${pad2(m.n)} ${plain(m.title)}`, dock: dockFor(course, m, ''), sheet: contentsSheet(course, m, ''),
    html: `<div class="lesson-layout">${rail(course, m, '')}<article class="lesson"><header class="lesson-head">
      <p class="kicker"><a href="#/">Part ${roman(part.n)}. ${part.title}</a></p>
      <h1 class="lesson-title" tabindex="-1">${m.title}</h1><p class="lead">${m.subtitle}</p>
      <dl class="tblock"><div class="tblock-cell tblock-cell--num"><dt>Module</dt><dd>${pad2(m.n)}</dd></div><div class="tblock-cell"><dt>Reading</dt><dd>${m.minutes} min</dd></div><div class="tblock-cell"><dt>Sections</dt><dd>${readCount(m)} of ${m.sections.length} read</dd></div>
        <div class="tblock-cell"><dt>${labs === 1 ? 'Lab' : 'Labs'}</dt><dd>${labs || 'none'}</dd></div><div class="tblock-cell"><dt>Quiz</dt><dd>${q === null ? 'not taken' : pct(q)}</dd></div></dl>
      ${/fixture/i.test(m.summary || '') ? `<p class="fixture">${m.summary}</p>` : ''}
      <div class="capability"><h2>After this module you can</h2><p>${m.capability || m.summary}</p></div>
      <div class="objectives"><h2>On the way there</h2><ol class="plain-list">${m.objectives.map(o => `<li><span>${o}</span></li>`).join('')}</ol></div></header>
      <h2 class="h2">Sections</h2><ol class="seclist">${steps.slice(1, 1 + m.sections.length).map((s, i) => `<li class="${secRead(m, s.id) ? 'is-done' : i === cur ? 'is-current' : ''}"><a href="${s.href}"><span class="node" aria-hidden="true"></span><span class="n">${s.n}</span><span class="t">${s.label}</span><span class="d">${secRead(m, s.id) ? 'read' : s.sec.minutes + ' min'}</span></a></li>`).join('')}</ol>
      <h2 class="h2">Practice</h2><ul class="rows">${practice.map(([id, t, d]) => `<li><a href="#/m/${m.id}/${id}">${icon(id)}<span class="row-t">${t}</span><span class="row-d">${d}</span></a></li>`).join('')}</ul>
      ${pager(prevModule ? { href: `#/m/${prevModule.id}`, k: `Previous, module ${pad2(prevModule.n)}`, t: prevModule.title } : { href: '#/', k: 'Back to', t: 'Module map' }, cur >= 0 ? { href: steps[cur + 1].href, k: readCount(m) ? `Continue, section ${cur + 1} of ${m.sections.length}` : `Start, ${m.sections[0].minutes} min`, t: m.sections[cur].title } : nextModule ? { href: `#/m/${nextModule.id}`, k: `Next, module ${pad2(nextModule.n)}`, t: nextModule.title } : null)}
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
  const { steps } = chain(course, m), prev = steps[idx], next = steps[idx + 2], st = store.mod(m.id), was = st.secs[sec.id] || {};
  return {
    title: `${m.n}.${idx + 1} ${sec.title}`, dock: dockFor(course, m, sec.id), sheet: contentsSheet(course, m, sec.id), scroll: was.read ? 0 : was.y || 0,
    html: `<div class="lesson-layout">${rail(course, m, sec.id)}<article class="lesson"><header class="sec-top"><p class="kicker"><a href="#/m/${m.id}">${pad2(m.n)} ${m.title}</a></p>
      <h1 class="sec-head" tabindex="-1"><span class="sec-num">Section ${m.n}.${idx + 1}, ${sec.minutes} min<span class="vh">. </span></span>${sec.title}</h1></header>
      <div class="prose" id="prose"></div>
      <p class="sec-end" id="sec-end"><span>End of section ${m.n}.${idx + 1}</span><b>${was.read ? 'Read' : ''}</b></p>
      ${pager({ href: prev.href, k: idx ? `Previous, ${prev.n}` : 'Back to', t: idx ? prev.label : 'Module overview' }, { href: next.href, k: next.sec ? `Next, ${next.n}, ${next.sec.minutes} min` : 'Sections done. Next, practice', t: next.label })}
    </article></div>`,
    mount(root) {
      const prose = $('#prose', root); prose.append(...node.childNodes);
      const undo = hydrate(prose, { course, m, sid: sec.id });
      store.state.last = { m: m.id, s: sec.id }; st.secs[sec.id] ??= {}; store.save(false);
      const end = $('#sec-end', root);
      const io = new IntersectionObserver(es => {
        if (!es.some(e => e.isIntersecting) || st.secs[sec.id].read) return;
        st.secs[sec.id].read = Date.now(); store.save();
        $('b', end).textContent = 'Read';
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
