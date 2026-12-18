// Entry point: theme, chrome (dock, sheet, top bar), render loop, focus and scroll, service worker.
import { $, $$, esc, icon, segs, pad2 } from './dom.js';
import { store, secRead } from './store.js';
import { parse, start } from './router.js';
import { loadCourse } from './data.js';
import { home, module, section, missing } from './views.js';
import { quiz, cards, exercise, sheet, msources, review } from './practice.js';
import { search, glossary, sources, notes, colophon, settings } from './pages.js';
import { due } from './review.js';

const VIEWS = { home, module, section, quiz, cards, exercise, sheet, msources, review, search, glossary, sources, notes, colophon, settings, notfound: async r => missing('Page', r.key) };
const main = $('#view'), live = $('#live'), dock = $('#dock'), dialog = $('#sheet');
const scrolls = new Map(); let seq = 0, cleanup = null, curK = null, kSeq = Date.now(), course = null, lastDock = null, first = true;

// ---- theme ----
const PAPER = { light: '#F4F6FA', dark: '#0F2542' };
function applyTheme(t) {
  const root = document.documentElement, metas = $$('meta[name="theme-color"]');
  if (t === 'light' || t === 'dark') { root.dataset.theme = t; metas.forEach(m => { m.content = PAPER[t]; }); }
  else { delete root.dataset.theme; metas.forEach(m => { m.content = PAPER[m.media.includes('dark') ? 'dark' : 'light']; }); }
}
function setTheme(t) { store.state.theme = t; store.save(); applyTheme(t); }
document.addEventListener('theme', e => setTheme(e.detail));
$('#theme').addEventListener('click', () => {
  const now = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  setTheme(now === 'dark' ? 'light' : 'dark');
  const r = $('input[name="theme"][value="' + store.state.theme + '"]'); if (r) r.checked = true;
});
applyTheme(store.state.theme);

// ---- dock and sheet ----
const MORE = `<div class="sheet-head"><h2>More</h2><button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button></div><ul class="sheet-list">${[['sources', 'Sources'], ['notes', 'Notes'], ['colophon', 'How this course was built', 'built'], ['settings', 'Settings']].map(([id, t, ic]) => `<li><a href="#/${id}"><span class="n">${icon(ic || id, 'icon--s')}</span><span>${t}</span></a></li>`).join('')}</ul>`;
function drawDock(d = { kind: 'main' }) {
  lastDock = d;
  if (d.kind === 'lesson') {
    const m = d.m;
    dock.className = 'dock dock--lesson'; dock.setAttribute('aria-label', 'Module');
    dock.innerHTML = `<div class="dock-row"><a class="dock-item" href="#/">${icon('map')}Map</a>
      <button class="dock-contents" type="button" data-sheet aria-haspopup="dialog" aria-expanded="false"><span><span class="vh">Contents. Now reading: </span><span class="dock-sec">${d.title}</span>${segs(m.sections.length, i => secRead(m, m.sections[i].id), d.secIdx)}</span><span class="dock-count" aria-hidden="true">${d.count}</span></button>
      <a class="dock-item" href="${d.next.href}" aria-label="Next: ${esc(d.next.label)}">${icon('next')}Next</a></div>`;
  } else {
    const n = course ? due(course).length : 0;
    dock.className = 'dock'; dock.setAttribute('aria-label', 'Course');
    dock.innerHTML = `<div class="dock-row">${[['', 'map', 'Map'], ['review', 'review', 'Review'], ['search', 'search', 'Search'], ['glossary', 'glossary', 'Glossary']].map(([id, ic, t]) => `<a class="dock-item" href="#/${id}" ${d.current === ic ? 'aria-current="page"' : ''}>${icon(ic)}${t}${ic === 'review' && n ? `<span class="dock-badge">${n}<span class="vh"> due</span></span>` : ''}</a>`).join('')}<button class="dock-item" type="button" data-sheet aria-haspopup="dialog" aria-expanded="false">${icon('more')}More</button></div>`;
  }
}
dock.addEventListener('click', e => { if (e.target.closest('[data-sheet]') && dialog.showModal) { dialog.showModal(); $('[data-sheet]', dock).setAttribute('aria-expanded', 'true'); } });
dialog.addEventListener('close', () => $('[data-sheet]', dock)?.setAttribute('aria-expanded', 'false'));
dialog.addEventListener('click', e => { if (e.target === dialog || e.target.closest('a, [data-close]')) dialog.close(); });
document.addEventListener('progress', () => drawDock(lastDock));
document.addEventListener('rerender', () => render());

// ---- render loop ----
const failed = () => ({ title: 'Could not load', dock: { kind: 'main' }, html: `<div class="page"><h1 class="page-title" tabindex="-1">The course did not load</h1><p class="lead">The course data could not be fetched. If you are offline and have not opened the course on this device before, connect once and it will be kept for next time.</p><p class="page-tools"><button class="btn btn--primary" type="button" id="retry">Try again</button></p></div>`, mount: r => $('#retry', r).addEventListener('click', render) });
async function render() {
  if (curK !== null) scrolls.set(curK, scrollY);
  const me = ++seq, route = parse();
  let view;
  try { course = await loadCourse(); view = await VIEWS[route.name](route, course); }
  catch (e) { console.warn('render failed', e); view = failed(); }
  if (me !== seq) return;
  try { cleanup?.(); } catch (e) { console.warn(e); }
  cleanup = null; if (dialog.open) dialog.close();
  main.innerHTML = view.html; main.dataset.route = route.name;
  dialog.innerHTML = view.sheet || MORE; dialog.setAttribute('aria-label', view.sheet ? 'Contents' : 'More');
  drawDock(view.dock);
  try { cleanup = view.mount?.(main) || null; } catch (e) { console.warn('mount failed', e); }
  document.title = route.name === 'home' ? 'The Agent Stack' : `${view.title} · The Agent Stack`;
  $$('#topnav a').forEach(a => a.toggleAttribute('aria-current', a.getAttribute('href') === (route.name === 'home' ? '#/' : route.key)));
  const known = history.state?.k != null && scrolls.has(history.state.k), y = known ? scrolls.get(history.state.k) : view.scroll || 0;
  if (history.state?.k == null) history.replaceState({ k: ++kSeq }, '');
  curK = history.state.k;
  if (!first) { $('h1', main)?.focus({ preventScroll: true }); live.textContent = ''; setTimeout(() => { live.textContent = view.title; }, 50); }
  first = false;
  scrollTo(0, y); if (y) requestAnimationFrame(() => scrollTo(0, y));
}

addEventListener('keydown', e => {
  if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input, textarea, select, [contenteditable]')) return;
  e.preventDefault(); if (parse().name === 'search') $('#q')?.focus(); else location.hash = '#/search';
});

// ---- connection and service worker ----
const net = $('#net'), setNet = () => { net.hidden = navigator.onLine; };
addEventListener('online', setNet); addEventListener('offline', setNet); setNet();
function notice(text, action, fn) {
  $('.notice')?.remove();
  const n = Object.assign(document.createElement('div'), { className: 'notice', innerHTML: `<span>${text}</span><button class="btn btn--primary" type="button">${action}</button>` });
  n.setAttribute('role', 'status'); $('button', n).addEventListener('click', fn); document.body.append(n);
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const had = !!navigator.serviceWorker.controller;
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(e => console.warn('service worker not registered', e)));
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) notice('Update available.', 'Reload', () => location.reload()); });
}

start(render);
