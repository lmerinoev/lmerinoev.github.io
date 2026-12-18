// Build and lint pipeline for the agents course.
// Usage: node build.mjs [--only m08] [--check] [--quiet]
// Reads  ../_src/course.config.json and ../_src/mNN.html
// Writes ../content/mNN.html, ../content/course.json, ../content/search.json, ../sw.js
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as cheerio from 'cheerio';
import temml from 'temml';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const argv = process.argv.slice(2);
const SRC = argv.includes('--src') ? path.resolve(argv[argv.indexOf('--src') + 1]) : path.join(ROOT, '_src');
const LAX = argv.includes('--lax'); // fixtures only: count and length rules become warnings
const OUT = path.join(ROOT, 'content');
const args = process.argv.slice(2);
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const CHECK = args.includes('--check');
const QUIET = args.includes('--quiet');

const LABS = ['ladder', 'loop', 'context', 'reliability', 'brief', 'team', 'council', 'graph', 'evalstats', 'trifecta', 'postmortem'];
const CALLOUTS = { key: 'Key idea', math: 'Math', hype: 'Hype check', field: 'Field report', pitfall: 'Pitfall' };
const SOURCE_KINDS = ['primary', 'secondary', 'report', 'weak'];
const LANGS = ['python', 'js', 'bash', 'json', 'yaml', 'text', 'md'];
const ALLOWED_TAGS = new Set(['section', 'p', 'ul', 'ol', 'li', 'strong', 'em', 'code', 'h3', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'a', 'cite', 'dfn', 'span', 'div', 'aside', 'pre', 'figure', 'svg', 'q', 'sub', 'sup']);
const ALLOWED_CLASSES = new Set(['tex', 'callout', 'code', 'fig', 'check', 'q', 'why', 'lab', 'table', 'xref']);
const SVG_CLASSES = new Set(['ln', 'ln2', 'ln-accent', 'fill-surface', 'fill-accent', 'tx', 'tx2', 'tx-mono', 'dash']);

const BANNED_WORDS = ['groundbreaking', 'revolutionary', 'game-changing', 'game changing', 'paradigm-shifting', 'profound', 'profoundly',
  'truly', 'deeply', 'incredibly', 'remarkably', 'crucial', 'crucially', 'vital', 'fascinating', 'compelling', 'unprecedented',
  'very', 'extremely', 'stunning', 'alarming', 'chilling', 'intriguing', 'delve', 'leverage', 'seamless', 'seamlessly', 'robustly',
  'actually', 'really', 'simply', 'just', 'quietly', 'genuinely', 'honest', 'honestly', 'essentially', 'basically', 'literally',
  'landscape', 'unlock', 'unlocks', 'superpower', 'magic', 'magical', 'journey', 'load-bearing', 'sweet spot', 'north star',
  'first-class', 'out of the box', 'powerful', 'elegant', 'elegantly', 'beautifully', 'nuanced', 'tapestry', 'realm', 'myriad',
  'plethora', 'pivotal', 'paramount', 'boils down', 'at its core', 'the heart of', 'game', 'killer', 'insane', 'wild'];
const BANNED_PHRASES = ["it's important to note", 'it is important to note', "here's the thing", 'at the end of the day', 'wake-up call',
  'double-edged sword', 'tip of the iceberg', 'only time will tell', 'elephant in the room', 'kitchen sink', 'raises more questions',
  'the question now is', 'silver lining', 'in today\'s', 'let\'s dive', 'dive into', 'in the world of', 'when it comes to',
  'the catch', 'the trick', 'the kicker', 'the punchline', 'spoiler', 'turns out', 'it turns out', 'here\'s', 'here is the', 'let\'s',
  'note that', 'notice that', 'in other words', 'put differently', 'put another way', 'in short', 'that\'s it', 'that is it',
  'make no mistake', 'to be clear', 'the bottom line', 'the takeaway', 'the upshot', 'the real question', 'the real problem',
  'the hard part', 'the uncomfortable', 'earns its keep', 'earn its keep', 'earn their keep', 'do the heavy lifting', 'heavy lifting',
  'think of it as', 'think of', 'you can think', 'imagine', 'picture', 'enter the', 'this is where', 'this is why', 'here is why',
  'which is why', 'and that is', 'and that\'s', 'more on that', 'stay tuned', 'not a bug', 'feature, not', 'by design'];
const NOT_X_BUT_Y = [/\bnot (?:just|only|merely|simply)\b/i, /\bless about\b[^.]*\bmore about\b/i, /\bthe point (?:is|isn't)\b/i,
  /\b(?:isn't|is not|aren't|are not|wasn't|was not|doesn't|does not|don't|do not)\b[^.;:]{2,80}[.;:]\s*(?:it's|it is|they're|they are|that's|that is|this is|it was)\b/i,
  /,\s+not\s+(?!only\b|even\b|least\b|yet\b|always\b|all\b|every\b|necessarily\b)\w+/i,
  /\bnot\s+(?:a|an|the)\s+\w+(?:\s+\w+)?\s*[,;]\s*(?:but\s+)?(?:a|an|the)\s/i,
  /\bnot\b[^.;:?]{1,60},\s*but\b/i, /\brather than\b[^.]{1,40}, (?:it|they)\b/i];

const errors = [];
const warnings = [];
const COUNT_RULE = /must have \d|needs at least|needs \d+ to \d+|only \d+ words|is never cited|needs title|desk needs|needs data-predict|has no glossary entry/;
const err = (m, msg) => (LAX && COUNT_RULE.test(msg) ? warnings : errors).push(`${m}: ${msg}`);
const warn = (m, msg) => warnings.push(`${m}: ${msg}`);

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const plain = html => cheerio.load(`<div>${html}</div>`, null, false).text();

function lintText(m, where, text) {
  if (/[\u2014\u2013]/.test(text) || / -- /.test(text)) err(m, `${where}: dash character (em or en). Rewrite with a period, comma, colon, parentheses or "to". -> "${snip(text, /[\u2014\u2013]| -- /)}"`);
  const lower = text.toLowerCase();
  for (const w of BANNED_WORDS) {
    const re = new RegExp(`(^|[^a-z])${w.replace(/[-]/g, '[- ]')}([^a-z]|$)`, 'i');
    if (re.test(lower)) err(m, `${where}: banned word "${w}" -> "${snip(text, re)}"`);
  }
  for (const p of BANNED_PHRASES) if (lower.includes(p)) err(m, `${where}: banned phrase "${p}"`);
  for (const re of NOT_X_BUT_Y) if (re.test(text)) err(m, `${where}: "not X, it's Y" style contrast. State what it is, plainly. -> "${snip(text, re)}"`);
  if (/!/.test(text.replace(/!=|!==/g, ''))) err(m, `${where}: exclamation mark -> "${snip(text, /!/)}"`);
  if (/^\s*(imagine|picture this|what if)\b/i.test(text)) err(m, `${where}: "Imagine..." style opening`);
}
function snip(text, re) {
  const i = text.search(re);
  return text.slice(Math.max(0, i - 40), i + 50).replace(/\s+/g, ' ').trim();
}
function sentenceCount(text) {
  const t = text.replace(/\b(e\.g|i\.e|vs|et al|etc|cf|Fig|Eq|approx|No)\./gi, '$1').replace(/\d\.\d/g, '0');
  return (t.match(/[.!?](?=\s+[A-Z("]|\s*$)/g) || []).length;
}
function wordCount(text) { return (text.trim().match(/\S+/g) || []).length; }

// ---------- tiny syntax highlighter (build time) ----------
const KW = {
  python: 'def return if elif else for while in not and or import from as class try except finally raise with yield lambda pass break continue None True False async await assert is global',
  js: 'const let var function return if else for while of in new class extends import from export default async await try catch finally throw null undefined true false this typeof switch case break continue',
  bash: 'if then else fi for in do done while case esac function return export local echo cd',
};
function highlight(code, lang) {
  if (lang === 'json' || lang === 'yaml') {
    return esc(code)
      .replace(/(#.*)$/gm, lang === 'yaml' ? '<span class="tk-c">$1</span>' : '$1')
      .replace(/(&quot;|")((?:[^"\\]|\\.)*)(&quot;|")(\s*:)/g, '<span class="tk-k">"$2"</span>$4')
      .replace(/^(\s*-?\s*)([A-Za-z_][\w-]*)(:)/gm, lang === 'yaml' ? '$1<span class="tk-k">$2</span>$3' : '$1$2$3')
      .replace(/\b(-?\d+(?:\.\d+)?)\b(?![^<]*<\/span>)/g, '<span class="tk-n">$1</span>');
  }
  if (!KW[lang]) return esc(code);
  const kws = new Set(KW[lang].split(' '));
  const commentRe = lang === 'js' ? /\/\/.*|\/\*[\s\S]*?\*\// : /#.*/;
  const tokenRe = new RegExp(`(${commentRe.source})|("""[\\s\\S]*?"""|'''[\\s\\S]*?'''|"(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*'|\`(?:[^\`\\\\]|\\\\.)*\`)|(\\b\\d+(?:\\.\\d+)?\\b)|([A-Za-z_$][\\w$]*)(?=(\\s*\\()?)`, 'g');
  let out = '', last = 0, mt;
  while ((mt = tokenRe.exec(code))) {
    out += esc(code.slice(last, mt.index));
    const [all, com, str, num, id, call] = mt;
    if (com) out += `<span class="tk-c">${esc(com)}</span>`;
    else if (str) out += `<span class="tk-s">${esc(str)}</span>`;
    else if (num) out += `<span class="tk-n">${esc(num)}</span>`;
    else if (kws.has(id)) out += `<span class="tk-k">${esc(id)}</span>`;
    else if (call) out += `<span class="tk-f">${esc(id)}</span>`;
    else out += esc(id);
    last = mt.index + all.length;
  }
  return out + esc(code.slice(last));
}

function tex(src, display, m) {
  try {
    return temml.renderToString(src.trim(), { displayMode: display, throwOnError: true });
  } catch (e) { err(m, `TeX error in "${src.trim().slice(0, 60)}": ${e.message}`); return esc(src); }
}
function texInString(s, m) {
  if (typeof s !== 'string' || !s.includes('class="tex"')) return s;
  const $ = cheerio.load(`<div id="x">${s}</div>`, null, false);
  $('.tex').each((_, el) => { $(el).replaceWith(`<span class="math">${tex($(el).text(), false, m)}</span>`); });
  return $('#x').html();
}
function mapStrings(v, f) {
  if (typeof v === 'string') return f(v);
  if (Array.isArray(v)) return v.map(x => mapStrings(x, f));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'url' || k === 'id' ? x : mapStrings(x, f)]));
  return v;
}

// ---------- per-module ----------
function buildModule(file) {
  const m = path.basename(file, '.html');
  const raw = fs.readFileSync(file, 'utf8');
  const $ = cheerio.load(raw, null, false);
  const scr = $('script#module');
  if (scr.length !== 1) { err(m, 'need exactly one <script type="application/json" id="module">'); return null; }
  let meta;
  try { meta = JSON.parse(scr.html()); } catch (e) { err(m, `module JSON does not parse: ${e.message}`); return null; }
  scr.remove();

  // --- meta validation
  const need = (k, t) => { if (typeof meta[k] !== t) err(m, `meta.${k} must be a ${t}`); };
  ['id', 'title', 'subtitle', 'summary', 'capability'].forEach(k => need(k, 'string'));
  ['n', 'part'].forEach(k => need(k, 'number'));
  if (meta.id !== m) err(m, `meta.id "${meta.id}" must equal file name "${m}"`);
  const range = (k, lo, hi) => { const a = meta[k]; if (!Array.isArray(a) || a.length < lo || a.length > hi) err(m, `meta.${k} must have ${lo} to ${hi} items (has ${Array.isArray(a) ? a.length : 'none'})`); };
  range('objectives', 3, 4); range('takeaways', 4, 7); range('quiz', 5, 7); range('cards', 6, 8); range('glossary', 4, 10);
  if (!Array.isArray(meta.sources) || meta.sources.length < 6) err(m, 'meta.sources needs at least 6 entries');
  const answers = [];
  (meta.quiz || []).forEach((q, i) => {
    if (!q.q || !Array.isArray(q.options) || q.options.length !== 4) err(m, `quiz[${i}] needs q and exactly 4 options`);
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3) err(m, `quiz[${i}].answer must be 0..3`);
    if (!q.why || q.why.length < 30) err(m, `quiz[${i}].why is missing or too short`);
    answers.push(q.answer);
  });
  if (answers.length >= 5 && Math.max(...[0, 1, 2, 3].map(k => answers.filter(a => a === k).length)) > Math.ceil(answers.length / 2)) err(m, 'quiz answers are bunched on one index; spread them');
  (meta.cards || []).forEach((c, i) => { if (!c.front || !c.back) err(m, `cards[${i}] needs front and back`); });
  const ex = meta.exercise || {};
  const dk = ex.desk || {};
  if (!ex.title || typeof ex.phone !== 'string' || ex.phone.length < 40 || typeof ex.transfer !== 'string' || ex.transfer.length < 30) err(m, 'exercise needs title, phone (string), transfer (string)');
  if (!dk.brief || !Array.isArray(dk.steps) || dk.steps.length < 3 || !dk.deliverable || !Array.isArray(dk.rubric) || dk.rubric.length < 2) err(m, 'exercise.desk needs brief, 3+ steps, deliverable, 2+ rubric items');
  if ((meta.quiz || []).filter(q => q.dated).length > 2) err(m, 'more than 2 dated quiz items');
  if ((meta.cards || []).filter(c => c.dated).length > 2) err(m, 'more than 2 dated cards');
  const srcIds = new Set();
  (meta.sources || []).forEach((s, i) => {
    for (const k of ['id', 'title', 'by', 'date', 'url', 'kind']) if (!s[k]) err(m, `sources[${i}] missing ${k}`);
    if (s.kind && !SOURCE_KINDS.includes(s.kind)) err(m, `sources[${i}].kind "${s.kind}" not in ${SOURCE_KINDS}`);
    if (s.url && !/^https?:\/\//.test(s.url)) err(m, `sources[${i}].url must be absolute`);
    if (srcIds.has(s.id)) err(m, `duplicate source id ${s.id}`);
    srcIds.add(s.id);
  });
  (meta.glossary || []).forEach((g, i) => { if (!g.term || !g.def) err(m, `glossary[${i}] needs term and def`); });
  // lint all JSON strings
  mapStrings({ ...meta, sources: [] }, s => { lintText(m, 'meta', plain(s)); return s; });
  (meta.sources || []).forEach(s => { if (/[\u2014]/.test(s.title || '')) s.title = s.title.replace(/\s*\u2014\s*/g, ': '); });

  // --- structure validation
  const top = $.root().children().toArray().filter(e => e.type === 'tag');
  for (const e of top) if (e.name !== 'section') err(m, `top-level <${e.name}> not allowed; only <section>`);
  const sections = $('section').toArray();
  if (sections.length < 5 || sections.length > 7) err(m, `needs 5 to 7 sections (has ${sections.length})`);
  const secIds = new Set();
  for (const s of sections) {
    const id = $(s).attr('id'), t = $(s).attr('data-title');
    if (!id || !/^[a-z0-9-]+$/.test(id)) err(m, `section id "${id}" invalid`);
    if (secIds.has(id)) err(m, `duplicate section id ${id}`);
    secIds.add(id);
    if (!t) err(m, `section ${id} missing data-title`); else lintText(m, `section ${id} title`, t);
  }
  $('*').each((_, el) => {
    if (el.type !== 'tag') return;
    const inSvg = $(el).closest('svg').length > 0;
    if (inSvg) {
      const cls = ($(el).attr('class') || '').split(/\s+/).filter(Boolean);
      for (const c of cls) if (!SVG_CLASSES.has(c)) err(m, `svg class "${c}" not allowed`);
      for (const a of ['fill', 'stroke']) { const v = $(el).attr(a); if (v && !['none', 'currentColor'].includes(v) && !v.startsWith('url(')) err(m, `svg ${a}="${v}" hard-coded; use classes`); }
      if ($(el).attr('style')) err(m, 'svg style attribute not allowed');
      const fsz = parseFloat($(el).attr('font-size') || '0'); if (fsz && fsz < 13) err(m, `svg font-size ${fsz} too small (min 14)`);
      return;
    }
    if (!ALLOWED_TAGS.has(el.name)) err(m, `<${el.name}> not allowed`);
    if (el.name === 'em') err(m, `<em> not allowed: no italics. Rewrite so the sentence carries its own stress -> "${$(el).text().slice(0, 40)}"`);
    if ($(el).attr('style')) err(m, `inline style on <${el.name}> not allowed`);
    for (const c of ($(el).attr('class') || '').split(/\s+/).filter(Boolean)) if (!ALLOWED_CLASSES.has(c)) err(m, `class "${c}" not allowed`);
  });
  $('svg').each((_, el) => {
    if (!$(el).attr('viewBox')) err(m, 'svg needs viewBox');
    if (!$(el).attr('aria-label')) err(m, 'svg needs aria-label');
    if (!$(el).parent().is('figure.fig')) err(m, 'svg must sit inside <figure class="fig">');
  });
  $('figure.fig').each((_, el) => { if (!$(el).attr('data-caption')) err(m, 'figure needs data-caption'); else lintText(m, 'figure caption', $(el).attr('data-caption')); });

  // --- prose lint
  let words = 0; const secWords = {};
  const proseSel = 'p, li, th, td, h3';
  $(proseSel).each((_, el) => {
    if ($(el).closest('svg').length) return;
    const c = $(el).clone(); c.find('code, .tex, cite').remove();
    const text = c.text().replace(/\s+/g, ' ').trim();
    if (!text) return;
    if ($(el).find(proseSel).length === 0) { words += wordCount(text); lintText(m, `<${el.name}>`, text); }
    if (el.name === 'p' && !$(el).closest('.check').length && /\?(\s|$)/.test(text) && !/\?["\u201d]/.test(text)) err(m, `rhetorical question in prose; state the point -> "${snip(text, /\?/)}"`);
    if (el.name === 'p') { const n = sentenceCount(text); if (n > 6) err(m, `paragraph has ${n} sentences (max 5) -> "${text.slice(0, 70)}..."`); else if (n === 6) warn(m, `paragraph has 6 sentences -> "${text.slice(0, 70)}..."`); }
  });
  if (words < 1400) err(m, `only ${words} words of prose (target 1,700 to 2,600)`);
  if (words > 3000) warn(m, `${words} words of prose is long (target 1,700 to 2,600)`);
  for (const s of sections) {
    let w = 0; $(s).find(proseSel).each((_, el) => { if ($(el).closest('svg').length || $(el).find(proseSel).length) return; const c = $(el).clone(); c.find('code, .tex, cite').remove(); w += wordCount(c.text()); });
    if (w > 800) err(m, `section ${$(s).attr('id')} has ${w} words (max 800, target 250 to 550)`); else if (w > 600) warn(m, `section ${$(s).attr('id')} has ${w} words (target 250 to 550)`);
    secWords[$(s).attr('id')] = w;
  }

  // --- callouts
  const callouts = $('aside.callout').toArray();
  if (callouts.length > 7) err(m, `${callouts.length} callouts (max 7)`);
  for (const c of callouts) {
    const kind = $(c).attr('data-kind');
    if (!CALLOUTS[kind]) err(m, `callout kind "${kind}" unknown`);
    if (kind === 'field' && $(c).find('cite').length === 0) err(m, 'field callout needs a citation');
  }
  // --- quotes
  const quotedSources = new Set();
  $('q').each((_, el) => {
    const n = wordCount($(el).text());
    if (n >= 15) err(m, `quote has ${n} words (must be under 15): "${$(el).text().slice(0, 50)}..."`);
    let nx = el.next; while (nx && nx.type === 'text' && !nx.data.trim()) nx = nx.next;
    if (!nx || nx.name !== 'cite') { err(m, `quote must be followed directly by <cite>: "${$(el).text().slice(0, 40)}"`); return; }
    for (const s of ($(nx).attr('data-s') || '').split(/\s+/)) { if (quotedSources.has(s)) err(m, `second quote from source ${s}`); quotedSources.add(s); }
  });
  // --- labs, checks, code
  const labs = [];
  $('div.lab').each((_, el) => {
    const name = $(el).attr('data-lab');
    if (!LABS.includes(name)) err(m, `unknown lab "${name}"`);
    const p = $(el).attr('data-props'); if (p) { try { JSON.parse(p); } catch { err(m, `lab ${name} data-props is not JSON`); } }
    const pr = $(el).attr('data-predict'); if (!pr || pr.length < 20) err(m, `lab ${name} needs data-predict (a question to answer before using it)`); else lintText(m, 'lab predict', pr);
    labs.push(name);
  });
  const checks = $('div.check').toArray();
  if (checks.length < 3 || checks.length > 7) err(m, `needs 3 to 6 inline check questions (has ${checks.length})`);
  for (const c of checks) {
    const n = $(c).find('ol > li').length, a = parseInt($(c).attr('data-answer'), 10);
    if (!$(c).find('p.q').length || !$(c).find('p.why').length || n < 3) err(m, 'check needs p.q, ol with 3+ li, p.why');
    if (!(a >= 0 && a < n)) err(m, `check data-answer ${$(c).attr('data-answer')} out of range`);
  }
  $('pre.code').each((_, el) => {
    const lang = $(el).attr('data-lang');
    if (!LANGS.includes(lang)) err(m, `code lang "${lang}" unknown`);
    const code = $(el).text();
    code.split('\n').forEach((l, i) => { if (l.length > 72) err(m, `code line ${i + 1} is ${l.length} chars (max 72): ${l.slice(0, 40)}...`); });
  });
  $('pre').not('.code').each(() => err(m, '<pre> must have class "code"'));

  // --- citations: number by first appearance
  const order = [];
  $('cite').each((_, el) => {
    const ids = ($(el).attr('data-s') || '').split(/\s+/).filter(Boolean);
    if (!ids.length) err(m, 'empty <cite>');
    for (const id of ids) { if (!srcIds.has(id)) err(m, `citation to unknown source "${id}"`); else if (!order.includes(id)) order.push(id); }
  });
  for (const id of srcIds) if (!order.includes(id)) err(m, `source "${id}" is never cited`);
  const num = id => order.indexOf(id) + 1;
  const sources = order.map(id => ({ ...meta.sources.find(s => s.id === id), n: num(id) }));

  // ---------- compile ----------
  $('cite').each((_, el) => {
    const ids = ($(el).attr('data-s') || '').split(/\s+/).filter(id => srcIds.has(id));
    $(el).replaceWith(`<sup class="cite">${ids.map(id => `<a href="#src-${m}-${num(id)}" data-src="${num(id)}">${num(id)}</a>`).join('<span>,</span>')}</sup>`);
  });
  $('.tex').each((_, el) => {
    const display = el.name === 'div';
    const h = tex($(el).text(), display, m);
    $(el).replaceWith(display ? `<div class="math-block" tabindex="0">${h}</div>` : `<span class="math">${h}</span>`);
  });
  $('pre.code').each((_, el) => {
    const lang = $(el).attr('data-lang'), cap = $(el).attr('data-caption');
    if (cap) lintText(m, 'code caption', cap);
    const code = $(el).text().replace(/^\n+|\s+$/g, '');
    $(el).replaceWith(`<figure class="codeblock" data-lang="${lang}"><div class="codeblock-bar"><span class="codeblock-lang">${lang}</span><button class="codeblock-copy" type="button" aria-label="Copy code">Copy</button></div><pre tabindex="0"><code>${highlight(code, lang)}</code></pre>${cap ? `<figcaption>${esc(cap)}</figcaption>` : ''}</figure>`);
  });
  let figN = 0;
  $('figure.fig').each((_, el) => {
    figN++; const cap = $(el).attr('data-caption') || '';
    $(el).removeAttr('data-caption').append(`<figcaption><span class="fig-n">Figure ${meta.n}.${figN}</span> ${esc(cap)}</figcaption>`);
  });
  $('aside.callout').each((_, el) => {
    const kind = $(el).attr('data-kind'), title = $(el).attr('data-title');
    if (title) lintText(m, 'callout title', title);
    $(el).prepend(`<div class="callout-head"><span class="callout-kind">${CALLOUTS[kind] || ''}</span>${title ? `<span class="callout-title">${esc(title)}</span>` : ''}</div>`);
  });
  $('a.xref').each((_, el) => { $(el).attr('href', `#/m/${$(el).attr('data-m')}`); });
  $('a').not('.xref').each((_, el) => { const h = $(el).attr('href') || ''; if (/^https?:/.test(h)) $(el).attr('target', '_blank').attr('rel', 'noopener'); else if (!h.startsWith('#')) err(m, `link href "${h}" must be absolute or an xref`); });
  const dfns = [];
  $('dfn').each((_, el) => { const t = ($(el).attr('data-term') || $(el).text()).trim().toLowerCase(); dfns.push(t); $(el).attr('data-term', t).attr('tabindex', '0'); });
  $('div.table').each((_, el) => { $(el).attr('tabindex', '0'); });
  const search = [];
  const secMeta = sections.map(s => {
    const id = $(s).attr('id'), title = $(s).attr('data-title');
    const c = $(s).clone(); c.find('figure, math annotation, .lab, .codeblock-bar').remove();
    search.push({ m, s: id, t: title, x: c.text().replace(/\s+/g, ' ').trim() });
    $(s).attr('id', `${m}-${id}`).prepend(`<h2>${esc(title)}</h2>`);
    return { id, title, words: secWords[id] || 0, minutes: Math.max(1, Math.round((secWords[id] || 0) / 200 + $(s).find('.lab').length * 3 + $(s).find('.check').length * 0.5)) };
  });
  const minutes = secMeta.reduce((a, s) => a + s.minutes, 0);
  const compiledMeta = mapStrings({ ...meta, sources }, s => texInString(s, m));
  return { m, html: $.root().html().trim() + '\n', meta: { ...compiledMeta, sections: secMeta, labs: [...new Set(labs)], words, minutes }, search, dfns };
}

// ---------- main ----------
const config = JSON.parse(fs.readFileSync(path.join(ROOT, '_src', 'course.config.json'), 'utf8'));
const files = fs.readdirSync(SRC).filter(f => /^m\d\d\.html$/.test(f)).sort().filter(f => !ONLY || f === `${ONLY}.html`);
const built = files.map(f => buildModule(path.join(SRC, f))).filter(Boolean);

if (!ONLY) {
  const terms = new Map();
  for (const b of built) for (const g of b.meta.glossary || []) { const k = g.term.toLowerCase(); if (!terms.has(k)) terms.set(k, { term: g.term, def: g.def, m: b.m }); }
  for (const b of built) for (const t of b.dfns) if (!terms.has(t)) err(b.m, `<dfn>${t}</dfn> has no glossary entry in any module`);
  const ids = new Set(built.map(b => b.m));
  for (const b of built) { const $ = cheerio.load(b.html, null, false); $('a.xref').each((_, el) => { const t = $(el).attr('data-m'); if (!ids.has(t)) warn(b.m, `xref to missing module ${t}`); }); }
  const expected = config.modules || [];
  for (const id of expected) if (!ids.has(id)) warn('course', `module ${id} listed in config but not written yet`);

  if (!errors.length && !CHECK) {
    fs.mkdirSync(OUT, { recursive: true });
    for (const b of built) fs.writeFileSync(path.join(OUT, `${b.m}.html`), b.html);
    const glossary = [...terms.values()].sort((a, b) => a.term.localeCompare(b.term));
    const course = { title: config.title, tagline: config.tagline, parts: config.parts, modules: built.map(b => b.meta), glossary, labs: config.labs || {} };
    course.words = built.reduce((a, b) => a + b.meta.words, 0);
    course.minutes = built.reduce((a, b) => a + b.meta.minutes, 0);
    fs.writeFileSync(path.join(OUT, 'course.json'), JSON.stringify(course));
    fs.writeFileSync(path.join(OUT, 'search.json'), JSON.stringify(built.flatMap(b => b.search)));
    writeServiceWorker();
  }
}

function listFiles(dir, base = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => {
    if (d.name.startsWith('_') || d.name.startsWith('.') || d.name === 'node_modules') return [];
    const rel = base ? `${base}/${d.name}` : d.name;
    return d.isDirectory() ? listFiles(path.join(dir, d.name), rel) : [rel];
  });
}
function writeServiceWorker() {
  const tpl = path.join(HERE, 'sw.template.js');
  if (!fs.existsSync(tpl)) return;
  const files = listFiles(ROOT).filter(f => f !== 'sw.js' && !/\.(md|map)$/.test(f) && !f.startsWith('shots/')).sort();
  const hash = crypto.createHash('sha256');
  for (const f of files) hash.update(f).update(fs.readFileSync(path.join(ROOT, f)));
  const version = hash.digest('hex').slice(0, 10);
  const sw = fs.readFileSync(tpl, 'utf8').replace('__VERSION__', version).replace('__ASSETS__', JSON.stringify(['./', ...files.map(f => './' + f)], null, 0));
  fs.writeFileSync(path.join(ROOT, 'sw.js'), sw);
  fs.writeFileSync(path.join(OUT, 'version.json'), JSON.stringify({ version }));
  if (!QUIET) console.log(`sw.js: ${files.length} assets, version ${version}`);
}

if (!QUIET) for (const b of built) console.log(`${b.m}  ${String(b.meta.words).padStart(5)} words  ${String(b.meta.minutes).padStart(3)} min  ${b.meta.sections.length} sections  labs: ${b.meta.labs.join(', ') || 'none'}`);
if (warnings.length) console.log(`\n${warnings.length} warning(s):\n` + warnings.map(w => '  warn  ' + w).join('\n'));
if (errors.length) { console.log(`\n${errors.length} error(s):\n` + errors.map(e => '  ERROR ' + e).join('\n')); process.exit(1); }
console.log(`\nOK: ${built.length} module(s)${CHECK || ONLY ? ' checked' : ' built'}.`);
