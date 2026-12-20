/**
 * Test d'intégration navigateur (Chrome headless via playwright-core).
 * Lancement : node tests/e2e.mjs
 * Vérifie les fonctionnalités réelles (audio inclus) et produit des captures d'écran.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures');
const SHOTS = path.join(__dirname, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];
const executablePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!executablePath) {
  console.error('Aucun navigateur Chromium trouvé.');
  process.exit(1);
}

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) {
    passed++;
    console.log(`  OK   ${name}${detail ? ' — ' + detail : ''}`);
  } else {
    failed++;
    console.log(`  FAIL ${name}${detail ? ' — ' + detail : ''}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = await createServer({
  root: ROOT,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 5199, strictPort: true },
});
await server.listen();
const URL = 'http://127.0.0.1:5199/';

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', '--disable-background-timer-throttling'],
});

const errors = [];

async function attachErrorListeners(page, label) {
  page.on('pageerror', (e) => errors.push(`[${label}] PAGEERROR: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`[${label}] CONSOLE: ${msg.text()}`);
  });
}

async function newPage(viewport, isMobile = false, label = 'desktop') {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: isMobile ? 2 : 1,
    isMobile,
    hasTouch: isMobile,
  });
  const page = await context.newPage();
  await attachErrorListeners(page, label);
  return { context, page };
}

async function getDeck(page, id) {
  return page.evaluate((deckId) => {
    const s = window.__mixage.store.getState();
    const d = s.decks[deckId];
    let pos = 0;
    let dur = 0;
    let loaded = false;
    try {
      const e = window.__mixage.getEngine();
      if (e.isInitialized()) {
        const c = e.deck(deckId);
        loaded = c.isLoaded();
        pos = c.getPosition();
        dur = c.duration;
      }
    } catch {
      /* ignore */
    }
    return {
      trackId: d.trackId,
      loading: d.loading,
      playing: d.playing,
      rate: d.rate,
      pitchPos: d.pitchPos,
      pitchRange: d.pitchRange,
      masterTempo: d.masterTempo,
      sync: d.sync,
      quantize: d.quantize,
      jogMode: d.jogMode,
      cuePoint: d.cuePoint,
      loop: d.loop,
      lastLoop: d.lastLoop,
      loopIn: d.loopIn,
      hotCues: d.hotCues,
      eq: d.eq,
      kills: d.kills,
      filter: d.filter,
      gain: d.gain,
      volume: d.volume,
      cueOn: d.cueOn,
      effectiveBpm: d.effectiveBpm,
      autoTune: d.autoTune,
      fxEnabled: Object.fromEntries(Object.entries(d.fx).map(([k, v]) => [k, v.enabled])),
      autoTuneInfo: window.__mixage.getEngine().isInitialized()
        ? window.__mixage.getEngine().deck(deckId).getAutoTuneInfo()
        : null,
      pos,
      dur,
      loaded,
    };
  }, id);
}

async function measureLevels(page, deckId, ms = 500) {
  return page.evaluate(
    ({ id, duration }) =>
      new Promise((resolve) => {
        const e = window.__mixage.getEngine();
        let sum = 0;
        let n = 0;
        let maxPeak = 0;
        const t0 = performance.now();
        const tick = () => {
          const lv = id === null ? e.getMasterLevels() : e.getDeckLevels(id);
          const p = Math.max(lv.peakL, lv.peakR);
          if (p > maxPeak) maxPeak = p;
          sum += (lv.rmsL + lv.rmsR) / 2;
          n++;
          if (performance.now() - t0 < duration) setTimeout(tick, 16);
          else resolve({ meanRms: sum / Math.max(1, n), maxPeak });
        };
        tick();
      }),
    { id: deckId, duration: ms },
  );
}

async function avgMasterRms(page, ms = 400) {
  return (await measureLevels(page, null, ms)).meanRms;
}

async function waitDeckLoaded(page, deck, name) {
  await page.waitForFunction(
    ({ deckId, trackName }) => {
      const s = window.__mixage.store.getState();
      const t = s.tracks.find((x) => x.name === trackName);
      const e = window.__mixage.getEngine();
      return (
        !!t &&
        s.decks[deckId].trackId === t.id &&
        !s.decks[deckId].loading &&
        e.isInitialized() &&
        e.deck(deckId).isLoaded()
      );
    },
    { deckId: deck, trackName: name },
    { timeout: 30000 },
  );
}

try {
  console.log('\n=== DESKTOP ===');
  const { context: desktopCtx, page } = await newPage({ width: 1480, height: 1000 }, false, 'desktop');
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.topbar');
  await page.waitForFunction(() => !!window.__mixage);

  const initialLayout = await page.evaluate(() => ({
    decks: document.querySelectorAll('.deck').length,
    mixer: document.querySelectorAll('.mixer').length,
    dock: !!document.querySelector('.dock'),
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    title: document.title,
  }));
  check('interface desktop : 2 decks + mixer + dock', initialLayout.decks === 2 && initialLayout.mixer === 1 && initialLayout.dock);
  check('pas de débordement horizontal (desktop)', initialLayout.overflow <= 1, `overflow=${initialLayout.overflow}`);
  await page.screenshot({ path: path.join(SHOTS, 'desktop-initial.png'), fullPage: false });

  // --- Import ---
  await page.locator('input[type=file]').first().setInputFiles([
    path.join(FIX, 'track-a-128bpm.wav'),
    path.join(FIX, 'track-b-132bpm.wav'),
    path.join(FIX, 'track-c-autotune.wav'),
  ]);
  await page.waitForFunction(
    () => {
      const s = window.__mixage.store.getState();
      return s.tracks.length === 3 && s.tracks.every((t) => t.status !== 'analyzing');
    },
    null,
    { timeout: 90000 },
  );
  const tracks = await page.evaluate(() =>
    window.__mixage.store.getState().tracks.map((t) => ({
      name: t.name,
      status: t.status,
      duration: t.duration,
      bpm: t.bpm,
      detectedBpm: t.detectedBpm,
      conf: t.bpmConfidence,
      firstBeat: t.firstBeat,
      key: t.musicalKey,
      peaks: t.peaks ? t.peaks.length : 0,
    })),
  );
  console.log('  Infos pistes :', JSON.stringify(tracks));
  check('import : 3 morceaux analysés', tracks.length === 3 && tracks.every((t) => t.status === 'ready'));
  check('import : durées décodées', tracks.every((t) => t.duration >= 13.5 && t.duration <= 24.5));
  check('import : waveforms calculées', tracks.every((t) => t.peaks === 4096));
  const ta = tracks.find((t) => t.name.includes('track-a'));
  const tb = tracks.find((t) => t.name.includes('track-b'));
  const tc = tracks.find((t) => t.name.includes('track-c'));
  check('BPM détecté piste A ≈ 128', Math.abs(ta.bpm - 128) < 2, `bpm=${ta.bpm} conf=${ta.conf.toFixed(2)}`);
  check('BPM détecté piste B ≈ 132', Math.abs(tb.bpm - 132) < 2, `bpm=${tb.bpm} conf=${tb.conf.toFixed(2)}`);
  check('BPM détecté piste C ≈ 125', Math.abs(tc.bpm - 125) < 2, `bpm=${tc.bpm} conf=${tc.conf.toFixed(2)}`);
  check('tonalité détectée (non vide)', tracks.every((t) => t.key && t.key !== '—'));

  // --- Prévisualisation avant chargement ---
  await page.locator('.queue-row').first().locator('.preview-btn').click();
  await page.waitForSelector('.preview-bar');
  await page
    .waitForFunction(
      () => {
        const a = document.querySelector('.track-queue audio');
        return !!a && !a.paused && a.currentTime > 0.2;
      },
      null,
      { timeout: 6000 },
    )
    .catch(() => {});
  await sleep(150);
  const previewState = await page.evaluate(() => {
    const a = document.querySelector('.track-queue audio');
    return { paused: a ? a.paused : null, bar: !!document.querySelector('.preview-bar'), time: a ? a.currentTime : 0 };
  });
  check('aperçu : lecture réelle avant chargement', previewState.bar && previewState.paused === false && previewState.time > 0.1, JSON.stringify(previewState));
  await page.locator('.preview-bar .icon-btn').last().click();
  await sleep(200);
  check('aperçu : fermeture et libération', await page.evaluate(() => !document.querySelector('.preview-bar')));

  // --- Réorganisation de la file par glisser-déposer ---
  const orderBefore = await page.evaluate(() => window.__mixage.store.getState().tracks.map((t) => t.name));
  const rowA = page.locator('.queue-row', { hasText: 'track-a-128bpm.wav' });
  const rowB = page.locator('.queue-row', { hasText: 'track-b-132bpm.wav' });
  const boxA = await rowA.boundingBox();
  const handleB = await rowB.locator('.drag-handle').boundingBox();
  if (boxA && handleB) {
    await page.mouse.move(handleB.x + handleB.width / 2, handleB.y + handleB.height / 2);
    await page.mouse.down();
    await sleep(60);
    await page.mouse.move(boxA.x + boxA.width / 2, boxA.y + boxA.height / 2, { steps: 8 });
    await sleep(120);
    await page.mouse.up();
    await sleep(150);
  }
  const orderAfter = await page.evaluate(() => window.__mixage.store.getState().tracks.map((t) => t.name));
  check(
    'file : réorganisation par glisser-déposer',
    orderBefore[0].includes('track-a') && orderAfter[0].includes('track-b') && orderAfter[1].includes('track-a'),
    orderAfter.join(' → '),
  );

  // --- Chargement sur les decks ---
  await page.locator('.queue-row', { hasText: 'track-a-128bpm.wav' }).locator('.load-a').click();
  await waitDeckLoaded(page, 'A', 'track-a-128bpm.wav');
  await page.locator('.queue-row', { hasText: 'track-c-autotune.wav' }).locator('.load-b').click();
  await waitDeckLoaded(page, 'B', 'track-c-autotune.wav');
  const dA0 = await getDeck(page, 'A');
  const dB0 = await getDeck(page, 'B');
  check('deux morceaux chargés simultanément (A et B)', dA0.loaded && dB0.loaded && dA0.trackId !== dB0.trackId);
  check('BPM effectif affiché sur A', dA0.effectiveBpm != null && Math.abs(dA0.effectiveBpm - ta.bpm) < 0.01, `${dA0.effectiveBpm}`);

  const ctxState = await page.evaluate(() => window.__mixage.getEngine().contextState());
  check('contexte audio actif (running)', ctxState === 'running', ctxState);

  // --- Lecture deck A ---
  await page.locator('.deck-A .transport-btn.play').click();
  await sleep(600);
  const lvA = await measureLevels(page, 'A', 700);
  const lvM = await measureLevels(page, null, 700);
  const dA1 = await getDeck(page, 'A');
  check('PLAY : lecture en cours', dA1.playing && dA1.pos > 0.35, `pos=${dA1.pos.toFixed(2)}`);
  check('niveau audio réel sur le deck A', lvA.maxPeak > 0.05, `maxPeak=${lvA.maxPeak.toFixed(3)} rms=${lvA.meanRms.toFixed(3)}`);
  check('niveau audio réel en sortie master', lvM.maxPeak > 0.03, `maxPeak=${lvM.maxPeak.toFixed(3)} rms=${lvM.meanRms.toFixed(3)}`);
  const uiPlaying = await page.evaluate(() => ({
    elapsed: document.querySelector('.deck-A .time-value.elapsed')?.textContent ?? '',
    remain: document.querySelector('.deck-A .time-value.remain')?.textContent ?? '',
    total: document.querySelector('.deck-A .time-value.total')?.textContent ?? '',
    bar: document.querySelector('.deck-A .beat-counter')?.textContent ?? '',
    jogPlaying: !!document.querySelector('.deck-A .jog.playing'),
  }));
  check('affichage temps écoulé / restant / total', /^00:0[0-9]\.[0-9]$/.test(uiPlaying.elapsed) && uiPlaying.remain.startsWith('-00:') && uiPlaying.total.includes(':'), JSON.stringify(uiPlaying));
  check('compteur de mesures actif', /BAR \d+/.test(uiPlaying.bar), uiPlaying.bar);
  check('jog wheel en état lecture', uiPlaying.jogPlaying);

  // --- Crossfader (glisser souris réel + bouton CUT) ---
  await page.locator('.deck-A .transport-btn.play').click(); // pause A
  await page.locator('.deck-B .transport-btn.play').click(); // play B
  await sleep(500);
  const xfBox = await page.locator('.crossfader-fader').boundingBox();
  if (xfBox) {
    await page.mouse.move(xfBox.x + xfBox.width / 2, xfBox.y + xfBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(xfBox.x + 2, xfBox.y + xfBox.height / 2, { steps: 8 });
    await page.mouse.up();
  }
  await sleep(120);
  const xfLeft = await page.evaluate(() => window.__mixage.store.getState().master.crossfader);
  check('crossfader : glissement souris vers la gauche', xfLeft <= 0.04, `xf=${xfLeft.toFixed(3)}`);
  await sleep(450);
  const mXf0 = await measureLevels(page, null, 600);
  await page.locator('.cut-btn.cut-b').click();
  await sleep(120);
  const xfRight = await page.evaluate(() => window.__mixage.store.getState().master.crossfader);
  check('crossfader : bouton CUT B', xfRight >= 0.99, `xf=${xfRight}`);
  await sleep(450);
  const mXf1 = await measureLevels(page, null, 600);
  check('crossfader à gauche : deck B coupé du master', mXf0.maxPeak < 0.01, `maxPeak=${mXf0.maxPeak.toFixed(4)}`);
  check('crossfader à droite : deck B audible', mXf1.maxPeak > 0.05, `maxPeak=${mXf1.maxPeak.toFixed(3)}`);
  await page.evaluate(() => window.__mixage.store.getState().setCrossfader(0.5));

  // --- Bouton KILL (UI) ---
  await page.locator('.deck-B .kill-btn').first().click();
  await sleep(120);
  const killUi = await page.evaluate(() => window.__mixage.store.getState().decks.B.kills.high);
  check('bouton KILL (UI) : coupe la bande HIGH', killUi === true);
  await page.locator('.deck-B .kill-btn').first().click();
  await sleep(120);

  // --- EQ kills ---
  for (const band of ['high', 'mid', 'low']) {
    await page.evaluate((b) => window.__mixage.store.getState().toggleKill('B', b), band);
  }
  await sleep(400);
  const mKill = await measureLevels(page, null, 500);
  check('kills HIGH+MID+LOW : silence réel', mKill.maxPeak < 0.01, `maxPeak=${mKill.maxPeak.toFixed(4)}`);
  for (const band of ['high', 'mid', 'low']) {
    await page.evaluate((b) => window.__mixage.store.getState().toggleKill('B', b), band);
  }
  await sleep(400);
  const mUnkill = await measureLevels(page, null, 500);
  check('kills désactivés : le son revient', mUnkill.maxPeak > 0.05, `maxPeak=${mUnkill.maxPeak.toFixed(3)}`);

  // --- Filtre (passe-haut sur tonalité 430 Hz + hats) ---
  const beforeFilter = await avgMasterRms(page, 600);
  await page.evaluate(() => window.__mixage.store.getState().setFilter('B', 1));
  await sleep(350);
  const afterFilter = await avgMasterRms(page, 600);
  await page.evaluate(() => window.__mixage.store.getState().setFilter('B', 0));
  check('filtre passe-haut : baisse réelle du niveau', afterFilter < beforeFilter * 0.75, `${beforeFilter.toFixed(4)} → ${afterFilter.toFixed(4)}`);
  await sleep(300);

  // --- Fader de voie ---
  await page.evaluate(() => window.__mixage.store.getState().setDeckVolume('B', 0));
  await sleep(350);
  const vZero = await measureLevels(page, null, 500);
  check('fader de voie à 0 : silence', vZero.maxPeak < 0.01, `maxPeak=${vZero.maxPeak.toFixed(4)}`);
  await page.evaluate(() => window.__mixage.store.getState().setDeckVolume('B', 0.85));
  await sleep(400);

  // --- Auto-Tune sur le deck B (tonalité 430 Hz → A4 = 440 Hz) ---
  await page.evaluate(() => window.__mixage.store.getState().setAutoTune('B', { enabled: true, key: 9, scale: 'major', strength: 1, speed: 1 }));
  await sleep(2200);
  let atInfo = null;
  for (let i = 0; i < 20; i++) {
    atInfo = (await getDeck(page, 'B')).autoTuneInfo;
    if (
      atInfo &&
      atInfo.enabled &&
      atInfo.confidence > 0.8 &&
      Math.abs(atInfo.f0 - 430) < 5 &&
      Math.abs(atInfo.cents) > 25
    ) {
      break;
    }
    await sleep(250);
  }
  console.log('  AutoTune info :', JSON.stringify(atInfo));
  check('Auto-Tune : détection de hauteur en temps réel (~430 Hz)', atInfo && Math.abs(atInfo.f0 - 430) < 12 && atInfo.confidence > 0.5, `f0=${atInfo?.f0?.toFixed(1)} conf=${atInfo?.confidence?.toFixed(2)}`);
  check('Auto-Tune : note cible A4 (La majeur)', atInfo && atInfo.targetMidi === 69, `targetMidi=${atInfo?.targetMidi}`);
  check('Auto-Tune : correction calculée (> 20 cents)', atInfo && Math.abs(atInfo.cents) > 20, `cents=${atInfo?.cents?.toFixed(1)}`);
  const rmsAT = await avgMasterRms(page, 450);
  check('Auto-Tune : audio toujours présent', rmsAT > 0.02, `rms=${rmsAT.toFixed(4)}`);
  await page.evaluate(() => window.__mixage.store.getState().setAutoTune('B', { enabled: false }));

  // --- SYNC ---
  await page.evaluate(() => window.__mixage.store.getState().toggleSync('B'));
  await sleep(250);
  const dSync = await getDeck(page, 'B');
  const dAForSync = await getDeck(page, 'A');
  check('SYNC : tempo du deck B aligné sur A', dSync.sync && dSync.effectiveBpm != null && dAForSync.effectiveBpm != null && Math.abs(dSync.effectiveBpm - dAForSync.effectiveBpm) < 0.05, `B=${dSync.effectiveBpm?.toFixed(2)} A=${dAForSync.effectiveBpm?.toFixed(2)}`);
  check('SYNC : pitch recalculé', Math.abs(dSync.rate - dAForSync.effectiveBpm / tb.bpm) < 0.005 || Math.abs(dSync.rate - dAForSync.effectiveBpm / tc.bpm) < 0.005, `rate=${dSync.rate.toFixed(4)}`);
  await page.evaluate(() => window.__mixage.store.getState().toggleSync('B'));

  // --- Pitch / tempo (deck A) ---
  await page.evaluate(() => window.__mixage.store.getState().pauseDeck('B'));
  await page.evaluate(() => window.__mixage.store.getState().setCrossfader(0));
  await page.evaluate(() => window.__mixage.store.getState().seekDeck('A', 0.3));
  await page.locator('.deck-A .transport-btn.play').click();
  await sleep(500);
  const p1 = (await getDeck(page, 'A')).pos;
  await sleep(1000);
  const p2 = (await getDeck(page, 'A')).pos;
  const adv1 = p2 - p1;
  await page.evaluate(() => {
    const s = window.__mixage.store.getState();
    s.setPitchRange('A', 16);
    s.setPitchPos('A', 0.5);
  });
  await sleep(300);
  const dPitch = await getDeck(page, 'A');
  const baseBpmA = dPitch.effectiveBpm ?? 0;
  const p3 = dPitch.pos;
  await sleep(1000);
  const p4 = (await getDeck(page, 'A')).pos;
  const adv2 = p4 - p3;
  check('pitch +8 % (plage ±16) : vitesse réelle augmentée', adv2 / adv1 > 1.04 && adv2 / adv1 < 1.13, `ratio=${(adv2 / adv1).toFixed(3)}`);
  check('BPM effectif mis à jour', Math.abs(dPitch.effectiveBpm - ta.bpm * 1.08) < 0.05, `${dPitch.effectiveBpm?.toFixed(2)}`);
  void baseBpmA;

  // --- Master tempo (WSOLA) sans erreur ni silence ---
  await page.evaluate(() => window.__mixage.store.getState().toggleMasterTempo('A'));
  await sleep(700);
  const lvMT = await measureLevels(page, 'A', 800);
  const dMT = await getDeck(page, 'A');
  check('Master Tempo actif : audio conservé (WSOLA)', dMT.masterTempo && lvMT.maxPeak > 0.05, `maxPeak=${lvMT.maxPeak.toFixed(3)} rms=${lvMT.meanRms.toFixed(3)}`);
  await page.evaluate(() => {
    const s = window.__mixage.store.getState();
    s.toggleMasterTempo('A');
    s.setPitchPos('A', 0);
    s.setPitchRange('A', 10);
  });
  await sleep(250);

  // --- Boucles ---
  await page.evaluate(() => window.__mixage.store.getState().seekDeck('A', 1.2));
  await sleep(150);
  await page.locator('.deck-A .loop-beat-btn', { hasText: /^2$/ }).click();
  await sleep(200);
  const dLoop = await getDeck(page, 'A');
  const loopLen = dLoop.loop ? dLoop.loop.end - dLoop.loop.start : 0;
  const expectedLen = 2 * (60 / ta.bpm);
  check('AUTO LOOP 2 temps : boucle active', dLoop.loop?.active === true && Math.abs(loopLen - expectedLen) < 0.08, `len=${loopLen.toFixed(3)} attendu=${expectedLen.toFixed(3)}`);
  const positions = [];
  for (let i = 0; i < 12; i++) {
    await sleep(120);
    positions.push((await getDeck(page, 'A')).pos);
  }
  const inside = positions.every((p) => dLoop.loop && p >= dLoop.loop.start - 0.03 && p <= dLoop.loop.end + 0.03);
  const wrapped = positions.some((p, i) => i > 0 && p < positions[i - 1] - 0.2);
  check('boucle : lecture confinée dans la zone', inside, positions.map((p) => p.toFixed(2)).join(','));
  check('boucle : rebouclage effectif', wrapped);
  await page.locator('.deck-A .loop-adjust-btns .btn', { hasText: '×2' }).click();
  await sleep(120);
  const dLoop2 = await getDeck(page, 'A');
  check('boucle ×2 : longueur doublée', dLoop2.loop && dLoop2.loop.beats === 4 && Math.abs(dLoop2.loop.end - dLoop2.loop.start - expectedLen * 2) < 0.12, `beats=${dLoop2.loop?.beats} len=${(dLoop2.loop.end - dLoop2.loop.start).toFixed(3)}`);
  await page.locator('.deck-A .loop-manual .btn', { hasText: 'EXIT' }).click();
  await sleep(150);
  const dAfterExit = await getDeck(page, 'A');
  check('EXIT : boucle désactivée', dAfterExit.loop === null);
  // IN / OUT manuel
  await page.locator('.deck-A .loop-manual .btn', { hasText: 'IN' }).click();
  await sleep(300);
  await page.locator('.deck-A .loop-manual .btn', { hasText: 'OUT' }).click();
  await sleep(150);
  const dMan = await getDeck(page, 'A');
  check('boucle manuelle IN/OUT', dMan.loop?.active === true && dMan.loop.end - dMan.loop.start > 0.15, `len=${dMan.loop ? (dMan.loop.end - dMan.loop.start).toFixed(2) : 0}`);
  await page.locator('.deck-A .loop-manual .btn', { hasText: 'EXIT' }).click();
  await sleep(120);

  // --- Hot cues ---
  await page.evaluate(() => window.__mixage.store.getState().seekDeck('A', 2.5));
  await sleep(120);
  await page.locator('.deck-A .hotcue').first().click();
  await sleep(120);
  let dHot = await getDeck(page, 'A');
  const cueSaved = dHot.hotCues[0];
  check('hot cue 1 : posé à la position courante', cueSaved != null && Math.abs(cueSaved - 2.5) < 0.35, `cue=${cueSaved}`);
  await page.evaluate(() => window.__mixage.store.getState().seekDeck('A', 5.5));
  await sleep(180);
  await page.locator('.deck-A .hotcue').first().click();
  await sleep(180);
  dHot = await getDeck(page, 'A');
  check('hot cue 1 : rappel instantané', dHot.hotCues[0] === cueSaved && Math.abs(dHot.pos - cueSaved) < 0.25, `pos=${dHot.pos.toFixed(2)} cue=${cueSaved.toFixed(2)}`);
  // Appui long = effacement
  await page.locator('.deck-A .hotcue').nth(1).click();
  await sleep(120);
  let dHC = await getDeck(page, 'A');
  check('hot cue 2 : posé', dHC.hotCues[1] != null);
  const hcBox = await page.locator('.deck-A .hotcue').nth(1).boundingBox();
  if (hcBox) {
    await page.mouse.move(hcBox.x + hcBox.width / 2, hcBox.y + hcBox.height / 2);
    await page.mouse.down();
    await sleep(750);
    await page.mouse.up();
    await sleep(150);
  }
  dHC = await getDeck(page, 'A');
  check('hot cue : appui long = effacement', dHC.hotCues[1] == null);
  await page.locator('.deck-A .hotcues .chip', { hasText: 'EFFACER' }).click();
  await sleep(100);
  dHot = await getDeck(page, 'A');
  check('hot cues : effacement', dHot.hotCues.every((v) => v == null));

  // --- Jog wheel (scratch à l'arrêt) ---
  await page.evaluate(() => window.__mixage.store.getState().pauseDeck('A'));
  await sleep(200);
  const posJogBefore = (await getDeck(page, 'A')).pos;
  const jogBox = await page.locator('.deck-A .jog').boundingBox();
  if (jogBox) {
    const cx = jogBox.x + jogBox.width / 2;
    const cy = jogBox.y + jogBox.height / 2;
    const r = Math.min(jogBox.width, jogBox.height) * 0.36;
    await page.mouse.move(cx + r, cy);
    await page.mouse.down();
    const touchedMid = await page.evaluate(() => !!document.querySelector('.deck-A .jog.touched'));
    for (let k = 1; k <= 6; k++) {
      const ang = (k * 15 * Math.PI) / 180; // sens horaire : droite → bas
      await page.mouse.move(cx + r * Math.cos(ang), cy + r * Math.sin(ang));
      await sleep(28);
    }
    await page.mouse.up();
    await sleep(200);
    const posJogAfter = (await getDeck(page, 'A')).pos;
    check('jog wheel : état touché pendant le glissement', touchedMid);
    check('jog wheel : le scratch déplace la lecture', posJogAfter > posJogBefore + 0.03, `${posJogBefore.toFixed(2)} → ${posJogAfter.toFixed(2)}`);
  } else {
    check('jog wheel : bounding box', false);
  }

  // --- FX (interface 3 zones : panneaux 6 knobs, banque < 0 >, pads 2×6) ---
  await page.locator('.dock-tab', { hasText: 'EFFETS FX' }).click();
  await sleep(150);
  const fxLayout = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('.fx-pad-row'));
    return {
      panels: document.querySelectorAll('.fx-panel').length,
      knobsA: document.querySelectorAll('.fx-panel-A .fx-knobs .knob-control').length,
      knobsB: document.querySelectorAll('.fx-panel-B .fx-knobs .knob-control').length,
      bank: document.querySelector('.fx-bank-num')?.textContent ?? '',
      padRows: rows.length,
      padsPerRow: rows.map((r) => r.querySelectorAll('.fx-pad').length),
    };
  });
  check(
    'FX : deux panneaux bordés de 6 knobs chacun (A et B)',
    fxLayout.panels === 2 && fxLayout.knobsA === 6 && fxLayout.knobsB === 6,
    JSON.stringify(fxLayout),
  );
  check(
    'FX : grille de pads 2×6 et sélecteur de banque < 0 >',
    fxLayout.padRows === 2 && fxLayout.padsPerRow.every((n) => n === 6) && fxLayout.bank === '0',
    JSON.stringify(fxLayout),
  );
  // Banque 0 = TIME / MOD ; bouton > → banque 1 (BEAT / TEXTURE)
  await page.locator('.fx-bank-btn.next').click();
  await sleep(120);
  const bank1 = await page.evaluate(() => ({
    num: document.querySelector('.fx-bank-num')?.textContent ?? '',
    firstPad: document.querySelector('.fx-pad-row[data-deck="A"] .fx-pad-name')?.textContent ?? '',
  }));
  check('FX : sélecteur de banque (0 → 1)', bank1.num === '1' && bank1.firstPad.includes('BEAT'), JSON.stringify(bank1));
  // Pad déclencheur : clic court = verrouiller l'effet sur la ligne (deck A)
  const padBeat = page.locator('.fx-pad-row[data-deck="A"] .fx-pad', { hasText: 'BEAT REP.' });
  await padBeat.click();
  await sleep(150);
  const afterPad = await getDeck(page, 'A');
  check('FX : pad BEAT REP. (rangée A) active réellement l’effet sur le deck A', afterPad.fxEnabled.beatRepeat === true);
  const panelSync = await page.evaluate(
    () =>
      window.__mixage.store.getState().fxSelected === 'beatRepeat' &&
      document.querySelector('.fx-panel-A .fx-toggle')?.classList.contains('on') === true,
  );
  check('FX : panneau A affiche l’effet sélectionné et son toggle ON', panelSync);
  await padBeat.click();
  await sleep(150);
  const afterPadOff = await getDeck(page, 'A');
  check('FX : second appui sur le pad = arrêt de l’effet', afterPadOff.fxEnabled.beatRepeat === false);
  // Toggle rectangulaire du panneau
  await page.locator('.fx-panel-A .fx-toggle').click();
  await sleep(150);
  const dToggle = await getDeck(page, 'A');
  check('FX : toggle rectangulaire ON du panneau A', dToggle.fxEnabled.beatRepeat === true);
  // Knob réel (glisser vertical) : modifie l'intensité sur le deck A
  const knobBefore = await page.evaluate(() => window.__mixage.store.getState().decks.A.fx.beatRepeat.intensity);
  const knob = await page.locator('.fx-panel-A .fx-knob-cell').first().locator('.knob-dial').boundingBox();
  if (knob) {
    await page.mouse.move(knob.x + knob.width / 2, knob.y + knob.height / 2);
    await page.mouse.down();
    await page.mouse.move(knob.x + knob.width / 2, knob.y + knob.height / 2 + 40, { steps: 6 });
    await page.mouse.up();
  }
  await sleep(120);
  const knobAfter = await page.evaluate(() => window.__mixage.store.getState().decks.A.fx.beatRepeat.intensity);
  check('FX : knob INTENSITÉ modifie le paramètre du deck A', knobAfter < knobBefore - 0.05, `${knobBefore.toFixed(2)} → ${knobAfter.toFixed(2)}`);
  // Fader lié au paramètre cliqué (P1)
  await page.locator('.fx-panel-A .fx-knob-cell').nth(2).click();
  await sleep(80);
  const faderKey = await page.evaluate(() => window.__mixage.store.getState().fxFaderKey);
  check('FX : clic sur un knob sélectionne le paramètre des faders', faderKey === 'p1', faderKey);
  const faderBox = await page.locator('.fx-fader-row .fx-fader-cell').first().locator('.fader').boundingBox();
  if (faderBox) {
    await page.mouse.move(faderBox.x + faderBox.width * 0.5, faderBox.y + faderBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(faderBox.x + faderBox.width * 0.25, faderBox.y + faderBox.height / 2, { steps: 5 });
    await page.mouse.up();
  }
  await sleep(120);
  const p1After = await page.evaluate(() => window.__mixage.store.getState().decks.A.fx.beatRepeat.params.p1);
  check('FX : fader DECK A agit sur le paramètre sélectionné (P1)', p1After > 0.3, `p1=${p1After}`);
  await page.locator('.fx-bank-btn.prev').click();
  await sleep(80);
  await page.locator('.fx-panel-A .fx-toggle').click();
  await sleep(150);
  const dOff = await getDeck(page, 'A');
  check('FX : Beat Repeat désactivé', dOff.fxEnabled.beatRepeat === false);
  // Banque 2 : un pad LOOP pilote réellement l'auto-loop du deck
  await page.locator('.fx-bank-btn.prev').click();
  await sleep(120);
  const loopPad = page.locator('.fx-pad-row[data-deck="A"] .fx-pad', { hasText: 'LOOP 2' });
  await loopPad.click();
  await sleep(150);
  const dLoopPad = await getDeck(page, 'A');
  check('FX : pad LOOP 2 active une vraie boucle de 2 temps sur le deck A', dLoopPad.loop?.active === true && dLoopPad.loop?.beats === 2, JSON.stringify(dLoopPad.loop));
  await loopPad.click();
  await sleep(150);
  const dLoopPadOff = await getDeck(page, 'A');
  check('FX : second appui sur le pad LOOP 2 désactive la boucle', dLoopPadOff.loop === null);
  await page.locator('.fx-bank-btn.next').click();
  await sleep(80);
  // FX réellement audible : bruit généré sur le deck A (silencieux, pause)
  await page.evaluate(() => {
    const s = window.__mixage.store.getState();
    s.pauseDeck('A');
    s.pauseDeck('B');
    s.setCrossfader(0);
    s.setFxEnabledForDeck('A', 'noise', true);
  });
  await sleep(450);
  const noiseLv = await measureLevels(page, null, 500);
  check('FX audible : le bruit (NOISE) produit un signal réel en sortie master', noiseLv.maxPeak > 0.01, `maxPeak=${noiseLv.maxPeak.toFixed(4)} rms=${noiseLv.meanRms.toFixed(4)}`);
  await page.evaluate(() => window.__mixage.store.getState().setFxEnabledForDeck('A', 'noise', false));
  await sleep(450);
  const silenceLv = await measureLevels(page, null, 450);
  check('FX : effet coupé → retour au silence', silenceLv.maxPeak < 0.008, `maxPeak=${silenceLv.maxPeak.toFixed(4)}`);
  // Activation de tous les effets (robustesse audio)
  await page.evaluate(async () => {
    const s = window.__mixage.store.getState();
    const types = ['echo', 'delay', 'reverb', 'flanger', 'phaser', 'chorus', 'beatRepeat', 'roll', 'loopRoll', 'trans', 'noise', 'hp', 'lp'];
    for (const t of types) s.setFxEnabledForDeck('A', t, true);
  });
  await sleep(500);
  const anyOn = await page.evaluate(() => Object.values(window.__mixage.store.getState().decks.A.fx).filter((f) => f.enabled).length);
  check('FX : les 13 effets peuvent être activés', anyOn === 13, `actifs=${anyOn}`);
  await page.screenshot({ path: path.join(SHOTS, 'desktop-fx.png'), fullPage: false });

  // --- Auto-Tune panneau (capture) ---
  await page.locator('.dock-tab', { hasText: 'AUTO-TUNE' }).click();
  await sleep(200);
  const atPanel = await page.locator('.autotune-deck').count();
  check('panneau Auto-Tune : 2 decks configurables', atPanel === 2);
  await page.screenshot({ path: path.join(SHOTS, 'desktop-autotune.png'), fullPage: false });

  // --- PANIC ---
  await page.evaluate(() => window.__mixage.store.getState().setCrossfader(0.5));
  await page.locator('.deck-A .transport-btn.play').click();
  await sleep(300);
  await page.locator('.btn.panic').first().click();
  await sleep(350);
  const dPanA = await getDeck(page, 'A');
  const dPanB = await getDeck(page, 'B');
  check('PANIC : tous les decks arrêtés', !dPanA.playing && !dPanB.playing);
  check('PANIC : tous les effets coupés', Object.values(dPanA.fxEnabled).every((v) => v === false) && Object.values(dPanB.fxEnabled).every((v) => v === false));
  check('PANIC : Auto-Tune coupé', !dPanA.autoTune.enabled && !dPanB.autoTune.enabled);

  // --- RESET ---
  await page.locator('.top-btn', { hasText: 'RESET' }).click();
  await sleep(400);
  const afterReset = await page.evaluate(() => {
    const s = window.__mixage.store.getState();
    return {
      decks: [s.decks.A.trackId, s.decks.B.trackId],
      loadedA: window.__mixage.getEngine().deck('A').isLoaded(),
      master: s.master,
      volA: s.decks.A.volume,
      eqA: s.decks.A.eq,
    };
  });
  check('RESET : decks déchargés et réglages remis à zéro', afterReset.decks[0] === null && afterReset.decks[1] === null && !afterReset.loadedA && afterReset.master.crossfader === 0.5 && afterReset.master.volume === 0.8 && afterReset.eqA.low === 0);

  // --- Rechargement : remise à zéro complète (aucune persistance) ---
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.topbar');
  await page.waitForFunction(() => !!window.__mixage);
  const afterReload = await page.evaluate(() => {
    const s = window.__mixage.store.getState();
    let ls = 0;
    let ss = 0;
    try {
      ls = localStorage.length;
      ss = sessionStorage.length;
    } catch {
      /* ignore */
    }
    return {
      tracks: s.tracks.length,
      a: s.decks.A.trackId,
      b: s.decks.B.trackId,
      fx: s.decks.A.fx.echo.enabled,
      at: s.decks.A.autoTune.enabled,
      master: s.master,
      ls,
      ss,
      loadedA: window.__mixage.getEngine().isInitialized() ? window.__mixage.getEngine().deck('A').isLoaded() : false,
    };
  });
  check('rechargement : file vide, decks vides, réglages par défaut', afterReload.tracks === 0 && afterReload.a === null && afterReload.b === null && afterReload.master.crossfader === 0.5 && afterReload.master.volume === 0.8 && !afterReload.fx && !afterReload.at && !afterReload.loadedA);
  check('rechargement : aucun stockage navigateur utilisé', afterReload.ls === 0 && afterReload.ss === 0, `localStorage=${afterReload.ls} sessionStorage=${afterReload.ss}`);

  // --- Didacticiel interactif opt-in (fallback local quand song/ absent) ---
  console.log('\n=== DIDACTICIEL INTERACTIF (desktop) ===');
  check('didacticiel : masqué par défaut', (await page.locator('.tutorial-panel').count()) === 0);
  await page.route('**/song/**', (route) =>
    route.fulfill({ status: 200, contentType: 'audio/mpeg', body: Buffer.alloc(0) }),
  );
  await page.locator('input[type=file]').first().setInputFiles([
    path.join(FIX, 'track-a-128bpm.wav'),
    path.join(FIX, 'track-b-132bpm.wav'),
  ]);
  await page.waitForFunction(
    () => {
      const s = window.__mixage.store.getState();
      return s.tracks.length === 2 && s.tracks.every((t) => t.status === 'ready');
    },
    null,
    { timeout: 60000 },
  );
  await page.locator('.guide-top').click();
  await page.waitForSelector('.tutorial-panel');
  const tutModes = await page.locator('.tutorial-mode').count();
  const tutWarning = (await page.locator('.tutorial-warning').textContent()) ?? '';
  const tutLabels = (await page.locator('.tutorial-mode-label').allTextContents()).join('|');
  check(
    'didacticiel : 3 parcours + avertissement pédagogique',
    tutModes === 3 && tutLabels.includes('30 S') && tutLabels.includes('COMPLET') && tutLabels.includes('KOREAN') && tutWarning.includes('thème vocal'),
    tutLabels,
  );
  const clickStepDemo = async () => {
    await page.locator('.tutorial-demo-btn').first().click();
    await sleep(160);
    await page.waitForFunction(
      () => {
        const b = document.querySelector('.tutorial-demo-btn');
        const c = document.querySelector('.tutorial-criterion');
        return (
          !!b &&
          !b.textContent?.includes('DÉMO…') &&
          !b.textContent?.includes('DÉMO EN COURS') &&
          c?.getAttribute('data-valid') === '1'
        );
      },
      null,
      { timeout: 60000 },
    );
  };
  await clickStepDemo();
  await page.waitForSelector('.tutorial-spot');
  const tutQuick = await page.evaluate(() => {
    const s = window.__mixage.store.getState();
    const overlay = document.querySelector('.tutorial-overlay');
    return {
      valid: document.querySelector('.tutorial-criterion')?.getAttribute('data-valid'),
      a: s.tracks.find((t) => t.id === s.decks.A.trackId)?.name ?? '',
      b: s.tracks.find((t) => t.id === s.decks.B.trackId)?.name ?? '',
      spots: document.querySelectorAll('.tutorial-spot').length,
      overlayPE: overlay ? getComputedStyle(overlay).pointerEvents : '',
    };
  });
  check(
    'didacticiel : démo étape 1 + fallback fichiers locaux + spotlight non bloquant',
    tutQuick.valid === '1' && tutQuick.a.includes('track-a') && tutQuick.b.includes('track-b') && tutQuick.spots > 0 && tutQuick.overlayPE === 'none',
    JSON.stringify(tutQuick),
  );
  // Parcours 30 s : les 6 étapes puis la démo finale de ce qui a été appris
  let quickValidSteps = 1;
  for (let i = 1; i < 6; i++) {
    await page.locator('.tutorial-actions .btn').last().click();
    await sleep(250);
    await clickStepDemo();
    quickValidSteps++;
  }
  await page.locator('.tutorial-actions .btn').last().click();
  await sleep(250);
  const quickDone = await page.locator('.tutorial-complete').count();
  const quickDemoBtn = page.locator('.tutorial-final-demo');
  check('didacticiel 30 s : 6 étapes validées + écran de fin', quickValidSteps === 6 && quickDone === 1 && (await quickDemoBtn.count()) === 1);
  await quickDemoBtn.click();
  await sleep(400);
  const quickLive = await page.evaluate(() => ({
    progress: !!document.querySelector('.tutorial-demo-progress'),
    stop: !!document.querySelector('.tutorial-stop-demo'),
  }));
  check(
    'didacticiel 30 s : démo finale avec progression et bouton Arrêter',
    quickLive.progress && quickLive.stop,
    JSON.stringify(quickLive),
  );
  await page.waitForFunction(
    () => {
      const b = document.querySelector('.tutorial-final-demo');
      return !!b && !b.textContent?.includes('DÉMO EN COURS');
    },
    null,
    { timeout: 60000 },
  );
  const quickFinal = await page.evaluate(() => {
    const s = window.__mixage.store.getState();
    return {
      done: !!document.querySelector('.tutorial-demo-done'),
      cut: s.decks.A.hotCues[0],
      xf: s.master.crossfader,
      fxOn: Object.values(s.decks.A.fx).some((f) => f.enabled) || Object.values(s.decks.B.fx).some((f) => f.enabled),
      playing: s.decks.A.playing || s.decks.B.playing,
    };
  });
  check(
    'didacticiel 30 s : démo finale jouée (bascule dans 0–30 s, FX coupés)',
    quickFinal.done && quickFinal.cut != null && quickFinal.cut > 0 && quickFinal.cut <= 30.1 && quickFinal.xf >= 0.85 && !quickFinal.fxOn && !quickFinal.playing,
    JSON.stringify(quickFinal),
  );
  await page.locator('.tutorial-mode').nth(1).click();
  await sleep(250);
  const fullTitle = (await page.locator('.tutorial-step-title').textContent()) ?? '';
  check('didacticiel : bascule vers le parcours complet (7 étapes)', fullTitle.toUpperCase().includes('BALISER') && (await page.locator('.tutorial-segment').count()) === 7);
  await clickStepDemo();
  const tutFull = await page.evaluate(() => {
    const s = window.__mixage.store.getState();
    return {
      valid: document.querySelector('.tutorial-criterion')?.getAttribute('data-valid'),
      hotA: s.decks.A.hotCues.filter((v) => v != null).length,
      hotB: s.decks.B.hotCues.filter((v) => v != null).length,
    };
  });
  check('didacticiel : démo complète pose les hot cues sur A et B', tutFull.valid === '1' && tutFull.hotA >= 1 && tutFull.hotB >= 1, JSON.stringify(tutFull));
  await page.locator('.tutorial-mode').nth(2).click();
  await sleep(300);
  const thirdTitle = (await page.locator('.tutorial-step-title').textContent()) ?? '';
  const thirdWarning = (await page.locator('.tutorial-warning').textContent()) ?? '';
  check(
    'didacticiel : 3e parcours Pirate Drop → Korean (6 étapes)',
    thirdTitle.toUpperCase().includes('PIRATE') && (await page.locator('.tutorial-segment').count()) === 6 && thirdWarning.includes('Pirate Drop') && thirdWarning.includes('Korean'),
    thirdTitle,
  );
  await clickStepDemo();
  const tutThird = await page.evaluate(() => {
    const s = window.__mixage.store.getState();
    return {
      valid: document.querySelector('.tutorial-criterion')?.getAttribute('data-valid'),
      a: s.tracks.find((t) => t.id === s.decks.A.trackId)?.name ?? '',
      b: s.tracks.find((t) => t.id === s.decks.B.trackId)?.name ?? '',
    };
  });
  check('didacticiel : démo Pirate/Korean avec fallback local', tutThird.valid === '1' && tutThird.a.includes('track-a') && tutThird.b.includes('track-b'), JSON.stringify(tutThird));
  await page.locator('.tutorial-head-actions .tutorial-icon-btn').first().click();
  check('didacticiel : mode réduit', await page.locator('.tutorial-panel.collapsed').count() === 1);
  await page.locator('.tutorial-collapsed-bar .chip').click();
  check('didacticiel : mode déplié', await page.locator('.tutorial-panel.collapsed').count() === 0);
  await page.locator('.tutorial-head-actions .tutorial-icon-btn').last().click();
  check('didacticiel : fermeture', (await page.locator('.tutorial-panel').count()) === 0);
  await page.screenshot({ path: path.join(SHOTS, 'desktop-guide.png'), fullPage: false }).catch(() => {});

  await desktopCtx.close();

  // --- Scénario visuel complet (capture pour revue) ---
  console.log('\n=== CAPTURE DESKTOP (état complet) ===');
  const { context: shotCtx, page: shotPage } = await newPage({ width: 1600, height: 1180 }, false, 'shot');
  await shotPage.goto(URL, { waitUntil: 'domcontentloaded' });
  await shotPage.waitForFunction(() => !!window.__mixage);
  await shotPage.locator('input[type=file]').first().setInputFiles([
    path.join(FIX, 'track-a-128bpm.wav'),
    path.join(FIX, 'track-b-132bpm.wav'),
  ]);
  await shotPage.waitForFunction(
    () => {
      const s = window.__mixage.store.getState();
      return s.tracks.length === 2 && s.tracks.every((t) => t.status !== 'analyzing');
    },
    null,
    { timeout: 90000 },
  );
  await shotPage.locator('.queue-row', { hasText: 'track-a-128bpm.wav' }).locator('.load-a').click();
  await waitDeckLoaded(shotPage, 'A', 'track-a-128bpm.wav');
  await shotPage.locator('.queue-row', { hasText: 'track-b-132bpm.wav' }).locator('.load-b').click();
  await waitDeckLoaded(shotPage, 'B', 'track-b-132bpm.wav');
  await shotPage.evaluate(() => {
    const s = window.__mixage.store.getState();
    s.seekDeck('A', 2.0);
    s.seekDeck('B', 1.0);
    s.toggleAutoLoop('A', 4);
    s.hotCueTap('A', 0);
    s.hotCueTap('A', 1);
    s.hotCueTap('B', 2);
    s.toggleSync('B');
    s.setCrossfader(0.45);
    s.setPitchPos('A', 0.15);
    s.selectFx('echo');
    s.toggleSelectedFx();
    s.toggleCue('A');
  });
  await shotPage.locator('.deck-A .transport-btn.play').click();
  await shotPage.locator('.deck-B .transport-btn.play').click();
  await sleep(1100);
  await shotPage.screenshot({ path: path.join(SHOTS, 'desktop-playing.png'), fullPage: true });
  await shotCtx.close();

  // --- MOBILE 6,83" (412×915) ---
  console.log('\n=== MOBILE (412×915, format 6,83") ===');
  const { context: mobCtx, page: mob } = await newPage({ width: 412, height: 915 }, true, 'mobile');
  await mob.goto(URL, { waitUntil: 'domcontentloaded' });
  await mob.waitForSelector('.topbar');
  await mob.waitForFunction(() => !!window.__mixage);
  await sleep(300);
  const mobLayout = await mob.evaluate(() => ({
    nav: !!document.querySelector('.mobile-nav'),
    tabs: document.querySelectorAll('.mobile-nav .mnav-btn').length,
    decks: document.querySelectorAll('.deck').length,
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    deckA: !!document.querySelector('.deck-A'),
  }));
  check('mobile : navigation par onglets (5)', mobLayout.nav && mobLayout.tabs === 5);
  check('mobile : vue Deck A par défaut', mobLayout.deckA && mobLayout.decks === 1);
  check('mobile : pas de débordement horizontal', mobLayout.overflow <= 1, `overflow=${mobLayout.overflow}`);

  // Import depuis l'onglet FILE
  await mob.locator('.mnav-btn', { hasText: 'FILE' }).click();
  await sleep(200);
  await mob.locator('.mobile-section input[type=file]').setInputFiles([
    path.join(FIX, 'track-a-128bpm.wav'),
    path.join(FIX, 'track-b-132bpm.wav'),
  ]);
  await mob.waitForFunction(
    () => {
      const s = window.__mixage.store.getState();
      return s.tracks.length === 2 && s.tracks.every((t) => t.status !== 'analyzing');
    },
    null,
    { timeout: 90000 },
  );
  const mobQueue = await mob.evaluate(() => ({
    rows: document.querySelectorAll('.queue-row').length,
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  }));
  check('mobile : file avec 2 morceaux importés', mobQueue.rows === 2);
  check('mobile : file sans débordement', mobQueue.overflow <= 1, `overflow=${mobQueue.overflow}`);
  await mob.screenshot({ path: path.join(SHOTS, 'mobile-queue.png'), fullPage: false });

  await mob.locator('.queue-row', { hasText: 'track-a-128bpm.wav' }).locator('.load-a').click();
  await waitDeckLoaded(mob, 'A', 'track-a-128bpm.wav');
  await mob.locator('.queue-row', { hasText: 'track-b-132bpm.wav' }).locator('.load-b').click();
  await waitDeckLoaded(mob, 'B', 'track-b-132bpm.wav');
  await mob.locator('.mnav-btn', { hasText: 'DECK A' }).click();
  await sleep(300);
  await mob.locator('.deck-A .transport-btn.play').click();
  await sleep(500);
  const mobLv = await measureLevels(mob, 'A', 600);
  const mobDeck = await mob.evaluate(() => {
    const d = window.__mixage.store.getState().decks.A;
    return {
      playing: d.playing,
      pos: window.__mixage.getEngine().deck('A').getPosition(),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  check(
    'mobile : lecture réelle sur le deck A',
    mobDeck.playing && mobDeck.pos > 0.25 && mobLv.maxPeak > 0.05,
    `pos=${mobDeck.pos.toFixed(2)} peak=${mobLv.maxPeak.toFixed(3)}`,
  );
  check('mobile : deck sans débordement', mobDeck.overflow <= 1, `overflow=${mobDeck.overflow}`);
  await mob.screenshot({ path: path.join(SHOTS, 'mobile-deck-a.png'), fullPage: true });

  await mob.locator('.mnav-btn', { hasText: 'MIX' }).click();
  await sleep(300);
  const mobMixOverflow = await mob.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('mobile : onglet MIX sans débordement', mobMixOverflow <= 1, `overflow=${mobMixOverflow}`);
  await mob.screenshot({ path: path.join(SHOTS, 'mobile-mix.png'), fullPage: true });

  await mob.locator('.mnav-btn', { hasText: 'FX' }).click();
  await sleep(300);
  const mobFx = await mob.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('.fx-pad-row'));
    return {
      panels: document.querySelectorAll('.fx-panel').length,
      knobs: document.querySelectorAll('.fx-panel .knob-control').length,
      pads: document.querySelectorAll('.fx-pad').length,
      rows: rows.length,
      perRow: rows.map((r) => r.querySelectorAll('.fx-pad').length),
      bank: document.querySelector('.fx-bank-num')?.textContent ?? '',
      at: document.querySelectorAll('.autotune-deck').length,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  check(
    'mobile : onglet FX (2 panneaux × 6 knobs, grille 2×6 pads, 2 Auto-Tune)',
    mobFx.panels === 2 &&
      mobFx.knobs === 12 &&
      mobFx.pads === 12 &&
      mobFx.rows === 2 &&
      mobFx.perRow.every((n) => n === 6) &&
      mobFx.bank === '0' &&
      mobFx.at === 2,
    JSON.stringify(mobFx),
  );
  check('mobile : onglet FX sans débordement', mobFx.overflow <= 1, `overflow=${mobFx.overflow}`);
  const padBox = await mob.locator('.fx-pad').first().boundingBox();
  check(
    'mobile : pads tactiles confortables (≥ 44 px)',
    !!padBox && padBox.width >= 44 && padBox.height >= 44,
    `w=${padBox?.width?.toFixed(0)} h=${padBox?.height?.toFixed(0)}`,
  );
  // Pad mobile : déclenche ECHO sur le deck B (rangée B, banque 0)
  await mob.locator('.fx-pad-row[data-deck="B"] .fx-pad', { hasText: 'ECHO' }).tap();
  await sleep(150);
  const mobPadOn = await mob.evaluate(() => ({
    a: window.__mixage.store.getState().decks.A.fx.echo.enabled,
    b: window.__mixage.store.getState().decks.B.fx.echo.enabled,
    onA: document.querySelectorAll('.fx-pad-row[data-deck="A"] .fx-pad.on').length,
    onB: document.querySelectorAll('.fx-pad-row[data-deck="B"] .fx-pad.on').length,
    toggleA: document.querySelector('.fx-panel-A .fx-toggle')?.classList.contains('on'),
    toggleB: document.querySelector('.fx-panel-B .fx-toggle')?.classList.contains('on'),
  }));
  check(
    'mobile : pad ECHO (rangée B) active l’effet sur le deck B uniquement',
    mobPadOn.a === false && mobPadOn.b === true && mobPadOn.onA === 0 && mobPadOn.onB === 1 && mobPadOn.toggleA === false && mobPadOn.toggleB === true,
    JSON.stringify(mobPadOn),
  );
  // Banque suivante puis précédente
  await mob.locator('.fx-bank-btn.next').tap();
  await sleep(100);
  const mobBank = await mob.evaluate(() => document.querySelector('.fx-bank-num')?.textContent ?? '');
  check('mobile : sélecteur de banque tactile (< 1 >)', mobBank === '1', mobBank);
  await mob.locator('.fx-bank-btn.prev').tap();
  await sleep(100);
  await mob.screenshot({ path: path.join(SHOTS, 'mobile-fx.png'), fullPage: true });

  // Test tactile jog sur mobile
  await mob.locator('.mnav-btn', { hasText: 'DECK B' }).click();
  await sleep(250);
  const jogSize = await mob.locator('.deck-B .jog').boundingBox();
  check('mobile : jog wheel grand et tactile (≥ 200 px)', !!jogSize && jogSize.width >= 200, `w=${jogSize?.width?.toFixed(0)}`);
  const mobDeckB = await mob.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('mobile : deck B sans débordement', mobDeckB <= 1, `overflow=${mobDeckB}`);
  await mob.screenshot({ path: path.join(SHOTS, 'mobile-deck-b.png'), fullPage: true });

  // --- Didacticiel interactif sur mobile (panneau au-dessus de la nav, sans débordement) ---
  await mob.locator('.guide-top').click();
  await mob.waitForSelector('.tutorial-panel');
  await sleep(250);
  await mob.locator('.tutorial-demo-btn').click();
  await mob.waitForFunction(
    () => {
      const b = document.querySelector('.tutorial-demo-btn');
      const c = document.querySelector('.tutorial-criterion');
      return !!b && !b.textContent?.includes('DÉMO…') && c?.getAttribute('data-valid') === '1';
    },
    null,
    { timeout: 30000 },
  );
  await sleep(250);
  const mobGuide = await mob.evaluate(() => {
    const panel = document.querySelector('.tutorial-panel')?.getBoundingClientRect();
    const nav = document.querySelector('.mobile-nav')?.getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      modes: document.querySelectorAll('.tutorial-mode').length,
      spots: document.querySelectorAll('.tutorial-spot').length,
      valid: document.querySelector('.tutorial-criterion')?.getAttribute('data-valid'),
      panelAboveNav: panel && nav ? panel.bottom <= nav.top + 1 : false,
    };
  });
  check(
    'mobile : didacticiel sans débordement, au-dessus de la nav, validation OK',
    mobGuide.overflow <= 1 && mobGuide.modes === 3 && mobGuide.spots > 0 && mobGuide.valid === '1' && mobGuide.panelAboveNav,
    JSON.stringify(mobGuide),
  );
  await mob.locator('.tutorial-head-actions .tutorial-icon-btn').first().click();
  const mobGuideCollapsed = await mob.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('mobile : didacticiel réduit sans débordement', mobGuideCollapsed <= 1, `overflow=${mobGuideCollapsed}`);
  await mob.locator('.tutorial-head-actions .tutorial-icon-btn').last().click();
  check('mobile : fermeture du didacticiel', (await mob.locator('.tutorial-panel').count()) === 0);
  await mobCtx.close();

  console.log('\n=== ERREURS CONSOLE / PAGE ===');
  check('aucune erreur console/page', errors.length === 0, errors.slice(0, 8).join(' | '));
  if (errors.length) console.log(errors.join('\n'));
} catch (e) {
  failed++;
  console.error('\nERREUR DE TEST :', e);
  if (errors.length) console.log('Erreurs collectées :\n' + errors.join('\n'));
} finally {
  await browser.close();
  await server.close();
}

console.log(`\nRésultat E2E : ${passed} réussi(s), ${failed} échec(s).`);
if (failed > 0) process.exit(1);
