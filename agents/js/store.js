// Learner state. One localStorage key, every access guarded, shape tolerant of older or partial data.
// { v, theme, last:{m,s}, modules:{ mNN:{ secs:{id:{read,y}}, checks:{key:{a,ok}}, labs:{key:1}, quiz:{best,last,n}, ex:{phone,transfer,steps:[]} } },
//   review:{ key:{box,due,seen} }, updated }
const KEY = 'agentstack:v1';
const obj = x => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const blank = () => ({ v: 1, theme: 'system', last: null, modules: {}, review: {}, updated: 0 });
export function normalize(s) {
  s = obj(s);
  const out = { ...blank(), theme: ['system', 'light', 'dark'].includes(s.theme) ? s.theme : 'system', last: s.last && s.last.m ? { m: String(s.last.m), s: s.last.s || '' } : null, review: obj(s.review), updated: +s.updated || 0 };
  for (const [id, m] of Object.entries(obj(s.modules))) out.modules[id] = { secs: obj(m.secs), checks: obj(m.checks), labs: obj(m.labs), quiz: m.quiz && typeof m.quiz === 'object' ? m.quiz : null, ex: obj(m.ex) };
  return out;
}
function read() { try { return normalize(JSON.parse(localStorage.getItem(KEY))); } catch { return blank(); } }
let state = read(), timer = null, persisted = true;
function write() { timer = null; try { localStorage.setItem(KEY, JSON.stringify(state)); persisted = true; } catch { persisted = false; } }

export const store = {
  get state() { return state; },
  get persisted() { return persisted; },
  mod(id) { return (state.modules[id] ??= { secs: {}, checks: {}, labs: {}, quiz: null, ex: {} }); },
  save(now = true) { state.updated = Date.now(); if (now) { clearTimeout(timer); write(); } else timer ??= setTimeout(write, 400); },
  flush() { if (timer) { clearTimeout(timer); write(); } },
  reset() { const theme = state.theme; state = { ...blank(), theme }; write(); },
  export() { return JSON.stringify(state, null, 2); },
  import(text) { const s = JSON.parse(text); if (!s || typeof s !== 'object' || !('modules' in s)) throw new Error('not a progress file'); state = normalize(s); write(); },
  today: () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 864e5),
};
addEventListener('pagehide', () => store.flush());
addEventListener('storage', e => { if (e.key === KEY) state = read(); });

// ---- derived progress (pure functions of course data and state) ----
export const secRead = (m, sid) => !!state.modules[m.id]?.secs?.[sid]?.read;
export const readCount = m => m.sections.filter(s => secRead(m, s.id)).length;
export const quizBest = m => state.modules[m.id]?.quiz?.best ?? null;
export const minutesLeft = m => m.sections.filter(s => !secRead(m, s.id)).reduce((a, s) => a + s.minutes, 0);
export function modState(m) {
  const n = readCount(m), q = quizBest(m);
  if (q !== null && q >= 0.8) return 'passed';
  if (n >= m.sections.length && n > 0) return 'read';
  return n > 0 || state.last?.m === m.id || q !== null ? 'current' : 'new';
}
export const isRead = m => ['read', 'passed'].includes(modState(m)) && readCount(m) >= m.sections.length;
