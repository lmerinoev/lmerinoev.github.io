// node _build/test-lab-brief.mjs   (pure-function hand checks, then a Playwright smoke test of the dev page)
import assert from 'node:assert/strict';
import { undetermined, checkDone, checkObjective, sentenceCount, assemble, FIELDS, PRESETS } from '../labs/brief.js';
const LAB = 'brief';
const full = (name) => Object.fromEntries(FIELDS.map(f => [f.key, { text: PRESETS[name].text[f.key], off: false }]));

// A full preset leaves zero open decisions and passes both checkers.
for (const name of ['issue7', 'subagent']) {
  assert.equal(undetermined(full(name)).length, 0);
  assert.ok(checkDone(PRESETS[name].text.done).ok);
  assert.ok(checkObjective(PRESETS[name].text.objective).ok);
  for (const f of FIELDS) assert.ok(PRESETS[name].without[f.key], `${name} has a consequence for ${f.key}`);
}
// Each removed field adds exactly its listed decisions, whether struck out or emptied.
const counts = { objective: 3, format: 2, tools: 2, boundaries: 3, done: 2 };
for (const f of FIELDS) {
  const struck = full('issue7'); struck[f.key].off = true;
  const empty = full('issue7'); empty[f.key].text = '   ';
  for (const b of [struck, empty]) {
    assert.deepEqual(undetermined(b).map(d => d.decision), f.decisions);
    assert.ok(undetermined(b).every(d => d.field === f.key));
    assert.equal(undetermined(b).length, counts[f.key]);
  }
}
const two = full('subagent'); two.boundaries.off = true; two.done.off = true;
assert.equal(undetermined(two).length, 3 + 2);
assert.equal(undetermined(Object.fromEntries(FIELDS.map(f => [f.key, { text: '', off: false }]))).length, 12);  // blank preset
assert.equal(undetermined({}).length, 12);

// checkDone: accepts a criterion a program can evaluate, rejects one it cannot.
const good = checkDone('python3 -m unittest discover -s tests exits 0 and docs/api.md mentions the 429 response');
assert.equal(good.ok, true); assert.deepEqual(good.found, ['command', 'file', 'number', 'test']);
assert.equal(checkDone('make sure it works well').ok, false);
assert.equal(checkDone('the feature is complete and robust').ok, false);
assert.equal(checkDone('').ok, false);
assert.deepEqual(checkDone('docs/api.md documents the limit').found, ['file']);
assert.deepEqual(checkDone('the suite is green').found, ['test']);

// Objective: at most two sentences. A dot inside a path is not a sentence end.
assert.equal(sentenceCount('Fix docs/api.md. Keep it short.'), 2);
assert.equal(checkObjective('One. Two. Three.').ok, false);
assert.equal(checkObjective('One. Two.').ok, true);

// assemble: Markdown with one heading per present field, in field order; struck and empty fields are omitted.
const md = assemble(full('issue7'));
assert.equal((md.match(/^## /gm) || []).length, 5);
assert.ok(md.startsWith('## Objective\nAdd per-client rate limiting'));
assert.ok(md.indexOf('## Boundaries') < md.indexOf('## Done when'));
const cut = full('issue7'); cut.format.off = true;
assert.ok(!assemble(cut).includes('## Output format')); assert.equal((assemble(cut).match(/^## /gm) || []).length, 4);
assert.equal(assemble({}).trim(), '');
console.log('ok  brief: pure functions');

const PROPS = [{ preset: 'issue7' }, { preset: 'subagent' }, { preset: 'blank' }, {}];
async function interact(page, props, tag) {
  const count = async () => +(await page.textContent('[data-out="count"] [data-value]'));
  const start = props.preset === 'blank' ? 12 : 0;
  assert.equal(await count(), start, tag + ': opening count');
  if (props.preset === 'blank') {
    await page.fill('[data-text="done"]', 'make sure it works well');
    assert.equal(await count(), 10);
    assert.match(await page.textContent('[data-check="done"]'), /Not checkable/);
    await page.fill('[data-text="done"]', 'python3 -m unittest discover -s tests exits 0');
    assert.match(await page.textContent('[data-check="done"]'), /Checkable/);
    return;
  }
  await page.focus('[data-off="boundaries"]'); await page.keyboard.press('Space');
  assert.equal(await count(), 3, tag + ': striking boundaries leaves three decisions');
  const without = await page.textContent('[data-out="without"]');
  assert.match(without, props.preset === 'subagent' ? /docs worker edits shortlink\/api\.py/ : /edits it until the suite passes/);
  assert.ok(!(await page.textContent('[data-out="md"]')).includes('## Boundaries'));
  assert.match(await page.textContent('.lk-status'), /3 decisions left/);
  await page.click('[data-act="copy"]');
  await page.waitForFunction(() => /Copied|Selected/.test(document.querySelector('.lk-status').textContent), null, { timeout: 3000 });
}

// ---- browser smoke test: dev page at two sizes, both themes
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const PORT = process.env.LAB_PORT || '8774';
const ROOT = new URL('..', import.meta.url).pathname;
const base = `http://localhost:${PORT}/labs/_dev.html`;
let server = null;
const up = async () => { try { return (await fetch(base)).ok; } catch { return false; } };
if (!(await up())) {
  server = spawn('python3', ['-m', 'http.server', PORT, '--directory', ROOT], { stdio: 'ignore' });
  for (let i = 0; i < 40 && !(await up()); i++) await new Promise(r => setTimeout(r, 100));
}
const { chromium } = createRequire('/opt/npm-tools/node_modules/')('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }).catch(() => chromium.launch({ args: ['--no-sandbox'] }));
try {
  for (const [w, h] of [[360, 740], [1280, 800], [320, 640]]) for (const theme of ['light', 'dark']) for (const props of PROPS) {
    const c = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: theme, reducedMotion: 'reduce' });
    const page = await c.newPage(); const errs = [];
    page.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    page.on('response', r => { if (r.status() >= 400 && /\/labs\//.test(r.url())) errs.push(r.status() + ' ' + r.url()); });
    await page.goto(`${base}?lab=${LAB}&predict=&theme=${theme}&props=${encodeURIComponent(JSON.stringify(props))}`, { waitUntil: 'load' });
    await page.waitForSelector(`.lab-body.lab-${LAB} .lk-status`);
    const tag = `${LAB} ${w}px ${theme} ${JSON.stringify(props)}`;
    await interact(page, props, tag);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.equal(over, 0, tag + ': horizontal overflow ' + over);
    const wide = await page.evaluate(() => { const b = document.querySelector('.lab-body'); return [...b.querySelectorAll('*')].filter(e => !e.closest('.lk-scroll') && e.getBoundingClientRect().right > b.getBoundingClientRect().right + 1).length; });
    assert.equal(wide, 0, tag + ': elements wider than the lab body');
    assert.deepEqual(errs, [], tag + ': console errors');
    await c.close();
  }
  console.log(`ok  ${LAB}: browser smoke at 360, 1280 and 320 px, light and dark`);
} finally { await browser.close(); if (server) server.kill(); }
