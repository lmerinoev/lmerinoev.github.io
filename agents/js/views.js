// Views for home, a module overview and the section reader. A view is an async function
// (route, course) -> { title, html, nav?, toc?, scroll?, mount?(root) -> cleanup }.
// nav: { m, at } marks the current module and step in the side navigation; { page } marks a reference page.
import { $, $$, esc, icon, octicon, mins, plain, pct, progressBar, label, flash } from './dom.js';
import { store, secRead, readCount, quizBest, minutesLeft, modState, isRead } from './store.js';
import { loadModule } from './data.js';
import { hydrate } from './hydrate.js';
import { due } from './review.js';

export const PRACTICE = [['quiz', 'Quiz'], ['cards', 'Flashcards'], ['exercise', 'Exercise'], ['sheet', 'Summary sheet']];
export const partOf = (course, m) => course.parts.find(p => p.n === m.part) || { n: m.part, title: '' };
export const stateWord = m => ({ new: 'Not started', current: readCount(m) ? `${readCount(m)} of ${m.sections.length} sections read` : 'Started', read: 'Read', passed: `Passed, quiz ${pct(quizBest(m) || 0)}` }[modState(m)]);
// The state of a module as a Primer Label (read, passed) or a ProgressBar (in progress).
export function stateBadge(m) {
  const s = modState(m), n = readCount(m);
  if (s === 'passed') return label(`${octicon('check')} Passed`, 'success');
  if (s === 'read') return label('Read', 'success');
  if (n) return `<span class="app-row-progress">${progressBar([{ v: n / m.sections.length }], `${n} of ${m.sections.length} sections read`, 'small')}<span class="f6 color-fg-muted">${n}/${m.sections.length}</span></span>`;
  return s === 'current' ? label('Started', 'accent') : '';
}
export const moduleProgress = m => progressBar([{ v: readCount(m) / m.sections.length }], `${readCount(m)} of ${m.sections.length} sections read`);

// The reading order inside a module: overview, each section, then the practice steps.
export function chain(course, m) {
  const steps = [{ id: '', href: `#/m/${m.id}`, label: 'Overview' }, ...m.sections.map((s, i) => ({ id: s.id, href: `#/m/${m.id}/${s.id}`, label: s.title, n: `${m.n}.${i + 1}`, sec: s })), ...PRACTICE.map(([id, label]) => ({ id, href: `#/m/${m.id}/${id}`, label }))];
  const i = course.modules.indexOf(m);
  return { steps, nextModule: course.modules[i + 1], prevModule: course.modules[i - 1] };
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

// ---- side navigation: the same markup in the desktop sidebar and the phone drawer ----
export function sideNav(course, nav = {}) {
  const cur = nav.m, at = nav.at ?? null;
  const item = (href, text, current, extra = '') => `<a class="SideNav-item" href="${href}"${current ? ' aria-current="page"' : ''}>${text}${extra}</a>`;
  const top = [['#/', 'home', 'Home', 'home'], ['#/review', 'review', 'Review', 'review'], ['#/search', 'search', 'Search', 'search'], ['#/glossary', 'glossary', 'Glossary', 'glossary'], ['#/sources', 'sources', 'Sources', 'sources'], ['#/notes', 'notes', 'Notes', 'notes']];
  const n = due(course).length;
  const mod = m => {
    const here = cur && cur.id === m.id, done = isRead(m);
    const row = `<a class="SideNav-item app-nav-mod" href="#/m/${m.id}"${here && at === '' ? ' aria-current="page"' : ''}${here ? ' data-open' : ''}><span class="app-nav-n">${m.n}</span><span class="flex-auto">${m.title}</span>${done ? `${octicon('check', '', 'fgColor-success')}<span class="sr-only">, read</span>` : ''}</a>`;
    if (!here) return row;
    const { steps } = chain(course, m);
    const sub = [...steps.slice(1, 1 + m.sections.length), ...PRACTICE.map(([id, l]) => ({ id, href: `#/m/${m.id}/${id}`, label: l })), { id: 'sources', href: `#/m/${m.id}/sources`, label: 'Sources' }]
      .map(s => `<a class="SideNav-subItem" href="${s.href}"${s.id === at ? ' aria-current="page"' : ''}>${s.sec && secRead(m, s.id) ? `${octicon('check', '', 'fgColor-success')}<span class="sr-only">Read: </span>` : s.sec ? octicon('circle', '', 'app-nav-dot') : ''}${s.label}</a>`).join('');
    return row + `<div class="app-nav-sub">${sub}</div>`;
  };
  return `<div class="app-nav">
    <nav class="SideNav app-nav-block" aria-label="Pages">${top.map(([href, ic, t, page]) => item(href, `${icon(ic)}<span class="flex-auto">${t}</span>`, nav.page === page, page === 'review' && n ? `<span class="Counter" title="${n} due">${n}<span class="sr-only"> due</span></span>` : '')).join('')}</nav>
    ${course.parts.map(p => { const list = course.modules.filter(m => m.part === p.n); return list.length ? `<h2 class="app-nav-part">Part ${p.n}. ${p.title}</h2><nav class="SideNav app-nav-block" aria-label="Part ${p.n}: ${esc(p.title)}">${list.map(mod).join('')}</nav>` : ''; }).join('')}
    <nav class="SideNav app-nav-block" aria-label="About">${item('#/colophon', `${icon('built')}<span class="flex-auto">How this course was built</span>`, nav.page === 'colophon')}${item('#/settings', `${icon('settings')}<span class="flex-auto">Settings</span>`, nav.page === 'settings')}</nav>
  </div>`;
}

// ---- page furniture ----
export function crumbs(course, m, last) {
  const part = partOf(course, m), items = [['#/', `Part ${part.n}. ${part.title}`], [`#/m/${m.id}`, `${m.n}. ${m.title}`]];
  if (last) items.push(last);
  return `<nav aria-label="Breadcrumb" class="app-crumbs"><ol>${items.map(([href, t], i) => `<li class="breadcrumb-item${i === items.length - 1 ? ' breadcrumb-item-selected' : ''}"><a href="${href}"${i === items.length - 1 ? ' aria-current="page"' : ''}>${t}</a></li>`).join(' ')}</ol></nav>`;
}
export const pager = (prev, next) => `<nav class="app-pager" aria-label="Previous and next">${prev ? `<a class="app-pager-link" rel="prev" href="${prev.href}"${prev.attrs || ''}><span class="app-pager-k">${octicon('chevron-left')}${prev.k}</span><span class="app-pager-t">${prev.t}</span></a>` : '<span></span>'}${next ? `<a class="app-pager-link app-pager-next" rel="next" href="${next.href}"${next.attrs || ''}><span class="app-pager-k">${next.k}${octicon('chevron-right')}</span><span class="app-pager-t">${next.t}</span></a>` : ''}</nav>`;
export const article = (inner, cls = '') => `<article class="app-article ${cls}">${inner}</article>`;
export const missing = (what, id) => ({ title: 'Not found', html: article(`<h1 class="app-title" tabindex="-1">${what} not found</h1>${flash('error', `There is no ${what.toLowerCase()} at <code>${esc(id)}</code>. It may not be written yet.`)}<p class="mt-3"><a class="btn btn-primary" href="#/">Go to the course home</a></p>`) });

// ---------------------------------------------------------------- home
export async function home(route, course) {
  const ms = course.modules, r = resume(course), nDue = due(course).length;
  const row = m => `<li class="Box-row app-row"><div class="app-row-main"><a class="app-row-title" href="#/m/${m.id}"><span class="color-fg-muted">${m.n}.</span> ${m.title}</a><p class="app-row-desc">${m.subtitle}</p></div><div class="app-row-meta"><span class="f6 color-fg-muted">${modState(m) === 'current' && readCount(m) ? minutesLeft(m) + ' min left' : m.minutes + ' min'}</span>${stateBadge(m)}</div></li>`;
  const parts = course.parts.map(p => { const list = ms.filter(m => m.part === p.n); return list.length ? `<section class="Box mb-4" aria-labelledby="part-${p.n}"><div class="Box-header d-flex flex-items-center"><h3 class="Box-title flex-auto" id="part-${p.n}">Part ${p.n}. ${p.title}</h3><span class="f6 color-fg-muted">${list.filter(isRead).length} of ${list.length} read</span></div><ul>${list.map(row).join('')}</ul></section>` : ''; }).join('');
  const cta = !r ? '' : `<div class="app-cta"><a class="btn btn-primary btn-large" href="${r.href}">${r.quiz ? 'Take the quiz' : r.fresh ? 'Start the course' : 'Continue'}</a><p class="color-fg-muted mb-0">${r.quiz ? `All sections of ${r.m.title} read. Pass the quiz to pass the module.` : `${r.m.n}. ${r.m.title}, section ${r.i + 1} of ${r.m.sections.length}: ${r.sec.title}. About ${r.left} min left in the module.`}</p></div>`;
  const ref = [['search', 'Search', 'Every section, offline'], ['glossary', 'Glossary', `${course.glossary.length} terms`], ['sources', 'Sources', `${ms.reduce((a, m) => a + m.sources.length, 0)} cited`], ['review', 'Review', nDue ? `${nDue} due` : 'Nothing due'], ['notes', 'Notes', 'Your exercise answers'], ['colophon', 'How this course was built', '', 'built'], ['settings', 'Settings', 'Theme, progress file, reset']];
  return {
    title: course.title, nav: { page: 'home' },
    html: article(`<h1 class="app-title" tabindex="-1">${course.title}</h1>
      <p class="app-lead">${course.tagline}</p>
      <p class="f6 color-fg-muted">${ms.length} modules, ${mins(course.minutes)}. Your progress stays on this device.</p>
      ${cta}
      ${nDue ? flash('', `<strong>${nDue} review item${nDue > 1 ? 's' : ''} due</strong> from modules you have read. <a href="#/review">Start review</a>`, 'role="note"') : ''}
      <h2 class="app-h2" id="modules">Modules</h2>${parts}
      <h2 class="app-h2">Reference</h2>
      <nav class="Box" aria-label="Reference"><ul>${ref.map(([id, t, d, ic]) => `<li class="Box-row app-row app-row--link"><a class="app-row-title" href="#/${id}">${icon(ic || id)} ${t}</a><span class="f6 color-fg-muted">${d}</span></li>`).join('')}</ul></nav>
      <p class="app-foot">A course by Luis Merino.</p>`, 'app-article--wide'),
  };
}

// ---------------------------------------------------------------- module overview
export async function module(route, course) {
  const m = course.byId[route.m]; if (!m) return missing('Module', route.m);
  const { steps, nextModule, prevModule } = chain(course, m), q = quizBest(m), ex = store.mod(m.id).ex, cur = m.sections.findIndex(s => !secRead(m, s.id));
  const labs = m.labs?.length || 0, n = readCount(m);
  const practice = [['quiz', 'Quiz', q === null ? `${m.quiz.length} questions` : `Best ${pct(q)}`, q !== null && q >= 0.8 ? label('Passed', 'success') : ''], ['cards', 'Flashcards', `${m.cards.length} cards`, ''], ['exercise', 'Exercise', m.exercise?.title || '', ex.phone || ex.transfer ? label('Answer saved') : ''], ['sheet', 'Summary sheet', 'One screen, prints', ''], ['sources', 'Sources', `${m.sources.length} sources`, '']];
  const start = cur >= 0 ? `<a class="btn btn-primary" href="${steps[cur + 1].href}">${n ? `Continue with section ${cur + 1}` : 'Start the module'}</a>` : `<a class="btn btn-primary" href="#/m/${m.id}/quiz">${q === null ? 'Take the quiz' : 'Retake the quiz'}</a>`;
  return {
    title: plain(m.title), nav: { m, at: '' },
    html: article(`${crumbs(course, m)}
      <h1 class="app-title" tabindex="-1">${m.title}</h1><p class="app-lead">${m.subtitle}</p>
      <p class="app-meta">${label(`${m.sections.length} sections`)} ${label(`${m.minutes} min`)} ${label(labs ? `${labs} ${labs === 1 ? 'lab' : 'labs'}` : 'No lab')} ${label(q === null ? 'Quiz not taken' : `Quiz best ${pct(q)}`, q !== null && q >= 0.8 ? 'success' : '')}</p>
      <div class="app-readstate">${moduleProgress(m)}<span class="f6 color-fg-muted">${n} of ${m.sections.length} sections read</span></div>
      <p>${start}</p>
      ${/fixture/i.test(m.summary || '') ? flash('warn', m.summary) : ''}
      <div class="markdown-body app-md"><h2>After this module you can</h2><p>${m.capability || m.summary}</p>
      <h2>On the way there</h2><ul>${m.objectives.map(o => `<li>${o}</li>`).join('')}</ul></div>
      <h2 class="app-h2">Sections</h2>
      <ol class="Box">${steps.slice(1, 1 + m.sections.length).map((s, i) => `<li class="Box-row app-row"><div class="app-row-main"><a class="app-row-title" href="${s.href}"${i === cur ? ' aria-describedby="next-up"' : ''}><span class="color-fg-muted">${m.n}.${i + 1}</span> ${s.label}</a></div><div class="app-row-meta"><span class="f6 color-fg-muted">${s.sec.minutes} min</span>${secRead(m, s.id) ? label('Read', 'success') : i === cur ? `<span id="next-up">${label('Up next', 'accent')}</span>` : ''}</div></li>`).join('')}</ol>
      <h2 class="app-h2">Practice</h2>
      <ul class="Box">${practice.map(([id, t, d, b]) => `<li class="Box-row app-row"><div class="app-row-main"><a class="app-row-title" href="#/m/${m.id}/${id}">${icon(id)} ${t}</a><p class="app-row-desc">${d}</p></div><div class="app-row-meta">${b}</div></li>`).join('')}</ul>
      ${pager(prevModule ? { href: `#/m/${prevModule.id}`, k: 'Previous module', t: prevModule.title } : { href: '#/', k: 'Back to', t: 'Course home' }, nextModule ? { href: `#/m/${nextModule.id}`, k: 'Next module', t: nextModule.title } : null)}`),
  };
}

// ---------------------------------------------------------------- section reader
// Lesson text goes in .markdown-body blocks. Labs and check questions sit between them, outside
// github-markdown-css, so its list, table and heading rules do not reach inside an app component.
function groupProse(prose, kids) {
  let chunk = null;
  for (const k of kids) {
    if (k.nodeType === 1 && k.matches('div.lab, div.check')) { chunk = null; prose.append(k); continue; }
    if (k.nodeType !== 1 && !k.textContent.trim()) continue;
    if (!chunk) { chunk = document.createElement('div'); chunk.className = 'markdown-body app-md'; prose.append(chunk); }
    chunk.append(k);
  }
}
const slug = s => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
export async function section(route, course) {
  const m = course.byId[route.m]; if (!m) return missing('Module', route.m);
  const idx = m.sections.findIndex(s => s.id === route.s); if (idx < 0) return missing('Section', `${route.m}/${route.s}`);
  const sec = m.sections[idx], secs = await loadModule(m), node = secs.get(sec.id)?.cloneNode(true);
  if (!node) return missing('Section', `${route.m}/${route.s}`);
  node.querySelector('h2')?.remove();
  // the section title is the page's h1, so the section's own subheads step up one level
  const toc = [];
  node.querySelectorAll('h3').forEach(h => { const n = document.createElement('h2'); for (const a of h.attributes) n.setAttribute(a.name, a.value); n.append(...h.childNodes); n.id ||= `${sec.id}-${slug(n.textContent)}`; toc.push({ id: n.id, t: n.textContent }); h.replaceWith(n); });
  const { steps } = chain(course, m), prev = steps[idx], next = steps[idx + 2], st = store.mod(m.id), was = st.secs[sec.id] || {};
  const tocHtml = toc.length ? `<nav class="app-toc" aria-labelledby="toc-h"><h2 class="app-toc-h" id="toc-h">On this page</h2><ul>${toc.map(x => `<li><a href="${route.key}" data-h="${x.id}">${esc(x.t)}</a></li>`).join('')}</ul></nav>` : '';
  const markBtn = read => read
    ? `<button class="btn" type="button" id="mark" aria-pressed="true">${octicon('check-circle-fill', '', 'fgColor-success')} Marked as read</button>`
    : `<button class="btn btn-primary" type="button" id="mark" aria-pressed="false">${octicon('check')} Mark as read</button>`;
  return {
    title: `${m.n}.${idx + 1} ${sec.title}`, nav: { m, at: sec.id }, scroll: was.read ? 0 : was.y || 0, toc: tocHtml,
    html: `<div class="app-split">${article(`${crumbs(course, m, [route.key, sec.title])}
      <h1 class="app-title" tabindex="-1">${sec.title}</h1>
      <div class="app-readstate"><span class="f6 color-fg-muted">Section ${idx + 1} of ${m.sections.length} · ${sec.minutes} min read</span><span id="readbar">${moduleProgress(m)}</span></div>
      <div class="app-prose" id="prose"></div>
      <div class="app-markread"><span id="mark-wrap">${markBtn(!!was.read)}</span><p class="f6 color-fg-muted mb-0" id="mark-note" role="status">${was.read ? 'This section counts as read.' : 'Section ' + (idx + 1) + ' of ' + m.sections.length + '. Mark it read when you finish.'}</p></div>
      ${pager({ href: prev.href, k: idx ? 'Previous' : 'Overview', t: idx ? prev.label : m.title }, { href: next.href, k: next.sec ? 'Next' : 'Next: practice', t: next.label, attrs: ' data-next' })}`)}<aside class="app-aside" aria-label="On this page">${tocHtml}</aside></div>`,
    mount(root) {
      const prose = $('#prose', root); groupProse(prose, [...node.childNodes]);
      const undo = hydrate(prose, { course, m, sid: sec.id });
      store.state.last = { m: m.id, s: sec.id }; st.secs[sec.id] ??= {}; store.save(false);
      const setRead = on => {
        if (on) st.secs[sec.id].read = Date.now(); else delete st.secs[sec.id].read;
        store.save();
        $('#mark-wrap', root).innerHTML = markBtn(on); $('#mark', root).focus();
        $('#mark-note', root).textContent = on ? 'Marked as read.' : 'Marked as unread.';
        $('#readbar', root).innerHTML = moduleProgress(m);
        document.dispatchEvent(new CustomEvent('progress', { detail: { m, sid: sec.id } }));
      };
      const onClick = e => {
        if (e.target.closest('#mark')) setRead(!st.secs[sec.id].read);
        // Going on to the next step counts as finishing the section.
        if (e.target.closest('[data-next]') && !st.secs[sec.id].read) { st.secs[sec.id].read = Date.now(); store.save(); }
      };
      root.addEventListener('click', onClick);
      const h = route.q.get('h'); if (h) requestAnimationFrame(() => document.getElementById(h)?.scrollIntoView());
      let tick = 0;
      const onScroll = () => { if (tick) return; tick = setTimeout(() => { tick = 0; if (root.isConnected && $('#prose', root)) { st.secs[sec.id].y = Math.round(scrollY); store.save(false); } }, 250); };
      addEventListener('scroll', onScroll, { passive: true });
      return () => { root.removeEventListener('click', onClick); removeEventListener('scroll', onScroll); clearTimeout(tick); undo(); store.flush(); };
    },
  };
}
