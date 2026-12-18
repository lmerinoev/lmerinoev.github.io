// Smoke test of the built course. Usage: node test-app.mjs [port]
// Needs a static server on the agents/ directory: python3 -m http.server 8765 --directory ..
import { createRequire } from 'module';
import fs from 'node:fs';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const port = process.argv[2] || 8765, base = `http://localhost:${port}/`;
const course = JSON.parse(fs.readFileSync(new URL('../content/course.json', import.meta.url)));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const fails = []; let pages = 0, labs = 0;
async function run(width, height, scheme, routes) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, isMobile: width < 600, hasTouch: width < 600 });
  const page = await ctx.newPage(); let where = '';
  page.on('pageerror', e => fails.push(`${where}: pageerror ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') fails.push(`${where}: console ${m.text()}`); });
  page.on('requestfailed', r => { if (r.url().startsWith(base)) fails.push(`${where}: request failed ${r.url()}`); });
  page.on('response', r => { if (r.url().startsWith(base) && r.status() >= 400) fails.push(`${where}: ${r.status()} ${r.url()}`); });
  await page.goto(base, { waitUntil: 'load' }); await page.waitForTimeout(500);
  for (const r of routes) {
    where = `${width}/${scheme} #/${r}`;
    await page.evaluate(h => { location.hash = '#/' + h; }, r); await page.waitForTimeout(250);
    // scroll through so lazy labs mount
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < h; y += height) { await page.evaluate(yy => window.scrollTo(0, yy), y); await page.waitForTimeout(60); }
    await page.waitForTimeout(200);
    const info = await page.evaluate(() => ({
      over: document.documentElement.scrollWidth - window.innerWidth,
      h1: !!document.querySelector('h1'),
      text: document.body.innerText.length,
      labs: [...document.querySelectorAll('.lab')].map(l => ({ name: l.dataset.lab, ok: l.querySelector('button, input, svg') !== null, txt: l.innerText.slice(0, 60) })),
    }));
    pages++;
    if (info.over > 0) fails.push(`${where}: horizontal overflow ${info.over}px`);
    if (!info.h1 || info.text < 80) fails.push(`${where}: page looks empty`);
    for (const l of info.labs) { labs++; if (!l.ok || /not available/i.test(l.txt)) fails.push(`${where}: lab ${l.name} did not mount (${l.txt})`); }
  }
  await ctx.close();
}
const all = ['', 'review', 'search', 'glossary', 'sources', 'notes', 'colophon', 'settings'];
for (const m of course.modules) { all.push(`m/${m.id}`); for (const s of m.sections) all.push(`m/${m.id}/${s.id}`); for (const p of ['quiz', 'cards', 'exercise', 'sheet']) all.push(`m/${m.id}/${p}`); }
await run(390, 844, 'light', all);
await run(1280, 800, 'dark', all);
await run(320, 640, 'dark', all.filter(r => /^m\/m(00|07|12|14)\//.test(r)));
// offline: service worker caches the course
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const page = await ctx.newPage();
  await page.goto(base, { waitUntil: 'load' });
  await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; await new Promise(res => setTimeout(res, 4000)); return !!r; });
  await ctx.setOffline(true);
  await page.reload({ waitUntil: 'load' }).catch(e => fails.push('offline reload: ' + e.message));
  await page.evaluate(() => { location.hash = '#/m/m12/' + ''; }); await page.waitForTimeout(400);
  const t1 = await page.evaluate(() => document.body.innerText.length);
  await page.evaluate(id => { location.hash = '#/m/m09/' + id; }, course.modules[9].sections[2].id); await page.waitForTimeout(600);
  const t2 = await page.evaluate(() => document.body.innerText.length);
  if (t1 < 200 || t2 < 800) fails.push(`offline: content missing (${t1}, ${t2})`);
  await ctx.close();
}
await browser.close();
console.log(`${pages} page views, ${labs} lab mounts checked, ${fails.length} failure(s)`);
for (const f of [...new Set(fails)].slice(0, 60)) console.log('  FAIL ' + f);
process.exit(fails.length ? 1 : 0);
