// Fact guard for prose edits. Snapshot the facts of each module, then verify an edit kept them.
// node factguard.mjs snap <dir>      writes <dir>/mNN.json
// node factguard.mjs check <dir> [mNN ...]
import fs from 'node:fs'; import path from 'node:path'; import * as cheerio from 'cheerio';
const SRC = new URL('../_src/', import.meta.url).pathname;
function facts(file) {
  const raw = fs.readFileSync(file, 'utf8'); const $ = cheerio.load(raw, null, false);
  const meta = JSON.parse($('script#module').html()); $('script#module').remove();
  const ms = (arr) => arr.slice().sort();
  const nums = t => (t.match(/\d[\d,]*(?:\.\d+)?/g) || []).map(n => n.replace(/,/g, ''));
  const prose = []; $('p, li, td, th, h3, figcaption, aside').each((_, e) => { if (!$(e).closest('svg, pre').length) prose.push($(e).clone().children('cite, .tex, code').remove().end().text()); });
  const strs = JSON.stringify({ ...meta, sources: [] });
  return {
    sources: meta.sources.map(s => s.id + '|' + s.url).sort(),
    cites: ms($('cite').toArray().map(e => $(e).attr('data-s'))),
    tex: ms($('.tex').toArray().map(e => $(e).text().trim())),
    code: $('pre').toArray().map(e => $(e).text()),
    svg: $('svg').toArray().map(e => $.html(e).replace(/\s+/g, ' ').length),
    labs: $('.lab').toArray().map(e => $(e).attr('data-lab') + $(e).attr('data-props')),
    checks: $('.check').toArray().map(e => $(e).attr('data-answer') + ':' + $(e).find('ol>li').length),
    quizKeys: meta.quiz.map(q => q.answer + ':' + q.options.length),
    sectionIds: $('section').toArray().map(e => $(e).attr('id')),
    numbers: ms([...prose.flatMap(nums), ...nums(strs.replace(/"answer":\d/g, ''))]),
    quotes: ms($('q').toArray().map(e => $(e).text())),
  };
}
const [cmd, dir, ...only] = process.argv.slice(2);
const mods = fs.readdirSync(SRC).filter(f => /^m\d\d\.html$/.test(f)).map(f => f.slice(0, 3)).filter(m => !only.length || only.includes(m));
let bad = 0;
for (const m of mods) {
  const f = facts(path.join(SRC, m + '.html'));
  if (cmd === 'snap') { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, m + '.json'), JSON.stringify(f)); continue; }
  const s = JSON.parse(fs.readFileSync(path.join(dir, m + '.json'), 'utf8'));
  for (const k of Object.keys(s)) {
    const a = JSON.stringify(s[k]), b = JSON.stringify(f[k]);
    if (a === b) continue;
    bad++;
    if (k === 'numbers') {
      const cnt = x => x.reduce((o, v) => (o[v] = (o[v] || 0) + 1, o), {});
      const A = cnt(s[k]), B = cnt(f[k]); const lost = [], added = [];
      for (const v in A) if ((B[v] || 0) < A[v]) lost.push(v); for (const v in B) if ((A[v] || 0) < B[v]) added.push(v);
      console.log(`${m}: numbers changed. lost: [${lost.join(', ')}] added: [${added.join(', ')}]`);
    } else console.log(`${m}: ${k} changed`);
  }
}
if (cmd === 'check') { console.log(bad ? `${bad} difference(s)` : 'facts unchanged'); process.exit(bad ? 1 : 0); }
else console.log(`snapshot of ${mods.length} modules in ${dir}`);
