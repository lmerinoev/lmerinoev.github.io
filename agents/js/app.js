// Entry point: colour mode, chrome (header, side nav, drawer, banners), render loop, focus and scroll, service worker.
import { $, $$, octicon, flash } from './dom.js';
import { store } from './store.js';
import { parse, start } from './router.js';
import { loadCourse } from './data.js';
import { home, module, section, missing, sideNav, article } from './views.js';
import { quiz, cards, exercise, sheet, msources, review } from './practice.js';
import { search, glossary, sources, notes, colophon, settings } from './pages.js';

const VIEWS = { home, module, section, quiz, cards, exercise, sheet, msources, review, search, glossary, sources, notes, colophon, settings, notfound: async r => missing('Page', r.key) };
const main = $('#view'), live = $('#live'), side = $('#sidebar'), drawer = $('#drawer'), drawerBody = $('#drawer-body'), menu = $('#menu'), banners = $('#banners');
const scrolls = new Map(); let seq = 0, cleanup = null, curK = null, kSeq = Date.now(), course = null, lastNav = {}, first = true;

// ---- colour mode: GitHub's data-color-mode on <html>. "system" is Primer's "auto". ----
const dark = matchMedia('(prefers-color-scheme: dark)');
const effective = () => { const t = store.state.theme; return t === 'light' || t === 'dark' ? t : dark.matches ? 'dark' : 'light'; };
function applyTheme(t) {
  document.documentElement.setAttribute('data-color-mode', t === 'light' || t === 'dark' ? t : 'auto');
  const now = effective(), btn = $('#theme');
  btn.innerHTML = octicon(now === 'dark' ? 'sun' : 'moon');
  btn.setAttribute('aria-label', `Switch to ${now === 'dark' ? 'light' : 'dark'} theme`);
  $$('[data-seg="theme"] button').forEach(b => { const on = b.dataset.value === t; b.setAttribute('aria-current', String(on)); b.parentElement.classList.toggle('SegmentedControl-item--selected', on); });
}
function setTheme(t) { store.state.theme = t; store.save(); applyTheme(t); }
document.addEventListener('theme', e => setTheme(e.detail));
$('#theme').addEventListener('click', () => setTheme(effective() === 'dark' ? 'light' : 'dark'));
dark.addEventListener('change', () => applyTheme(store.state.theme));
applyTheme(store.state.theme);

// ---- header search ----
$('#topsearch').addEventListener('submit', e => { e.preventDefault(); const q = $('#topq').value.trim(); $('#topq').value = ''; location.hash = '#/search' + (q ? '?q=' + encodeURIComponent(q) : ''); });

// ---- side navigation and the phone drawer (native <dialog>; Escape closes it) ----
function drawNav(nav = lastNav) {
  lastNav = nav; if (!course) return;
  const html = sideNav(course, nav);
  side.innerHTML = html; drawerBody.innerHTML = html;
  // keep the current module in view in the desktop sidebar
  const cur = $('[aria-current="page"]', side) || $('[data-open]', side);
  if (cur && side.scrollHeight > side.clientHeight) { const r = cur.getBoundingClientRect(), s = side.getBoundingClientRect(); if (r.top < s.top || r.bottom > s.bottom) side.scrollTop += r.top - s.top - s.height / 3; }
}
menu.addEventListener('click', () => { drawer.showModal(); menu.setAttribute('aria-expanded', 'true'); ($('[aria-current="page"]', drawerBody) || $('a', drawerBody))?.focus(); });
drawer.addEventListener('close', () => { menu.setAttribute('aria-expanded', 'false'); });
drawer.addEventListener('click', e => { if (e.target === drawer || e.target.closest('a, [data-close]')) drawer.close(); });
menu.setAttribute('aria-expanded', 'false');
document.addEventListener('progress', () => drawNav());
document.addEventListener('rerender', () => render());

// ---- render loop ----
const failed = () => ({ title: 'Could not load', html: article(`<h1 class="app-title" tabindex="-1">The course did not load</h1>${flash('error', 'The course data could not be fetched. If you are offline and have not opened the course on this device before, connect once and it will be kept for next time.', 'role="alert"')}<p class="mt-3"><button class="btn btn-primary" type="button" id="retry">${octicon('sync')} Try again</button></p>`), mount: r => $('#retry', r).addEventListener('click', render) });
async function render() {
  if (curK !== null) scrolls.set(curK, scrollY);
  const me = ++seq, route = parse();
  let view;
  if (!course) main.setAttribute('aria-busy', 'true');
  try { course = await loadCourse(); view = await VIEWS[route.name](route, course); }
  catch (e) { console.warn('render failed', e); view = failed(); }
  if (me !== seq) return;
  try { cleanup?.(); } catch (e) { console.warn(e); }
  cleanup = null; if (drawer.open) drawer.close();
  main.removeAttribute('aria-busy');
  main.innerHTML = view.html; main.dataset.route = route.name;
  drawNav(view.nav || {});
  try { cleanup = view.mount?.(main) || null; } catch (e) { console.warn('mount failed', e); }
  document.title = route.name === 'home' ? 'The Agent Stack' : `${view.title} · The Agent Stack`;
  const known = history.state?.k != null && scrolls.has(history.state.k), y = known ? scrolls.get(history.state.k) : view.scroll || 0;
  if (history.state?.k == null) history.replaceState({ k: ++kSeq }, '');
  curK = history.state.k;
  if (!first) { $('h1', main)?.focus({ preventScroll: true }); live.textContent = ''; setTimeout(() => { live.textContent = view.title; }, 50); }
  first = false;
  scrollTo(0, y); if (y) requestAnimationFrame(() => scrollTo(0, y));
}

// "On this page" links scroll inside the current route.
main.addEventListener('click', e => {
  const a = e.target.closest('a[data-h]'); if (!a) return;
  const t = document.getElementById(a.dataset.h); if (!t) return;
  e.preventDefault(); t.setAttribute('tabindex', '-1'); t.scrollIntoView(); t.focus({ preventScroll: true });
});
addEventListener('keydown', e => {
  if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input, textarea, select, [contenteditable]')) return;
  e.preventDefault(); const q = parse().name === 'search' ? $('#q') : $('#topq'); if (q && q.offsetParent) q.focus(); else location.hash = '#/search';
});

// ---- banners: offline (Flash) and update available (Flash with a reload button) ----
function banner(id, kind, html) {
  let b = $('#' + id);
  if (!html) { b?.remove(); return; }
  if (!b) { b = document.createElement('div'); b.id = id; banners.append(b); }
  b.innerHTML = flash(kind, html, 'role="status"').replace('class="flash', 'class="flash flash-full');
  return b;
}
const setNet = () => banner('offline', 'warn', navigator.onLine ? '' : '<strong>You are offline.</strong> Pages you have opened before still work, and progress is saved on this device.');
addEventListener('online', setNet); addEventListener('offline', setNet); setNet();
function updateReady() {
  const b = banner('update', '', '<strong>A new version of the course is available.</strong> <button class="btn btn-sm btn-primary flash-action" type="button">Reload</button>');
  $('button', b).addEventListener('click', () => location.reload());
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const had = !!navigator.serviceWorker.controller;
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(e => console.warn('service worker not registered', e)));
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) updateReady(); });
}

start(render);
