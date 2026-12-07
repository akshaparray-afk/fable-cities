// Headless screenshot check: node scripts/shot.mjs [url] [outdir]
// Loads the dashboard, waits for data + 3D, saves desktop and phone captures
// and prints console errors. Needs Playwright with a Chromium build.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

// Resolve Playwright from the project or, failing that, a global install.
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright'); }
const { chromium } = pw;

const url = process.argv[2] || 'http://127.0.0.1:5191/';
const out = process.argv[3] || 'shots';
const mock = process.argv.includes('--mock');
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const allRuns = [
  { name: 'desktop', viewport: { width: 1440, height: 900 }, full: true },
  { name: 'tablet', viewport: { width: 760, height: 1000 }, full: true },
  { name: 'phone', viewport: { width: 390, height: 844 }, full: true, mobile: true },
];
const runs = mock ? allRuns.slice(0, 1).map((r) => ({ ...r, name: 'mock-' + r.name })) : allRuns;
const mocks = mock ? await import('./mock.mjs') : null;
for (const r of runs) {
  const ctx = await browser.newContext({ viewport: r.viewport, deviceScaleFactor: 1, isMobile: !!r.mobile, hasTouch: !!r.mobile });
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
  if (mocks) await mocks.install(page);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__tideline?.ready, null, { timeout: 60000 });
  await page.waitForTimeout(r.name.endsWith('desktop') ? 6000 : 3000);
  if (mocks) console.log('status:', await page.evaluate(() => JSON.stringify(window.__tideline.state.status)));
  await page.screenshot({ path: `${out}/${r.name}-top.png` });
  if (r.full) await page.screenshot({ path: `${out}/${r.name}-full.png`, fullPage: true });
  if (r.name.endsWith('desktop')) {
    // Scrub to the next local midday and capture the detail panels in daylight.
    await page.evaluate(() => {
      const el = document.getElementById('time');
      const d = new Date(); const h = (12 - ((d.getUTCHours() - 5 + 24) % 24) + 24) % 24 || 24;
      el.value = String(h); el.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('detail').scrollIntoView();
    });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${out}/${r.name}-detail-day.png` });
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  console.log(`[${r.name}] horizontal overflow: ${overflow}px`);
  const uniq = [...new Set(logs)].filter((l) => !/ERR_|Failed to load resource|net::|tideline\]/.test(l));
  console.log(`[${r.name}] console issues (${uniq.length}):\n  ` + uniq.slice(0, 20).join('\n  '));
  await ctx.close();
}
await browser.close();
