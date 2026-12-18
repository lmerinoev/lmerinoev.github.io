// WCAG 2.2 AA check with axe-core on every route, phone and desktop, light and dark.
// Usage: node test-a11y.mjs [port]   (needs a static server on the agents/ directory)
import { createRequire } from 'module';
import fs from 'node:fs';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const port = process.argv[2] || 8765, base = `http://localhost:${port}/`;
const AXE = new URL('./axe.min.js', import.meta.url).pathname;
const course = JSON.parse(fs.readFileSync(new URL('../content/course.json', import.meta.url)));
const routes = ['', 'review', 'search', 'glossary', 'sources', 'notes', 'colophon', 'settings'];
for (const m of course.modules) { routes.push(`m/${m.id}`, `m/${m.id}/quiz`, `m/${m.id}/cards`, `m/${m.id}/exercise`, `m/${m.id}/sheet`); for (const s of m.sections) routes.push(`m/${m.id}/${s.id}`); }
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const found = new Map(); let pages = 0;
for (const [w, h, scheme] of [[390, 844, 'light'], [1280, 800, 'dark']]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, isMobile: w < 600, hasTouch: w < 600, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(base, { waitUntil: 'load' }); await page.waitForTimeout(400);
  for (const r of routes) {
    await page.evaluate(x => { location.hash = '#/' + x; }, r); await page.waitForTimeout(250);
    const hgt = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < hgt; y += h) { await page.evaluate(v => scrollTo(0, v), y); await page.waitForTimeout(40); }
    await page.waitForTimeout(150);
    if (!(await page.evaluate(() => !!window.axe))) await page.addScriptTag({ path: AXE });
    const res = await page.evaluate(async () => {
      const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] });
      return r.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, n: v.nodes.length, sample: v.nodes[0]?.target?.join(' ') }));
    });
    pages++;
    for (const v of res) {
      const k = `${v.id} (${v.impact}) ${v.help}`;
      if (!found.has(k)) found.set(k, { count: 0, where: [] });
      const e = found.get(k); e.count += v.n; if (e.where.length < 4) e.where.push(`${w}/${scheme} #/${r} :: ${v.sample}`);
    }
  }
  await ctx.close();
}
await browser.close();
console.log(`${pages} page checks, ${found.size} distinct WCAG violation type(s)`);
for (const [k, e] of found) { console.log(`  FAIL ${k}: ${e.count} node(s)`); for (const x of e.where) console.log(`       ${x}`); }
process.exit(found.size ? 1 : 0);
