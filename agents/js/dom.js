// Small DOM and formatting helpers shared by every module.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const plain = html => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent; };
export const pad2 = n => String(n).padStart(2, '0');
export const roman = n => ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'][n] || String(n);
export const mins = m => m >= 60 ? `${Math.floor(m / 60)} h ${pad2(m % 60)} min` : `${m} min`;
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); };
export const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };

const PATHS = {
  mark: '<rect x="3" y="3" width="18" height="18"/><rect x="8" y="8" width="13" height="13"/><rect x="13" y="13" width="8" height="8" fill="currentColor"/>',
  theme: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor"/>',
  next: '<path d="M9 5l7 7-7 7"/>', prev: '<path d="M15 5l-7 7 7 7"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', tick: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  map: '<circle cx="6" cy="5" r="2.25"/><circle cx="6" cy="19" r="2.25"/><circle cx="18" cy="12" r="2.25"/><path d="M6 7.25v9.5M8.25 5H14a4 4 0 0 1 4 4v.75"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
  glossary: '<path d="M5 4h11a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2z"/><path d="M5 18a2 2 0 0 1 2-2h11"/>',
  sources: '<path d="M10 6h10M10 12h10M10 18h10"/><rect x="4" y="4.75" width="2.5" height="2.5"/><rect x="4" y="10.75" width="2.5" height="2.5"/><rect x="4" y="16.75" width="2.5" height="2.5"/>',
  review: '<path d="M19 12a7 7 0 1 1-2.5-5.4"/><path d="M19 4v4.5h-4.5"/>',
  notes: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 11h7M9 15h7"/>',
  built: '<path d="M4 20V9l8-5 8 5v11"/><path d="M9 20v-6h6v6"/>',
  settings: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  more: '<path d="M5 7h14M5 12h14M5 17h14"/>', quiz: '<rect x="4" y="4" width="16" height="16"/><path d="M8 12.5l3 3 5-6"/>',
  cards: '<rect x="3" y="7" width="14" height="12"/><path d="M7 7V4h14v12h-4"/>', exercise: '<path d="M4 20l4-1L19 8l-3-3L5 16z"/>', sheet: '<rect x="5" y="3" width="14" height="18"/><path d="M8 8h8M8 12h8M8 16h5"/>',
};
export const icon = (name, cls = '') => `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name] || ''}</svg>`;
export const segs = (n, done, cur = -1) => `<span class="segs" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i class="${done(i) ? 'is-done' : i === cur ? 'is-current' : ''}"></i>`).join('')}</span>`;
