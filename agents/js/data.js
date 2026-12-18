// Course data: same-origin fetches, cached in memory. The service worker makes them work offline.
const url = p => new URL(p, document.baseURI).href;
async function get(path, type) {
  const r = await fetch(url(path));
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return type === 'json' ? r.json() : r.text();
}
let course = null; const mods = new Map(); let searchIdx = null;
export function loadCourse() {
  return (course ??= get('content/course.json', 'json').then(c => {
    c.byId = Object.fromEntries(c.modules.map(m => [m.id, m]));
    c.terms = Object.fromEntries((c.glossary || []).map(g => [g.term.toLowerCase(), g]));
    return c;
  }).catch(e => { course = null; throw e; }));
}
// Returns Map(sectionId -> <section> element). Labs and checks are numbered across the module here.
export function loadModule(m) {
  if (!mods.has(m.id)) mods.set(m.id, get(`content/${m.id}.html`, 'text').then(html => {
    const t = document.createElement('template'); t.innerHTML = html;
    let lab = 0, check = 0; const out = new Map();
    for (const sec of t.content.querySelectorAll('section')) {
      sec.querySelectorAll('.lab').forEach(el => { el.dataset.n = `${m.n}.${++lab}`; });
      sec.querySelectorAll('.check').forEach(el => { el.dataset.n = `${m.n}.${++check}`; });
      out.set(sec.id.replace(m.id + '-', ''), sec);
    }
    return out;
  }).catch(e => { mods.delete(m.id); throw e; }));
  return mods.get(m.id);
}
export const loadSearch = () => (searchIdx ??= get('content/search.json', 'json').catch(e => { searchIdx = null; throw e; }));
export const loadText = path => get(path, 'text');
export const loadJSON = path => get(path, 'json');
