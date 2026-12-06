import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire('/opt/npm-tools/');
const puppeteer = require('puppeteer-core');
const ROOT = path.resolve(import.meta.dirname, '../..');
const SHOTS = process.env.SHOTS || '/tmp/shots';
fs.mkdirSync(SHOTS, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': mime[path.extname(p)] || 'text/plain', 'Cache-Control': 'no-store' }); res.end(fs.readFileSync(p));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const mock = fs.readFileSync(path.join(ROOT, 'tests/browser/chrome-mock.js'), 'utf8');
const exe = fs.readdirSync('/opt/pw-browsers').filter((d) => d.startsWith('chromium_headless_shell')).map((d) => `/opt/pw-browsers/${d}/chrome-headless-shell-linux64/chrome-headless-shell`)[0];
const browser = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
let failed = 0;
const errors = [];
async function newPage(init) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1360, height: 900 });
  await page.evaluateOnNewDocument((i) => { window.__MOCK_INIT = i; }, init || {});
  await page.evaluateOnNewDocument(mock);
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  return page;
}
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + extra}`); if (!ok) failed++; };

// ---- 1. logic tests against real IndexedDB ----
let page = await newPage();
await page.goto(`${base}/tests/browser/harness.html`);
await page.waitForFunction('window.harnessReady');
const results = await page.evaluate(() => window.runAll());
for (const r of results) check(r.name, r.ok, r.err);

// ---- 2. seed + persistence across page reload ----
const seeded = await page.evaluate(() => window.seed());
check(`seeded ${seeded.total} plays`, seeded.total > 5000);
await page.reload(); await page.waitForFunction('window.harnessReady');
check('data persists after page reload', (await page.evaluate(() => window.countNow())) === seeded.total);
await page.close();

// ---- 3. dashboard smoke test on seeded data ----
const init = { local: { settings: { webTracking: true }, webState: { at: Date.now(), nowPlaying: { name: 'Track A0', artists: ['Aurora Vale'] } } } };
page = await newPage(init);
await page.goto(`${base}/dashboard/dashboard.html#overview`);
await page.waitForSelector('.hero .rank-row');
const top = await page.$$eval('.hero .rank-row', (rows) => rows.map((r) => ({ name: r.querySelector('.title').textContent, plays: Number(r.querySelector('.plays').childNodes[0].textContent.replace(/,/g, '')) })));
check('overview shows 5 ranked songs', top.length === 5);
check('top 5 matches independent count', JSON.stringify(top.map((t) => t.plays)) === JSON.stringify(seeded.top.map((t) => t.plays)) && top[0].name === seeded.top[0].name, JSON.stringify({ top, exp: seeded.top }));
check('overview has stat cards + chart', (await page.$$eval('.grid .stat', (e) => e.length)) >= 8 && !!(await page.$('svg.chart')));
check('status pill shows live tracking', /Tracking/.test(await page.$eval('#status', (e) => e.textContent)));
await page.screenshot({ path: `${SHOTS}/1-overview.png` });
await page.click('.hero .title'); await page.waitForSelector('#modal:not([hidden]) .detail-head');
check('track detail opens', /Open in Spotify/.test(await page.$eval('#modalBody', (e) => e.textContent)));
await page.screenshot({ path: `${SHOTS}/2-detail.png` });
await page.keyboard.press('Escape');
for (const [hash, sel, shot] of [['rankings', 'table tbody tr', '3-rankings'], ['stats', '.section h2', '4-stats'], ['history', 'table tbody tr', '5-history'], ['data', '#doImport', '7-data']]) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForSelector(sel);
  await new Promise((r) => setTimeout(r, 150));
  await page.screenshot({ path: `${SHOTS}/${shot}.png`, fullPage: hash === 'stats' });
  check(`page renders: ${hash}`, true);
}
// interactions
await page.evaluate(() => { location.hash = 'rankings'; }); await page.waitForSelector('table tbody tr');
await page.click('[data-kind="artists"]'); await page.waitForFunction(() => document.querySelector('table tbody tr a[data-artist]'));
check('rankings: artists tab', true);
await page.evaluate(() => { location.hash = 'history'; }); await page.waitForSelector('#q');
await page.type('#q', 'Track A0'); await new Promise((r) => setTimeout(r, 200));
const hrows = await page.$$eval('#view table tbody tr', (r) => r.length);
const label = await page.$eval('.toolbar .muted', (e) => e.textContent);
const titles = await page.$$eval('#view table tbody tr td:nth-child(2)', (r) => [...new Set(r.map((x) => x.textContent))]);
check('history search filters results', hrows > 0 && hrows <= 100 && titles.length === 1 && titles[0] === 'Track A0' && /plays/.test(label), `${hrows} ${label} ${titles}`);
check('no console/page errors in dashboard', errors.length === 0, errors.join(' | '));
await page.close();

// ---- 4. popup + options + empty state ----
errors.length = 0;
page = await newPage(init);
await page.goto(`${base}/popup/popup.html`);
await page.waitForSelector('#top .rank-row');
check('popup shows top 5 + totals', (await page.$$eval('#top .rank-row', (e) => e.length)) === 5 && /\d/.test(await page.$eval('#plays', (e) => e.textContent)));
await page.screenshot({ path: `${SHOTS}/8-popup.png` });
await page.goto(`${base}/options/options.html`);
await page.waitForSelector('#web');
await page.click('#web'); await page.click('#save'); await page.waitForFunction(() => document.querySelector('#msg').textContent === 'Saved.');
check('options toggle saves', (await page.evaluate(() => chrome.storage.local.data.settings.webTracking)) === false);
await page.screenshot({ path: `${SHOTS}/9-options.png` });
check('no console/page errors in popup/options', errors.length === 0, errors.join(' | '));
await page.close();
await browser.close(); server.close();
console.log(failed ? `\n${failed} FAILED` : '\nALL BROWSER TESTS PASSED');
process.exit(failed ? 1 : 0);
