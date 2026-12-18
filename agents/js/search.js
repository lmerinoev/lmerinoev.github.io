// Search over content/search.json, loaded on first use. Every query term must match. Title hits outrank
// body hits. Returns [{ m, s, t, score, snippet }] where snippet is HTML with <mark> on the matches.
import { esc } from './dom.js';
import { loadSearch } from './data.js';
const norm = s => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function snippet(x, terms) {
  const low = norm(x); let at = -1;
  for (const t of terms) { const i = low.indexOf(t); if (i >= 0 && (at < 0 || i < at)) at = i; }
  if (at < 0) return esc(x.slice(0, 140)) + (x.length > 140 ? ' …' : '');
  let a = Math.max(0, at - 60), b = Math.min(x.length, at + 110);
  if (a > 0) a = x.indexOf(' ', a) + 1; if (b < x.length) b = x.lastIndexOf(' ', b);
  const re = new RegExp(`(${terms.map(reEsc).join('|')})`, 'gi');
  return (a > 0 ? '… ' : '') + esc(x.slice(a, b)).replace(re, '<mark>$1</mark>') + (b < x.length ? ' …' : '');
}
export async function search(query, course) {
  const terms = norm(query).split(/\s+/).filter(t => t.length > 1).slice(0, 6);
  if (!terms.length) return [];
  const idx = await loadSearch(), out = [];
  for (const d of idx) {
    const title = norm(d.t + ' ' + (course.byId[d.m]?.title || '')), body = norm(d.x); let score = 0, all = true;
    for (const t of terms) {
      const inT = title.includes(t), n = body.split(t).length - 1;
      if (!inT && !n) { all = false; break; }
      score += (inT ? 100 : 0) + Math.min(n, 9) + (new RegExp(`\\b${reEsc(t)}\\b`).test(body) ? 3 : 0);
    }
    if (all) out.push({ ...d, score, snippet: snippet(d.x, terms), title: d.t.replace(new RegExp(`(${terms.map(reEsc).join('|')})`, 'gi'), '\u0001$1\u0002') });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 40);
}
