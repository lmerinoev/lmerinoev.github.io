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

import { octicon } from './octicons.js';
export { octicon };
// App icon names -> Octicons.
const ALIAS = { next: 'chevron-right', prev: 'chevron-left', close: 'x', tick: 'check', map: 'home', glossary: 'book', sources: 'list-unordered', review: 'sync', notes: 'note', built: 'tools', settings: 'gear', more: 'three-bars', quiz: 'checklist', cards: 'stack', exercise: 'pencil', sheet: 'file', lab: 'beaker' };
export const icon = (name, cls = '') => octicon(ALIAS[name] || name, '', cls);
export const pct = x => Math.round(x * 100) + '%';
// Primer ProgressBar. parts: [{ v: 0..1, cls }]. label is the accessible text.
export const progressBar = (parts, label, size = '') => `<span class="Progress${size ? ' Progress--' + size : ''}" role="img" aria-label="${esc(label)}">${parts.filter(p => p.v > 0).map(p => `<span class="Progress-item ${p.cls || 'bgColor-success-emphasis'}" style="width:${(Math.min(1, p.v) * 100).toFixed(1)}%"></span>`).join('')}</span>`;
export const label = (text, kind = '') => `<span class="Label${kind ? ' Label--' + kind : ''}">${text}</span>`;
export const flash = (kind, html, attrs = '') => `<div class="flash${kind ? ' flash-' + kind : ''}" ${attrs}>${octicon({ success: 'check-circle', error: 'stop', warn: 'alert' }[kind] || 'info')}<div class="flash-text">${html}</div></div>`;
export const blankslate = (ic, heading, desc, action = '') => `<div class="blankslate blankslate-narrow">${octicon(ic, '', 'blankslate-icon')}<h2 class="blankslate-heading">${heading}</h2><p>${desc}</p>${action ? `<div class="blankslate-action">${action}</div>` : ''}</div>`;
