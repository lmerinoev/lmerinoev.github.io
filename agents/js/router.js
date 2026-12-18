// Hash router. '#/m/m04/loop?x=1' -> { name:'section', m:'m04', s:'loop', q:URLSearchParams, key }
const PRACTICE = ['quiz', 'cards', 'exercise', 'sheet', 'sources'];
const PAGES = ['review', 'search', 'glossary', 'sources', 'notes', 'colophon', 'settings'];
export function parse(hash = location.hash) {
  const [path, qs = ''] = hash.replace(/^#\/?/, '').split('?');
  const seg = path.split('/').filter(Boolean).map(decodeURIComponent), q = new URLSearchParams(qs);
  let r = { name: 'notfound' };
  if (!seg.length) r = { name: 'home' };
  else if (seg[0] === 'm' && seg[1] && seg.length <= 3) r = !seg[2] ? { name: 'module', m: seg[1] } : PRACTICE.includes(seg[2]) ? { name: seg[2] === 'sources' ? 'msources' : seg[2], m: seg[1] } : { name: 'section', m: seg[1], s: seg[2] };
  else if (seg.length === 1 && PAGES.includes(seg[0])) r = { name: seg[0] };
  return { ...r, q, key: '#/' + seg.join('/') };
}
export const isRoute = hash => hash === '' || hash === '#' || hash.startsWith('#/');
export function start(render) {
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  // A hash that is not a route (an in-page anchor from old content) must not blank the view.
  addEventListener('hashchange', () => { if (isRoute(location.hash)) render(); else history.replaceState(history.state, '', '#/'); });
  render();
}
