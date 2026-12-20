/**
 * Test de fumée sur le build de production (dist/) servi par vite preview.
 * Lancement : bun run build && node tests/smoke-prod.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures', 'track-a-128bpm.wav');
const exe = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

const server = await preview({
  root: ROOT,
  logLevel: 'error',
  preview: { host: '127.0.0.1', port: 4188, strictPort: true },
});
const baseUrl = server.resolvedUrls.local[0] ?? 'http://127.0.0.1:4188/';
const browser = await chromium.launch({
  executablePath: exe,
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});
const errors = [];
let ok = false;
try {
  const page = await browser.newPage({ viewport: { width: 1480, height: 1000 } });
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('CONSOLE: ' + m.text());
  });
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.topbar');
  await page.locator('input[type=file]').first().setInputFiles([FIX]);
  await page.waitForFunction(
    () => {
      const rows = document.querySelectorAll('.queue-row');
      return rows.length === 1 && !!document.querySelector('.queue-row .load-a:not([disabled])');
    },
    null,
    { timeout: 60000 },
  );
  await page.locator('.queue-row .load-a').click();
  await page.waitForFunction(() => !!document.querySelector('.deck-A .transport-btn.play:not([disabled])'), null, { timeout: 30000 });
  await page.waitForFunction(() => !document.querySelector('.deck-A .wave-empty'), null, { timeout: 15000 });
  await page.waitForFunction(() => !!document.querySelector('.audio-status.on'), null, { timeout: 15000 }).catch(() => {});
  await page.locator('.deck-A .transport-btn.play').click();
  await page.waitForTimeout(1300);
  const state = await page.evaluate(() => ({
    elapsed: document.querySelector('.deck-A .time-value.elapsed')?.textContent ?? '',
    playing: !!document.querySelector('.deck-A .jog.playing'),
    audioOn: !!document.querySelector('.audio-status.on'),
    banner: !!document.querySelector('.engine-banner'),
    title: document.title,
  }));
  await page.locator('.guide-top').click();
  await page.waitForSelector('.tutorial-panel', { timeout: 5000 });
  const guide = await page.evaluate(() => ({
    modes: document.querySelectorAll('.tutorial-mode').length,
    warning: document.querySelector('.tutorial-warning')?.textContent ?? '',
    hiddenBefore: false,
  }));
  ok =
    state.playing &&
    state.audioOn &&
    !state.banner &&
    state.elapsed !== '00:00.0' &&
    guide.modes === 3 &&
    guide.warning.includes('thème vocal') &&
    errors.length === 0;
  console.log('Prod state:', JSON.stringify({ ...state, guideModes: guide.modes }));
  console.log(ok ? 'OK  build de production fonctionnel (worklets chargés, lecture en cours)' : 'FAIL build de production');
  if (errors.length) console.log(errors.join('\n'));
} catch (e) {
  console.error('FAIL smoke prod:', e);
} finally {
  await browser.close();
  await server.close();
}
process.exit(ok ? 0 : 1);
