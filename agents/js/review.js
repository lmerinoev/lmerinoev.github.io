// Spaced review. Leitner boxes 1..5 with intervals of 1, 3, 7, 16, 35 days. Items are the cards of
// modules the learner has read plus quiz items they missed there. Items flagged `dated` never enter.
import { store, isRead } from './store.js';
import { hash, plain } from './dom.js';
export const INTERVALS = [1, 3, 7, 16, 35], SESSION = 12;
export const cardKey = (m, c) => `${m.id}:c:${hash(plain(c.front))}`;
export const quizKey = (m, q) => `${m.id}:q:${hash(plain(q.q))}`;

export function items(course) {
  const rv = store.state.review, out = [];
  for (const m of course.modules) {
    if (!isRead(m)) continue;
    for (const c of m.cards || []) if (!c.dated) out.push({ key: cardKey(m, c), kind: 'card', m, front: c.front, back: c.back });
    for (const q of m.quiz || []) if (!q.dated && rv[quizKey(m, q)]) out.push({ key: quizKey(m, q), kind: 'quiz', m, ...q });
  }
  return out.map(it => ({ ...it, st: rv[it.key] || null }));
}
export function due(course) {
  const t = store.today();
  return items(course).filter(it => !it.st || it.st.due <= t).sort((a, b) => (a.st ? a.st.due : 1e9) - (b.st ? b.st.due : 1e9));
}
export function grade(key, ok) {
  const rv = store.state.review, cur = rv[key], box = ok ? Math.min(5, (cur?.box || 0) + 1) : 1;
  rv[key] = { box, due: store.today() + INTERVALS[box - 1], seen: (cur?.seen || 0) + 1 };
  store.save();
}
export function miss(m, q) { if (q.dated) return; store.state.review[quizKey(m, q)] = { box: 1, due: store.today() + 1, seen: store.state.review[quizKey(m, q)]?.seen || 0 }; store.save(); }
// [{ days, n }] for the scheduled items that are not due yet, soonest first
export function upcoming(course) {
  const t = store.today(), by = new Map();
  for (const it of items(course)) if (it.st && it.st.due > t) by.set(it.st.due - t, (by.get(it.st.due - t) || 0) + 1);
  return [...by].sort((a, b) => a[0] - b[0]).map(([days, n]) => ({ days, n }));
}
export const boxes = course => { const b = [0, 0, 0, 0, 0, 0]; for (const it of items(course)) b[it.st?.box || 0]++; return b; };
