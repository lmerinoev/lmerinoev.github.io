// Reference views: search, glossary, all sources, notes, colophon, settings.
import { $, $$, esc, icon, octicon, pad2, plain, debounce, flash, blankslate } from './dom.js';
import { store } from './store.js';
import { loadText, loadJSON } from './data.js';
import { search as runSearch } from './search.js';
import { sourceList } from './practice.js';
import { KIND } from './hydrate.js';
import { article } from './views.js';

const page = (title, lead, body) => article(`<h1 class="app-title" tabindex="-1">${title}</h1>${lead ? `<p class="app-lead">${lead}</p>` : ''}${body}`);
const filterBox = (id, label, value = '') => `<div class="form-group app-filter"><div class="form-group-header"><label for="${id}">${label}</label></div><div class="form-group-body"><input class="form-control input-block input-lg" id="${id}" type="search" value="${esc(value)}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></div></div>`;

export async function search(route, course) {
  const q0 = route.q.get('q') || '';
  return { title: 'Search', nav: { page: 'search' },
    html: page('Search', '', `${filterBox('q', 'Search every section', q0)}<p class="f6 color-fg-muted" id="count" role="status" aria-live="polite"></p><div id="results"></div>`),
    mount(root) {
      const input = $('#q', root), list = $('#results', root), count = $('#count', root); let seq = 0;
      const run = async () => {
        const q = input.value.trim(), me = ++seq;
        history.replaceState(history.state, '', q ? `#/search?q=${encodeURIComponent(q)}` : '#/search');
        if (q.length < 2) { list.innerHTML = ''; count.textContent = 'Type two letters or more. Search works offline.'; return; }
        list.innerHTML = '<p class="color-fg-muted"><span class="AnimatedEllipsis"></span>Searching</p>';
        let res; try { res = await runSearch(q, course); } catch { count.textContent = ''; list.innerHTML = flash('error', 'The search index could not be loaded. Check the connection and try again. <button class="btn btn-sm ml-2" type="button" data-retry>Retry</button>', 'role="alert"'); return; }
        if (me !== seq) return;
        count.textContent = res.length ? `${res.length} section${res.length > 1 ? 's' : ''} found` : 'No results';
        list.innerHTML = res.length ? `<ol class="Box">${res.map(r => { const m = course.byId[r.m], i = m ? m.sections.findIndex(s => s.id === r.s) : -1; return `<li class="Box-row"><p class="f6 color-fg-muted mb-1">${m ? `${m.n}. ${plain(m.title)}, section ${i + 1}` : r.m}</p><a class="app-row-title" href="#/m/${r.m}/${r.s}">${esc(r.title).replace(/\u0001/g, '<mark>').replace(/\u0002/g, '</mark>')}</a><p class="app-row-desc mt-1">${r.snippet}</p></li>`; }).join('')}</ol>`
          : `<div class="Box">${blankslate('search', 'No results', `No section mentions “${esc(q)}”. Try one word, or look in the <a href="#/glossary">glossary</a>.`)}</div>`;
      };
      input.addEventListener('input', debounce(run, 140)); run();
      list.addEventListener('click', e => { if (e.target.closest('[data-retry]')) run(); });
      if (!q0 && matchMedia('(hover: hover)').matches) input.focus({ preventScroll: true });
    } };
}

export async function glossary(route, course) {
  const target = (route.q.get('term') || '').toLowerCase();
  return { title: 'Glossary', nav: { page: 'glossary' },
    html: page('Glossary', `${course.glossary.length} terms, each defined once, in the module that introduces it.`, `${filterBox('gq', 'Filter terms')}<p class="f6 color-fg-muted" id="gcount" role="status" aria-live="polite"></p>
      <dl class="Box app-terms">${course.glossary.map(g => { const m = course.byId[g.m]; return `<div class="Box-row app-term${g.term.toLowerCase() === target ? ' Box-row--yellow is-target' : ''}" data-t="${esc((g.term + ' ' + plain(g.def)).toLowerCase())}"><dt>${g.term}</dt><dd>${g.def} <a href="#/m/${g.m}">${m ? `Module ${m.n}` : g.m}</a></dd></div>`; }).join('')}</dl>
      <div id="gempty" hidden><div class="Box">${blankslate('book', 'No term matches', 'Try a shorter word, or <a href="#/search">search the course</a>.')}</div></div>`),
    mount(root) {
      const rows = $$('.app-term', root), count = $('#gcount', root);
      $('#gq', root).addEventListener('input', e => { const q = e.target.value.trim().toLowerCase(); let n = 0; rows.forEach(r => { r.hidden = !r.dataset.t.includes(q); n += !r.hidden; }); count.textContent = q ? `${n} of ${rows.length} terms` : ''; $('.app-terms', root).hidden = !n; $('#gempty', root).hidden = !!n; });
      $('.is-target', root)?.scrollIntoView({ block: 'center' });
    } };
}

export async function sources(route, course) {
  const total = course.modules.reduce((a, m) => a + m.sources.length, 0), kinds = ['all', ...Object.keys(KIND)];
  return { title: 'Sources', nav: { page: 'sources' },
    html: page('Sources', `${total} sources across ${course.modules.length} modules. The label says what kind of evidence each one is.`, `
      <p class="text-bold mb-2" id="kind-l">Show</p>${segmented('kind', 'kind-l', kinds.map(k => [k, k === 'all' ? 'All' : k[0].toUpperCase() + k.slice(1)]), 'all')}
      <p class="f6 color-fg-muted mt-2" id="scount" role="status" aria-live="polite"></p>
      ${course.modules.map(m => `<section data-m><h2 class="app-h2"><a href="#/m/${m.id}">${m.n}. ${m.title}</a></h2>${sourceList(m)}</section>`).join('')}`),
    mount(root) {
      onSegmented(root, 'kind', k => {
        let n = 0;
        $$('.app-src', root).forEach(li => { li.hidden = k !== 'all' && li.dataset.kind !== k; n += !li.hidden; });
        $$('[data-m]', root).forEach(s => { s.hidden = !$$('.app-src', s).some(li => !li.hidden); });
        $('#scount', root).textContent = k === 'all' ? '' : `${n} ${k} source${n === 1 ? '' : 's'}`;
      });
    } };
}

function notesOf(course) {
  return course.modules.map(m => ({ m, parts: [['phone', m.exercise?.phone], ['transfer', m.exercise?.transfer]].map(([k, q]) => ({ k, q: plain(q || ''), a: (store.state.modules[m.id]?.ex?.[k] || '').trim() })).filter(p => p.a) })).filter(x => x.parts.length);
}
export const notesMarkdown = course => `# Audit of my system\n\nNotes from The Agent Stack. Exported ${new Date().toISOString().slice(0, 10)}.\n\n` + notesOf(course).map(({ m, parts }) => `## ${pad2(m.n)} ${plain(m.title)}\n\n` + parts.map(p => `**${p.k === 'phone' ? 'Think it through' : 'Transfer'}.** ${p.q}\n\n${p.a}\n`).join('\n')).join('\n');
export async function notes(route, course) {
  const all = notesOf(course);
  return { title: 'Notes', nav: { page: 'notes' },
    html: page('Audit of my system', 'Every answer you saved in an exercise, in course order. Together they describe your own system, layer by layer.', all.length ? `
      <p class="no-print app-btns"><button class="btn btn-primary" type="button" data-copy>${octicon('copy')} Copy as Markdown</button><button class="btn" type="button" data-dl>${octicon('download')} Download .md</button><span class="f6 color-fg-muted" id="nstatus" role="status" aria-live="polite"></span></p>
      ${all.map(({ m, parts }) => `<h2 class="app-h2"><a href="#/m/${m.id}/exercise">${m.n}. ${m.title}</a></h2>${parts.map(p => `<div class="Box mb-3"><div class="Box-header f6 color-fg-muted">${esc(p.q)}</div><div class="Box-body app-pre">${esc(p.a)}</div></div>`).join('')}`).join('')}`
      : `<div class="Box">${blankslate('note', 'No notes yet', 'Each module ends with an exercise. What you write there is collected here.', '<a class="btn btn-primary" href="#/">Go to the modules</a>')}</div>`),
    mount(root) {
      root.addEventListener('click', async e => {
        const md = notesMarkdown(course), status = $('#nstatus', root);
        if (e.target.closest('[data-copy]')) { try { await navigator.clipboard.writeText(md); status.textContent = 'Copied'; } catch { status.textContent = 'Copy is blocked here. Use the download.'; } }
        if (e.target.closest('[data-dl]')) download('agent-stack-notes.md', md, 'text/markdown');
      });
    } };
}
function download(name, text, type) { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type })), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }

export async function colophon() {
  let html, ok = true; try { html = await loadText('content/colophon.html'); } catch { ok = false; html = flash('error', 'This page could not be loaded. Check the connection and try again. <button class="btn btn-sm ml-2" type="button" data-retry>Retry</button>', 'role="alert"'); }
  return { title: 'How this course was built', nav: { page: 'colophon' }, html: page('How this course was built', '', ok ? `<div class="markdown-body app-md">${html}</div>` : html),
    mount(root) { root.addEventListener('click', e => { if (e.target.closest('[data-retry]')) document.dispatchEvent(new Event('rerender')); }); } };
}

// Primer SegmentedControl. items: [[value, label]]. The selected button carries aria-current="true".
export const segmented = (name, labelledby, items, value) => `<ul class="SegmentedControl" role="list" aria-labelledby="${labelledby}" data-seg="${name}">${items.map(([v, l]) => `<li class="SegmentedControl-item${v === value ? ' SegmentedControl-item--selected' : ''}" role="listitem"><button class="Button Button--invisible Button--medium" type="button" data-value="${v}" aria-current="${v === value}"><span class="Button-content"><span class="Button-label">${l}</span></span></button></li>`).join('')}</ul>`;
export function onSegmented(root, name, fn) {
  root.addEventListener('click', e => {
    const b = e.target.closest(`[data-seg="${name}"] button`); if (!b) return;
    const ul = b.closest('ul');
    $$('.SegmentedControl-item', ul).forEach(li => { const on = li.contains(b); li.classList.toggle('SegmentedControl-item--selected', on); $('button', li).setAttribute('aria-current', String(on)); });
    fn(b.dataset.value);
  });
}

export async function settings(route, course) {
  const t = store.state.theme;
  const resetBtn = `<button class="btn btn-danger" type="button" data-reset>${octicon('trash')} Reset progress</button>`;
  return { title: 'Settings', nav: { page: 'settings' },
    html: page('Settings', '', `
      <section class="app-sec" aria-labelledby="th-l"><div class="Subhead"><h2 class="Subhead-heading" id="th-l">Theme</h2></div>
        ${segmented('theme', 'th-l', [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']], t)}<p class="note mt-2 color-fg-muted">System follows the setting on this device.</p></section>
      <section class="app-sec" aria-labelledby="pf-l"><div class="Subhead"><h2 class="Subhead-heading" id="pf-l">Progress file</h2></div>
        <p>Progress lives only in this browser. Export it to move to another device or to keep a copy.</p>
        <p class="app-btns"><button class="btn" type="button" data-export>${octicon('download')} Export progress</button><button class="btn" type="button" data-pick>${octicon('upload')} Import progress</button><input type="file" accept="application/json,.json" data-import hidden aria-label="Progress file"></p><div id="io" role="status" aria-live="polite"></div></section>
      <section class="app-sec" aria-labelledby="rs-l"><div class="Subhead"><h2 class="Subhead-heading Subhead-heading--danger" id="rs-l">Reset</h2></div>
        <p>Clears what you have read, quiz scores, review schedule and notes.</p><div id="reset">${resetBtn}</div></section>
      <section class="app-sec" aria-labelledby="tc-l"><div class="Subhead"><h2 class="Subhead-heading" id="tc-l">This copy</h2></div>
        <ul class="Box"><li class="Box-row" id="ver">Version: checking</li><li class="Box-row"><span id="netst">${navigator.onLine ? 'Online.' : 'Offline.'}</span> <span id="swst"></span></li><li class="Box-row">${store.persisted ? 'Progress is saved on this device.' : 'This browser is blocking storage. Progress will not survive closing the tab.'}</li></ul></section>`),
    mount(root) {
      const io = $('#io', root), reset = $('#reset', root), say = (kind, text) => { io.innerHTML = flash(kind, text); };
      loadJSON('content/version.json').then(v => { $('#ver', root).textContent = `Version ${v.version}`; }).catch(() => { $('#ver', root).textContent = 'Version unknown (offline and not cached)'; });
      const sw = navigator.serviceWorker;
      $('#swst', root).textContent = !sw ? 'This browser cannot keep the course for offline use.' : sw.controller ? 'The course is stored for offline use.' : 'The offline copy is being prepared.';
      onSegmented(root, 'theme', v => document.dispatchEvent(new CustomEvent('theme', { detail: v })));
      root.addEventListener('change', async e => {
        if ('import' in e.target.dataset && e.target.files[0]) { try { store.import(await e.target.files[0].text()); document.dispatchEvent(new CustomEvent('theme', { detail: store.state.theme })); say('success', 'Imported. Your progress now matches the file.'); document.dispatchEvent(new CustomEvent('progress', { detail: {} })); } catch { say('error', 'That file is not a progress export from this course.'); } e.target.value = ''; }
      });
      root.addEventListener('click', e => {
        if (e.target.closest('[data-pick]')) $('[data-import]', root).click();
        if (e.target.closest('[data-export]')) { download('agent-stack-progress.json', store.export(), 'application/json'); say('success', 'Exported agent-stack-progress.json.'); }
        if (e.target.closest('[data-reset]')) { reset.innerHTML = `<div class="Box Box--danger" role="alertdialog" aria-labelledby="rs-q" aria-describedby="rs-d"><div class="Box-body"><p class="text-bold mb-1" id="rs-q">Clear all progress?</p><p class="mb-3" id="rs-d">This cannot be undone. Export first if you want a copy.</p><p class="app-btns mb-0"><button class="btn btn-danger" type="button" data-reset-yes>Yes, clear everything</button><button class="btn" type="button" data-reset-no>Keep my progress</button></p></div></div>`; $('[data-reset-no]', reset).focus(); }
        if (e.target.closest('[data-reset-no]')) { reset.innerHTML = resetBtn; $('button', reset).focus(); }
        if (e.target.closest('[data-reset-yes]')) { store.reset(); reset.innerHTML = flash('success', 'Progress cleared.', 'role="status" tabindex="-1"'); $('.flash', reset).focus(); document.dispatchEvent(new CustomEvent('progress', { detail: {} })); }
      });
      root.addEventListener('keydown', e => { if (e.key === 'Escape' && $('[data-reset-no]', reset)) $('[data-reset-no]', reset).click(); });
    } };
}
