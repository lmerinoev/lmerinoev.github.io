// Reference views: search, glossary, all sources, notes, colophon, settings.
import { $, $$, esc, icon, pad2, plain, debounce } from './dom.js';
import { store } from './store.js';
import { loadText, loadJSON } from './data.js';
import { search as runSearch } from './search.js';
import { sourceList } from './practice.js';
import { KIND } from './hydrate.js';

const page = (title, lead, body, wide) => `<div class="page ${wide ? 'page--wide' : ''}"><h1 class="page-title" tabindex="-1">${title}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}${body}</div>`;
const filterBox = (id, label, value = '') => `<div class="searchbox page-tools"><label class="vh" for="${id}">${label}</label>${icon('search')}<input class="input" id="${id}" type="search" placeholder="${label}" value="${esc(value)}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></div>`;

export async function search(route, course) {
  const q0 = route.q.get('q') || '';
  return { title: 'Search', dock: { kind: 'main', current: 'search' },
    html: page('Search', '', `${filterBox('q', 'Search every section', q0)}<p class="meta" id="count" role="status" aria-live="polite"></p><ol class="results" id="results"></ol>`),
    mount(root) {
      const input = $('#q', root), list = $('#results', root), count = $('#count', root); let seq = 0;
      const run = async () => {
        const q = input.value.trim(), me = ++seq;
        history.replaceState(history.state, '', q ? `#/search?q=${encodeURIComponent(q)}` : '#/search');
        if (q.length < 2) { list.innerHTML = ''; count.textContent = 'Type two letters or more. Search works offline.'; return; }
        let res; try { res = await runSearch(q, course); } catch { count.textContent = 'The search index could not be loaded. Check the connection and try again.'; return; }
        if (me !== seq) return;
        count.textContent = res.length ? `${res.length} section${res.length > 1 ? 's' : ''}` : `No section mentions “${q}”. Try one word, or look in the glossary.`;
        list.innerHTML = res.map(r => { const m = course.byId[r.m], i = m ? m.sections.findIndex(s => s.id === r.s) : -1; return `<li><a href="#/m/${r.m}/${r.s}"><span class="res-m">${m ? `${pad2(m.n)} ${plain(m.title)}, section ${m.n}.${i + 1}` : r.m}</span><span class="res-t">${esc(r.title).replace(/\u0001/g, '<mark>').replace(/\u0002/g, '</mark>')}</span><span class="res-x">${r.snippet}</span></a></li>`; }).join('');
      };
      input.addEventListener('input', debounce(run, 140)); run();
      if (!q0 && matchMedia('(hover: hover)').matches) input.focus({ preventScroll: true });
    } };
}

export async function glossary(route, course) {
  const target = (route.q.get('term') || '').toLowerCase();
  return { title: 'Glossary', dock: { kind: 'main', current: 'glossary' },
    html: page('Glossary', `${course.glossary.length} terms, each defined once, in the module that introduces it.`, `${filterBox('gq', 'Filter terms')}<p class="meta" id="gcount" role="status" aria-live="polite"></p>
      <dl class="terms">${course.glossary.map(g => { const m = course.byId[g.m]; return `<div class="term ${g.term.toLowerCase() === target ? 'is-target' : ''}" data-t="${esc((g.term + ' ' + plain(g.def)).toLowerCase())}"><dt>${g.term}</dt><dd>${g.def}</dd><a class="term-m" href="#/m/${g.m}">${m ? `Module ${pad2(m.n)}` : g.m}</a></div>`; }).join('')}</dl>`),
    mount(root) {
      const rows = $$('.term', root), count = $('#gcount', root);
      $('#gq', root).addEventListener('input', e => { const q = e.target.value.trim().toLowerCase(); let n = 0; rows.forEach(r => { r.hidden = !r.dataset.t.includes(q); n += !r.hidden; }); count.textContent = q ? (n ? `${n} of ${rows.length} terms` : 'No term matches. Try the search.') : ''; });
      $('.is-target', root)?.scrollIntoView({ block: 'center' });
    } };
}

export async function sources(route, course) {
  const total = course.modules.reduce((a, m) => a + m.sources.length, 0), kinds = ['all', ...Object.keys(KIND)];
  return { title: 'Sources', dock: { kind: 'main' },
    html: page('Sources', `${total} sources across ${course.modules.length} modules. The mark says what kind of evidence each one is.`, `
      <div class="page-tools ui"><span class="lk-label" id="kind-l">Show</span><div class="lk-seg" role="radiogroup" aria-labelledby="kind-l">${kinds.map((k, i) => `<label><input type="radio" name="kind" value="${k}" ${i ? '' : 'checked'}><span>${k === 'all' ? 'All' : k[0].toUpperCase() + k.slice(1)}</span></label>`).join('')}</div></div>
      <p class="meta" id="scount" role="status" aria-live="polite"></p>
      ${course.modules.map(m => `<section class="sources" data-m><h2 class="h2"><small>Module ${pad2(m.n)}</small><a href="#/m/${m.id}">${m.title}</a></h2>${sourceList(m)}</section>`).join('')}`),
    mount(root) {
      root.addEventListener('change', e => {
        if (e.target.name !== 'kind') return; const k = e.target.value; let n = 0;
        $$('.sources li', root).forEach(li => { li.hidden = k !== 'all' && li.dataset.kind !== k; n += !li.hidden; });
        $$('[data-m]', root).forEach(s => { s.hidden = !$$('li', s).some(li => !li.hidden); });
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
  return { title: 'Notes', dock: { kind: 'main' },
    html: page('Audit of my system', 'Every answer you saved in an exercise, in course order. Together they describe your own system, layer by layer.', all.length ? `
      <p class="btns page-tools no-print"><button class="btn btn--primary" type="button" data-copy>Copy as Markdown</button><button class="btn" type="button" data-dl>Download .md</button><span class="saved" id="nstatus" role="status" aria-live="polite"></span></p>
      ${all.map(({ m, parts }) => `<h2 class="h2"><small>Module ${pad2(m.n)}</small><a href="#/m/${m.id}/exercise">${m.title}</a></h2>${parts.map(p => `<div class="note"><p class="note-q">${esc(p.q)}</p><p class="note-a">${esc(p.a)}</p></div>`).join('')}`).join('')}`
      : `<p class="empty page-tools"><b>No notes yet.</b>Each module ends with an exercise. What you write there is collected here.<br><a class="btn" href="#/">Open the map</a></p>`),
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
  let html; try { html = await loadText('content/colophon.html'); } catch { html = '<p class="empty"><b>This page could not be loaded.</b>Check the connection and open it again.</p>'; }
  return { title: 'How this course was built', dock: { kind: 'main' }, html: page('How this course was built', '', `<div class="prose page-tools">${html}</div>`) };
}

export async function settings(route, course) {
  const t = store.state.theme;
  return { title: 'Settings', dock: { kind: 'main' },
    html: page('Settings', '', `<div class="page-tools">
      <section class="set"><h2 id="th-l">Theme</h2><div class="lk-seg" role="radiogroup" aria-labelledby="th-l">${[['system', 'System'], ['light', 'Blueline'], ['dark', 'Blueprint']].map(([v, l]) => `<label><input type="radio" name="theme" value="${v}" ${t === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div><p>Blueline is the light print. Blueprint is its negative.</p></section>
      <section class="set"><h2>Progress file</h2><p>Progress lives only in this browser. Export it to move to another device or to keep a copy.</p><p class="btns"><button class="btn" type="button" data-export>Export progress</button><label class="btn" tabindex="0" role="button">Import progress<input type="file" accept="application/json,.json" data-import hidden></label></p><p class="saved" id="io" role="status" aria-live="polite"></p></section>
      <section class="set"><h2>Reset</h2><p>Clears what you have read, quiz scores, review schedule and notes.</p><div id="reset"><button class="btn btn--danger" type="button" data-reset>Reset progress</button></div></section>
      <section class="set"><h2>This copy</h2><p id="ver">Version: checking.</p><p id="net">${navigator.onLine ? 'Online.' : 'Offline.'} <span id="swst"></span></p><p>${store.persisted ? 'Progress is saved on this device.' : 'This browser is blocking storage. Progress will not survive closing the tab.'}</p></section></div>`),
    mount(root) {
      const io = $('#io', root), reset = $('#reset', root);
      loadJSON('content/version.json').then(v => { $('#ver', root).textContent = `Version ${v.version}.`; }).catch(() => { $('#ver', root).textContent = 'Version unknown (offline and not cached).'; });
      const sw = navigator.serviceWorker;
      $('#swst', root).textContent = !sw ? 'This browser cannot keep the course for offline use.' : sw.controller ? 'The course is stored for offline use.' : 'Offline copy is being prepared.';
      root.addEventListener('change', async e => {
        if (e.target.name === 'theme') document.dispatchEvent(new CustomEvent('theme', { detail: e.target.value }));
        if ('import' in e.target.dataset && e.target.files[0]) { try { store.import(await e.target.files[0].text()); document.dispatchEvent(new CustomEvent('theme', { detail: store.state.theme })); io.textContent = 'Imported. Your progress now matches the file.'; } catch { io.textContent = 'That file is not a progress export from this course.'; } e.target.value = ''; }
      });
      root.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('label.btn')) { e.preventDefault(); $('input', e.target).click(); } });
      root.addEventListener('click', e => {
        if (e.target.closest('[data-export]')) { download('agent-stack-progress.json', store.export(), 'application/json'); io.textContent = 'Exported agent-stack-progress.json'; }
        if (e.target.closest('[data-reset]')) { reset.innerHTML = '<div class="confirm" role="alertdialog" aria-label="Confirm reset"><p>This cannot be undone. Export first if you want a copy.</p><p class="btns"><button class="btn btn--danger" type="button" data-reset-yes>Yes, clear everything</button><button class="btn" type="button" data-reset-no>Keep my progress</button></p></div>'; $('[data-reset-no]', reset).focus(); }
        if (e.target.closest('[data-reset-no]')) { reset.innerHTML = '<button class="btn btn--danger" type="button" data-reset>Reset progress</button>'; $('button', reset).focus(); }
        if (e.target.closest('[data-reset-yes]')) { store.reset(); reset.innerHTML = '<p role="status">Progress cleared.</p>'; document.dispatchEvent(new CustomEvent('progress', { detail: {} })); }
      });
    } };
}
