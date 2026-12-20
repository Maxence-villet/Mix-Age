import { useAppStore } from '../state/store';
import { FX_TYPES } from '../fx/fxDefs';
import type { DeckId, TrackItem } from '../types';
import { clamp } from '../types';
import {
  findAssetTrack,
  getTutorialAsset,
  getTutorialPair,
  matchAnyRole,
  matchRoleInPair,
  resolveTutorialAssetUrl,
  type TutorialRole,
} from './assets';
import type { TutorialDemoContext, TutorialPairId } from './types';

const getState = () => useAppStore.getState();

export const wait = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));

function abortError(): DOMException {
  return new DOMException('Démo arrêtée.', 'AbortError');
}

export function isAbortError(e: unknown): boolean {
  return (
    (typeof DOMException !== 'undefined' && e instanceof DOMException && e.name === 'AbortError') ||
    (e instanceof Error && e.name === 'AbortError')
  );
}

export function waitAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(abortError());
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, ms));
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** Arrêt immédiat d'une démo (le nettoyage fin de la démo restaure ensuite EQ/filtres). */
export function stopTutorialPlayback(): void {
  const st = () => getState();
  st().pauseDeck('A');
  st().pauseDeck('B');
  disableAllFx('A');
  disableAllFx('B');
}

async function waitUntilElapsed(startMs: number, seconds: number, ctx: TutorialDemoContext): Promise<void> {
  const target = startMs + seconds * 1000;
  for (;;) {
    if (ctx.signal.aborted) throw abortError();
    const remaining = target - performance.now();
    if (remaining <= 5) return;
    await ctx.wait(Math.min(200, remaining));
  }
}

async function waitForDeckEnd(deckId: DeckId, ctx: TutorialDemoContext, maxMs: number): Promise<void> {
  const started = performance.now();
  while (performance.now() - started < maxMs) {
    if (ctx.signal.aborted) throw abortError();
    if (!getState().decks[deckId].playing) return;
    await ctx.wait(200);
  }
}

/** Fondu progressif lissé (courbe S) : évite les sauts brutaux de crossfader. */
async function smoothCrossfade(
  ctx: TutorialDemoContext,
  opts: { from: number; to: number; ms: number; steps?: number; onStep?: (eased: number, raw: number) => void },
): Promise<void> {
  const steps = opts.steps ?? 36;
  for (let i = 1; i <= steps; i++) {
    await ctx.wait(opts.ms / steps);
    if (ctx.signal.aborted) throw abortError();
    const raw = i / steps;
    const eased = raw * raw * (3 - 2 * raw);
    opts.onStep?.(eased, raw);
  }
  getState().setCrossfader(opts.to);
  opts.onStep?.(1, 1);
}

function isReady(track: TrackItem | null | undefined): track is TrackItem {
  return !!track && track.status === 'ready';
}

async function waitTracksSettled(ids: string[]): Promise<void> {
  const start = performance.now();
  while (performance.now() - start < 90000) {
    const s = getState();
    const pending = ids.some((id) => s.tracks.find((t) => t.id === id)?.status === 'analyzing');
    if (!pending) return;
    await wait(120);
  }
}

async function ensureAudioReady(): Promise<void> {
  const ok = await getState().initAudio();
  if (!ok) {
    throw new Error(getState().ui.engineError ?? "Contexte audio indisponible : touchez l'écran pour activer le son.");
  }
}

async function fetchAssetFile(pairId: TutorialPairId, role: TutorialRole): Promise<File> {
  const asset = getTutorialAsset(pairId, role);
  const res = await fetch(resolveTutorialAssetUrl(asset.path), { cache: 'force-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  if (blob.size < 512) throw new Error('fichier vide ou invalide');
  return new File([blob], asset.name, { type: blob.type || 'audio/mpeg' });
}

export interface TutorialPairResult {
  ok: boolean;
  error?: string;
  usedFallback?: boolean;
  aId?: string;
  bId?: string;
}

/**
 * Charge (ou réutilise) la paire de morceaux d'un didacticiel sur les decks A et B.
 * Ordre de résolution :
 *  1. decks A/B déjà chargés avec les deux morceaux de la paire (dans le bon ordre),
 *  2. versions de référence déjà présentes dans la file,
 *  3. téléchargement depuis `public/song/` (fichiers du projet),
 *  4. repli sur les morceaux locaux importés/chargés par l'utilisateur.
 */
export async function ensureTutorialPair(pairId: TutorialPairId = 'sakura'): Promise<TutorialPairResult> {
  const store = () => getState();
  const pair = getTutorialPair(pairId);

  // 1) Les decks contiennent déjà exactement la paire demandée
  {
    const s = store();
    const loadedA = s.tracks.find((t) => t.id === s.decks.A.trackId && t.status === 'ready') ?? null;
    const loadedB = s.tracks.find((t) => t.id === s.decks.B.trackId && t.status === 'ready') ?? null;
    if (loadedA && loadedB && loadedA.id !== loadedB.id) {
      const roleA = matchRoleInPair(loadedA.name, pairId);
      const roleB = matchRoleInPair(loadedB.name, pairId);
      if (roleA === 'a' && roleB === 'b') return { ok: true, aId: loadedA.id, bId: loadedB.id };
      if (roleA === 'b' && roleB === 'a') {
        await store().loadOnDeck('A', loadedB.id);
        await store().loadOnDeck('B', loadedA.id);
        const after = store();
        return { ok: true, aId: after.decks.A.trackId ?? loadedB.id, bId: after.decks.B.trackId ?? loadedA.id };
      }
    }
  }

  let s = store();
  let a: TrackItem | null = findAssetTrack(s.tracks, pairId, 'a');
  let b: TrackItem | null = findAssetTrack(s.tracks, pairId, 'b');
  const fetchErrors: string[] = [];

  const missing: TutorialRole[] = [];
  if (!a) missing.push('a');
  if (!b) missing.push('b');

  if (missing.length > 0) {
    const files: File[] = [];
    for (const role of missing) {
      try {
        files.push(await fetchAssetFile(pairId, role));
      } catch (e) {
        const asset = getTutorialAsset(pairId, role);
        fetchErrors.push(`${asset.name} introuvable (${e instanceof Error ? e.message : 'erreur'})`);
      }
    }
    if (files.length > 0) {
      await store().importFiles(files);
      s = store();
      a = findAssetTrack(s.tracks, pairId, 'a');
      b = findAssetTrack(s.tracks, pairId, 'b');
    }
  }

  const waitIds = [a?.id, b?.id].filter((v): v is string => typeof v === 'string');
  if (waitIds.length > 0) await waitTracksSettled(waitIds);
  s = store();
  a = a ? s.tracks.find((t) => t.id === a!.id) ?? null : findAssetTrack(s.tracks, pairId, 'a');
  b = b ? s.tracks.find((t) => t.id === b!.id) ?? null : findAssetTrack(s.tracks, pairId, 'b');
  if (a && !isReady(a)) a = null;
  if (b && !isReady(b)) b = null;

  // 4) Repli sur les morceaux locaux / déjà chargés
  let usedFallback = false;
  if (!a || !b) {
    usedFallback = true;
    const loadedA = s.tracks.find((t) => t.id === s.decks.A.trackId && t.status === 'ready') ?? null;
    const loadedB = s.tracks.find((t) => t.id === s.decks.B.trackId && t.status === 'ready') ?? null;
    if (loadedA && loadedB && loadedA.id !== loadedB.id) {
      if (!a) a = loadedA;
      if (!b) b = loadedB;
    } else {
      const ready = s.tracks.filter((t) => t.status === 'ready');
      if (!a) {
        a =
          loadedA ??
          ready.find((t) => t.id !== s.decks.B.trackId && t.id !== b?.id) ??
          null;
      }
      if (!b) {
        b =
          loadedB ??
          ready.find((t) => t.id !== a?.id && t.id !== s.decks.A.trackId) ??
          ready.find((t) => t.id !== a?.id) ??
          null;
      }
    }
  }

  if (!a || !b || a.id === b.id) {
    const names = `${pair.a.name} + ${pair.b.name}`;
    const detail = fetchErrors.length > 0
      ? `${fetchErrors.join(' · ')}.`
      : `Les morceaux ${names} sont nécessaires pour ce didacticiel.`;
    return {
      ok: false,
      error: `${detail} Utilisez « ＋ FICHIERS LOCAUX » dans le guide (ou l'onglet FILE) pour importer vos deux morceaux.`,
    };
  }

  await waitTracksSettled([a.id, b.id]);
  s = store();
  if (s.decks.A.trackId !== a.id) await store().loadOnDeck('A', a.id);
  if (store().decks.B.trackId !== b.id) await store().loadOnDeck('B', b.id);

  const after = store();
  if (!after.decks.A.trackId || !after.decks.B.trackId) {
    return { ok: false, error: 'Chargement des morceaux impossible (analyse en cours ou fichier illisible).' };
  }
  return {
    ok: true,
    usedFallback,
    aId: after.decks.A.trackId,
    bId: after.decks.B.trackId,
  };
}

export function disableAllFx(deckId: DeckId): void {
  const s = getState();
  for (const type of FX_TYPES) {
    if (s.decks[deckId].fx[type].enabled) s.setFxEnabledForDeck(deckId, type, false);
  }
}

function resetDeckTuning(): void {
  const st = () => getState();
  for (const id of ['A', 'B'] as DeckId[]) {
    const d = st().decks[id];
    if (d.sync) st().toggleSync(id);
    if (d.pitchPos !== 0 || d.pitchRange !== 10) {
      st().setPitchRange(id, 10);
      st().setPitchPos(id, 0);
    }
    if (d.masterTempo) st().toggleMasterTempo(id);
    if (d.loop?.active) st().exitLoop(id);
  }
}

export function normalizeMix(masterVolume = 0.8): void {
  const st = () => getState();
  st().pauseDeck('A');
  st().pauseDeck('B');
  if (st().master.muted) st().toggleMasterMute();
  st().setMasterVolume(masterVolume);
  st().setCrossfader(0);
  for (const id of ['A', 'B'] as DeckId[]) {
    st().setDeckVolume(id, 0.85);
    st().setGain(id, 1);
    for (const band of ['high', 'mid', 'low'] as const) {
      st().setEqBand(id, band, 0);
      if (st().decks[id].kills[band]) st().toggleKill(id, band);
    }
    st().setFilter(id, 0);
    if (st().decks[id].autoTune.enabled) st().setAutoTune(id, { enabled: false });
    disableAllFx(id);
  }
}

/** Active SYNC + MASTER TEMPO sur la paire chargée si les BPM sont disponibles. */
function ensureTempoAlignment(): boolean {
  const st = () => getState();
  if (!st().decks.A.masterTempo) st().toggleMasterTempo('A');
  if (!st().decks.B.masterTempo) st().toggleMasterTempo('B');
  let s = getState();
  const bpmA = s.decks.A.effectiveBpm ?? 0;
  const bpmB = s.decks.B.effectiveBpm ?? 0;
  if (!(bpmA > 0) || !(bpmB > 0)) return false;
  if (Math.abs(bpmA - bpmB) > 0.1 && !s.decks.B.sync) s.toggleSync('B');
  s = getState();
  if (!s.decks.B.sync && Math.abs((s.decks.A.effectiveBpm ?? 0) - (s.decks.B.effectiveBpm ?? 0)) > 0.1) {
    s.toggleSync('B');
  }
  return true;
}

// ---------------------------------------------------------------------------
// Repères suggérés (presets pour les paires de référence, sinon proportionnels)
// ---------------------------------------------------------------------------

const FALLBACK_FRACTIONS = [0.05, 0.32, 0.55, 0.78, 0.93];

function snapToBar(track: TrackItem, sec: number): number {
  const duration = Math.max(0.2, track.duration);
  const clamped = clamp(sec, 0, duration - 0.1);
  if (track.bpm > 48) {
    const barLen = (60 / track.bpm) * 4;
    const first = track.firstBeat || 0;
    const idx = Math.max(0, Math.round((clamped - first) / barLen));
    const snapped = first + idx * barLen;
    if (snapped >= 0 && snapped < duration - 0.1) return snapped;
  }
  return clamped;
}

export function suggestedMarkersForDeck(deckId: DeckId): number[] {
  const s = getState();
  const track = s.tracks.find((t) => t.id === s.decks[deckId].trackId);
  if (!track || track.duration <= 0.2) return [];
  const match = matchAnyRole(track.name);
  let raw: number[];
  if (match) {
    const asset = getTutorialAsset(match.pairId, match.role);
    const close = Math.abs(track.duration - asset.refDuration) / asset.refDuration < 0.12;
    raw = close
      ? asset.markers.map((m) => m * (track.duration / asset.refDuration))
      : FALLBACK_FRACTIONS.map((f) => f * track.duration);
  } else {
    raw = FALLBACK_FRACTIONS.map((f) => f * track.duration);
  }
  const snapped = raw.map((sec) => snapToBar(track, sec));
  return snapped.filter(
    (t, i) => t >= 0 && t < track.duration - 0.15 && (i === 0 || t > snapped[i - 1] + 0.15),
  );
}

export function applySuggestedHotCues(
  deckId: DeckId,
  opts: { count?: number; clear?: boolean; setCue?: boolean } = {},
): number[] {
  const markers = suggestedMarkersForDeck(deckId);
  if (markers.length === 0) return [];
  const st = () => getState();
  if (opts.clear) st().hotCueClearAll(deckId);
  const limit = Math.min(opts.count ?? markers.length, markers.length, 8);
  for (let i = 0; i < limit; i++) st().placeHotCueAt(deckId, i, markers[i]);
  if (opts.setCue !== false && markers[0] != null) st().setDeckCuePoint(deckId, markers[0]);
  return markers;
}

export function getEntryTime(deckId: DeckId): number {
  const s = getState();
  const hc = s.decks[deckId].hotCues[0];
  if (hc != null) return hc;
  const markers = suggestedMarkersForDeck(deckId);
  if (markers.length > 0) return markers[0];
  const track = s.tracks.find((t) => t.id === s.decks[deckId].trackId);
  return track && track.firstBeat > 0.05 ? track.firstBeat : 0;
}

/** Point de bascule du parcours rapide : 8 mesures après le départ, dans la fenêtre 0–30 s. */
export function getQuickCutTime(deckId: DeckId = 'A'): number {
  const s = getState();
  const track = s.tracks.find((t) => t.id === s.decks[deckId].trackId);
  if (!track || track.duration <= 0.3) return 0;
  const duration = track.duration;
  const maxCut = Math.min(30, Math.max(0.8, duration * 0.75));
  if (track.bpm > 48) {
    const bar = (60 / track.bpm) * 4;
    const first = track.firstBeat || 0;
    const candidate = first + 8 * bar;
    const target = Math.min(candidate, maxCut);
    const bars = Math.max(1, Math.floor((Math.max(0, target - first)) / bar));
    let t = first + bars * bar;
    if (t > 30) t = 30;
    if (t > duration - 0.2) t = Math.max(0.2, duration * 0.5);
    if (t < 0.3) t = Math.max(0.3, Math.min(maxCut, 1));
    return t;
  }
  return Math.min(30, Math.max(0.5, duration * 0.5));
}

/** Point de bascule du parcours complet : break de Standard (A) / break d'Aurora (B). */
export function getFullBasculeTime(deckId: DeckId): number {
  const markers = suggestedMarkersForDeck(deckId);
  if (markers.length === 0) return 0;
  if (deckId === 'A') return markers[Math.min(1, markers.length - 1)] ?? 0;
  return markers[Math.min(2, markers.length - 1)] ?? 0;
}

/** Place des repères de transition pour la paire Pirate Drop → Korean. */
export function applyThirdMarkers(): void {
  const st = () => getState();
  const mA = suggestedMarkersForDeck('A');
  if (mA.length > 0) {
    const out = mA[2] ?? mA[mA.length - 1] ?? 0;
    const orderedA = [out, ...mA.filter((m) => Math.abs(m - out) > 0.05)];
    st().hotCueClearAll('A');
    orderedA.slice(0, 8).forEach((t, i) => st().placeHotCueAt('A', i, t));
    st().setDeckCuePoint('A', out);
  }
  const mB = suggestedMarkersForDeck('B');
  if (mB.length > 0) {
    const entry = mB[0] ?? 0;
    st().hotCueClearAll('B');
    mB.slice(0, 8).forEach((t, i) => st().placeHotCueAt('B', i, t));
    st().setDeckCuePoint('B', entry);
  }
}

export function getThirdOutTime(): number {
  const s = getState();
  const hc = s.decks.A.hotCues[0];
  if (hc != null) return hc;
  const markers = suggestedMarkersForDeck('A');
  if (markers.length >= 3) return markers[2];
  if (markers.length > 0) return markers[markers.length - 1];
  const track = s.tracks.find((t) => t.id === s.decks.A.trackId);
  return track ? track.duration * 0.68 : 0;
}

export function getThirdInTime(): number {
  const s = getState();
  const hc = s.decks.B.hotCues[0];
  if (hc != null) return hc;
  const markers = suggestedMarkersForDeck('B');
  return markers[0] ?? 0;
}

// ---------------------------------------------------------------------------
// Actions de démo / auto-apply
// ---------------------------------------------------------------------------

export async function demoLoadPair(pairId: TutorialPairId): Promise<void> {
  await ensureAudioReady();
  const res = await ensureTutorialPair(pairId);
  if (!res.ok) throw new Error(res.error ?? 'Impossible de charger les deux morceaux.');
  if (res.usedFallback) {
    getState().pushToast(
      'info',
      'Versions du projet indisponibles : utilisation des morceaux importés localement.',
    );
  }
  resetDeckTuning();
  const st = () => getState();
  st().pauseDeck('A');
  st().pauseDeck('B');
  st().setCrossfader(0);
  st().seekDeck('A', 0);
  st().seekDeck('B', 0);
}

export async function demoLevelsAndListen(ctx: TutorialDemoContext): Promise<void> {
  await ensureAudioReady();
  const res = await ensureTutorialPair(ctx.pairId);
  if (!res.ok) throw new Error(res.error ?? 'Impossible de charger les deux morceaux.');
  normalizeMix(0.72);
  const st = () => getState();

  st().setCrossfader(0);
  st().seekDeck('A', 0);
  st().playDeck('A');
  ctx.setFlag('aStarted');
  ctx.setFlag('heardA');
  ctx.setFlag('crossfaderLeft');
  await ctx.wait(650);
  st().pauseDeck('A');

  st().setCrossfader(1);
  st().seekDeck('B', 0);
  st().playDeck('B');
  ctx.setFlag('bStarted');
  ctx.setFlag('heardB');
  ctx.setFlag('crossfaderRight');
  await ctx.wait(650);
  st().pauseDeck('B');

  st().seekDeck('A', 0);
  st().seekDeck('B', 0);
  st().setCrossfader(0);
}

export async function demoQuickMark(ctx: TutorialDemoContext): Promise<void> {
  await ensureAudioReady();
  const res = await ensureTutorialPair(ctx.pairId);
  if (!res.ok) throw new Error(res.error ?? 'Impossible de charger les deux morceaux.');
  const st = () => getState();
  const cut = getQuickCutTime('A');
  st().pauseDeck('A');
  st().pauseDeck('B');
  st().placeHotCueAt('A', 0, cut);
  st().placeHotCueAt('B', 0, cut);
  st().setDeckCuePoint('A', 0);
  st().setDeckCuePoint('B', 0);
  st().setCrossfader(0);
  st().seekDeck('A', 0);
  st().seekDeck('B', 0);
  ctx.setFlag('crossfaderLeft');
}

export async function demoAlignTempo(ctx: TutorialDemoContext): Promise<void> {
  await ensureAudioReady();
  const res = await ensureTutorialPair(ctx.pairId);
  if (!res.ok) throw new Error(res.error ?? 'Impossible de charger les deux morceaux.');
  if (!ensureTempoAlignment()) {
    throw new Error('BPM non détecté : saisis-le via « BPM ORIG. » dans PITCH avant de synchroniser.');
  }
}

export async function demoQuickTransition(ctx: TutorialDemoContext): Promise<void> {
  await ensureAudioReady();
  const res = await ensureTutorialPair(ctx.pairId);
  if (!res.ok) throw new Error(res.error ?? 'Impossible de charger les deux morceaux.');
  const st = () => getState();
  disableAllFx('A');
  disableAllFx('B');
  ensureTempoAlignment();

  let cut = st().decks.A.hotCues[0];
  if (cut == null || cut > 30) {
    cut = getQuickCutTime('A');
    st().placeHotCueAt('A', 0, cut);
  }
  if (st().decks.B.hotCues[0] == null) st().placeHotCueAt('B', 0, cut);

  st().pauseDeck('A');
  st().pauseDeck('B');
  if (st().master.muted) st().toggleMasterMute();
  if (st().master.volume <= 0.05) st().setMasterVolume(0.72);
  if (st().decks.A.volume < 0.3) st().setDeckVolume('A', 0.85);
  if (st().decks.B.volume < 0.3) st().setDeckVolume('B', 0.85);

  const pre = Math.max(0, cut - 0.45);
  st().setCrossfader(0);
  st().seekDeck('A', pre);
  st().seekDeck('B', pre);

  st().selectFx('echo');
  st().setPadBank(0);
  st().updateDeckFx('A', { intensity: 0.45, level: 0.7 }, 'echo');

  st().playDeck('A');
  ctx.setFlag('aStarted');
  ctx.setFlag('heardA');
  ctx.setFlag('crossfaderLeft');
  await ctx.wait(200);

  st().playDeck('B');
  ctx.setFlag('bStarted');
  ctx.setFlag('heardB');
  st().setFxEnabledForDeck('A', 'echo', true);
  ctx.setFlag('fxTriggered');
  await ctx.wait(250);
  st().setCrossfader(0.5);
  await ctx.wait(100);
  st().setCrossfader(1);
  ctx.setFlag('crossfaderRight');

  st().pauseDeck('A');
  await ctx.wait(250);
  st().setFxEnabledForDeck('A', 'echo', false);
  await ctx.wait(200);
  st().pauseDeck('B');
  st().seekDeck('A', cut);
  st().seekDeck('B', cut);
  st().setCrossfader(1);
}

export async function demoCompareFinal(ctx: TutorialDemoContext): Promise<void> {
  await ensureAudioReady();
  const res = await ensureTutorialPair(ctx.pairId);
  if (!res.ok) throw new Error(res.error ?? 'Impossible de charger les deux morceaux.');
  const st = () => getState();
  disableAllFx('A');
  disableAllFx('B');
  if (st().master.muted) st().toggleMasterMute();
  if (st().master.volume < 0.3) st().setMasterVolume(0.72);
  if (st().decks.A.volume < 0.3) st().setDeckVolume('A', 0.85);
  if (st().decks.B.volume < 0.3) st().setDeckVolume('B', 0.85);

  const cut = st().decks.A.hotCues[0] != null && st().decks.A.hotCues[0]! <= 30
    ? st().decks.A.hotCues[0]!
    : getQuickCutTime('A');
  st().pauseDeck('A');
  st().pauseDeck('B');

  st().setCrossfader(0);
  st().seekDeck('A', 0);
  st().playDeck('A');
  ctx.setFlag('aStarted');
  ctx.setFlag('heardA');
  ctx.setFlag('crossfaderLeft');
  await ctx.wait(500);
  st().pauseDeck('A');

  st().setCrossfader(1);
  st().seekDeck('B', cut);
  st().playDeck('B');
  ctx.setFlag('bStarted');
  ctx.setFlag('heardB');
  ctx.setFlag('crossfaderRight');
  await ctx.wait(650);
  st().pauseDeck('B');

  st().seekDeck('B', cut);
  st().setCrossfader(1);
}

/** Parcours 1 : démo finale — joue réellement les 30 premières secondes (0–30 s). */
export async function demoFinalQuick(ctx: TutorialDemoContext): Promise<void> {
  await ensureAudioReady();
  const res = await ensureTutorialPair(ctx.pairId);
  if (!res.ok) throw new Error(res.error ?? 'Impossible de charger les deux morceaux.');
  const st = () => getState();
  ensureTempoAlignment();
  normalizeMix(0.74);

  const trackA = st().tracks.find((t) => t.id === st().decks.A.trackId);
  const trackB = st().tracks.find((t) => t.id === st().decks.B.trackId);
  const windowSec = Math.max(1, Math.min(30, trackA?.duration ?? 30, trackB?.duration ?? 30));
  const cutRaw = getQuickCutTime('A');
  const cut = Math.min(cutRaw, Math.max(0.5, windowSec - 0.5));
  st().placeHotCueAt('A', 0, cut);
  st().placeHotCueAt('B', 0, cut);

  const oldCurve = st().master.curve;
  st().setCrossfaderCurve(0.05);
  st().setCrossfader(0);
  st().seekDeck('A', 0);
  st().seekDeck('B', 0);

  st().selectFx('echo');
  st().setPadBank(0);
  st().updateDeckFx('A', { intensity: 0.45, level: 0.72 }, 'echo');

  const t0 = performance.now();
  st().playDeck('A');
  // Aurora démarre en silence depuis 0 s : au moment de la bascule elle est exactement au même instant.
  st().playDeck('B');
  ctx.setFlag('aStarted');
  ctx.setFlag('bStarted');
  ctx.setFlag('heardA');
  ctx.setFlag('heardB');
  ctx.setFlag('crossfaderLeft');

  try {
    await waitUntilElapsed(t0, Math.max(0, cut - 0.35), ctx);
    st().setFxEnabledForDeck('A', 'echo', true);
    ctx.setFlag('fxTriggered');
    await waitUntilElapsed(t0, cut, ctx);
    await smoothCrossfade(ctx, {
      from: 0,
      to: 1,
      ms: 420,
      steps: 24,
      onStep: (e) => st().setCrossfader(e),
    });
    ctx.setFlag('crossfaderRight');
    st().pauseDeck('A');
    await waitUntilElapsed(t0, Math.min(windowSec, cut + 0.8), ctx);
    st().setFxEnabledForDeck('A', 'echo', false);
    await waitUntilElapsed(t0, windowSec, ctx);
  } finally {
    st().pauseDeck('A');
    st().pauseDeck('B');
    disableAllFx('A');
    disableAllFx('B');
    st().setCrossfaderCurve(oldCurve);
  }

  if (!ctx.signal.aborted) {
    st().seekDeck('A', cut);
    st().seekDeck('B', cut);
    st().setCrossfader(1);
  }
}

export async function demoFullMarkers(ctx: TutorialDemoContext): Promise<void> {
  await ensureAudioReady();
  const res = await ensureTutorialPair(ctx.pairId);
  if (!res.ok) throw new Error(res.error ?? 'Impossible de charger les deux morceaux.');
  resetDeckTuning();
  normalizeMix(0.8);
  const st = () => getState();
  applySuggestedHotCues('A', { clear: true, setCue: false });
  applySuggestedHotCues('B', { clear: true, setCue: true });
  st().setDeckCuePoint('A', 0);
  st().pauseDeck('A');
  st().pauseDeck('B');
  st().seekDeck('A', 0);
  st().seekDeck('B', 0);
}

export async function demoFullIntro(ctx: TutorialDemoContext): Promise<void> {
  await ensureAudioReady();
  const res = await ensureTutorialPair(ctx.pairId);
  if (!res.ok) throw new Error(res.error ?? 'Impossible de charger les deux morceaux.');
  normalizeMix(0.8);
  const st = () => getState();
  st().setCrossfader(0);
  st().seekDeck('A', 0);
  st().playDeck('A');
  ctx.setFlag('aStarted');
  ctx.setFlag('heardA');
  ctx.setFlag('crossfaderLeft');
  await ctx.wait(850);
  st().pauseDeck('A');
  st().setCrossfader(0);
}

export async function demoFullPrepareSwap(ctx: TutorialDemoContext): Promise<void> {
  await ensureAudioReady();
  const res = await ensureTutorialPair(ctx.pairId);
  if (!res.ok) throw new Error(res.error ?? 'Impossible de charger les deux morceaux.');
  const st = () => getState();
  if (st().decks.B.hotCues[0] == null) applySuggestedHotCues('B', { setCue: false });
  const bPos = getFullBasculeTime('B');
  st().pauseDeck('B');
  st().seekDeck('B', bPos);
  st().setDeckCuePoint('B', bPos);

  st().selectFx('echo');
  st().setPadBank(0);
  st().setEqBand('A', 'low', -0.55);
  st().updateDeckFx('A', { intensity: 0.5, level: 0.7 }, 'echo');
  st().setFxEnabledForDeck('A', 'echo', true);
  ctx.setFlag('fxTriggered');
}

export async function demoFullDropSwap(ctx: TutorialDemoContext): Promise<void> {
  await ensureAudioReady();
  const res = await ensureTutorialPair(ctx.pairId);
  if (!res.ok) throw new Error(res.error ?? 'Impossible de charger les deux morceaux.');
  const st = () => getState();
  if (st().decks.B.hotCues[0] == null) applySuggestedHotCues('B', { setCue: false });

  st().pauseDeck('A');
  st().pauseDeck('B');
  if (st().master.muted) st().toggleMasterMute();
  if (st().master.volume < 0.1) st().setMasterVolume(0.75);
  if (st().decks.A.volume < 0.3) st().setDeckVolume('A', 0.85);
  if (st().decks.B.volume < 0.3) st().setDeckVolume('B', 0.85);

  const aPos = getFullBasculeTime('A');
  const bPos = getFullBasculeTime('B');
  st().setCrossfader(0);
  st().seekDeck('A', aPos);
  st().seekDeck('B', bPos);

  st().selectFx('echo');
  st().setPadBank(0);
  if (!st().decks.A.fx.echo.enabled) {
    st().updateDeckFx('A', { intensity: 0.5, level: 0.7 }, 'echo');
    st().setFxEnabledForDeck('A', 'echo', true);
  }
  st().setEqBand('A', 'low', -0.55);
  ctx.setFlag('fxTriggered');

  st().playDeck('A');
  ctx.setFlag('aStarted');
  ctx.setFlag('heardA');
  ctx.setFlag('crossfaderLeft');
  await ctx.wait(420);

  st().playDeck('B');
  ctx.setFlag('bStarted');
  ctx.setFlag('heardB');
  await ctx.wait(160);
  for (const v of [0.25, 0.5, 0.75, 1]) {
    st().setCrossfader(v);
    await ctx.wait(110);
  }
  ctx.setFlag('crossfaderRight');

  st().pauseDeck('A');
  st().setFxEnabledForDeck('A', 'echo', false);
  st().setEqBand('A', 'low', 0);
  await ctx.wait(420);
  st().pauseDeck('B');
  st().seekDeck('B', bPos);
  st().setCrossfader(1);
}

export async function demoFullLevels(ctx: TutorialDemoContext): Promise<void> {
  await ensureAudioReady();
  const res = await ensureTutorialPair(ctx.pairId);
  if (!res.ok) throw new Error(res.error ?? 'Impossible de charger les deux morceaux.');
  const st = () => getState();
  if (st().master.muted) st().toggleMasterMute();
  st().setMasterVolume(0.72);
  st().setGain('B', 0.9);
  st().setGain('A', 0.95);
  st().setDeckVolume('A', 0.8);
  st().setDeckVolume('B', 0.8);
  st().pauseDeck('A');
  st().setCrossfader(1);
  ctx.setFlag('crossfaderRight');
  if (st().decks.B.trackId) {
    st().playDeck('B');
    ctx.setFlag('bStarted');
    ctx.setFlag('heardB');
    await ctx.wait(650);
    st().pauseDeck('B');
  }
}

export async function demoFullOutro(ctx: TutorialDemoContext): Promise<void> {
  await ensureAudioReady();
  const res = await ensureTutorialPair(ctx.pairId);
  if (!res.ok) throw new Error(res.error ?? 'Impossible de charger les deux morceaux.');
  const st = () => getState();
  disableAllFx('A');
  disableAllFx('B');
  st().pauseDeck('A');
  if (st().master.muted) st().toggleMasterMute();
  st().setCrossfader(1);
  ctx.setFlag('crossfaderRight');

  const track = st().tracks.find((t) => t.id === st().decks.B.trackId);
  const markers = suggestedMarkersForDeck('B');
  const outro = markers[markers.length - 1] ?? 0;
  const dur = track?.duration ?? 0;
  const startPos = clamp(outro, 0, Math.max(0, dur - 2));
  st().seekDeck('B', startPos);
  st().setDeckVolume('B', 0.85);
  st().setGain('B', 1);
  st().playDeck('B');
  ctx.setFlag('bStarted');
  ctx.setFlag('heardB');
  await ctx.wait(850);
  st().pauseDeck('B');
  st().setCrossfader(1);
}

/** Parcours 2 : démo finale — joue tout le morceau, de Standard jusqu'à la fin d'Aurora. */
export async function demoFinalFull(ctx: TutorialDemoContext): Promise<void> {
  await ensureAudioReady();
  const res = await ensureTutorialPair(ctx.pairId);
  if (!res.ok) throw new Error(res.error ?? 'Impossible de charger les deux morceaux.');
  const st = () => getState();
  ensureTempoAlignment();
  normalizeMix(0.74);
  applySuggestedHotCues('A', { setCue: false });
  applySuggestedHotCues('B', { setCue: false });

  const trackB = st().tracks.find((t) => t.id === st().decks.B.trackId);
  const aPos = getFullBasculeTime('A');
  const bPos = getFullBasculeTime('B');
  const fadeMs = 2400;
  const fadeSec = fadeMs / 1000;
  const startBAt = Math.max(0, aPos - fadeSec);
  const bStartPos = Math.max(0, bPos - fadeSec);
  const remainingB = Math.max(1, (trackB?.duration ?? bPos + 30) - bStartPos);
  const oldCurve = st().master.curve;
  const oldFilterB = st().decks.B.filter;

  st().setCrossfaderCurve(0.05);
  st().setCrossfader(0);
  st().seekDeck('A', 0);
  st().selectFx('echo');
  st().setPadBank(0);
  st().updateDeckFx('A', { intensity: 0.45, level: 0.72 }, 'echo');

  const t0 = performance.now();
  st().playDeck('A');
  ctx.setFlag('aStarted');
  ctx.setFlag('heardA');
  ctx.setFlag('crossfaderLeft');

  try {
    // Toute l'intro/montée de Standard est réellement jouée.
    await waitUntilElapsed(t0, startBAt, ctx);
    st().seekDeck('B', bStartPos);
    st().setFilter('B', 0.35);
    st().playDeck('B');
    ctx.setFlag('bStarted');
    ctx.setFlag('heardB');

    await waitUntilElapsed(t0, aPos, ctx);
    st().setFxEnabledForDeck('A', 'echo', true);
    ctx.setFlag('fxTriggered');
    await smoothCrossfade(ctx, {
      from: 0,
      to: 1,
      ms: fadeMs,
      steps: 36,
      onStep: (eased, raw) => {
        st().setCrossfader(eased);
        st().setEqBand('A', 'low', -0.55 * Math.min(1, raw * 1.15));
        st().setFilter('B', Math.max(0, 0.35 * (1 - Math.min(1, raw * 1.2))));
      },
    });
    ctx.setFlag('crossfaderRight');
    st().pauseDeck('A');
    st().setFilter('B', 0);

    await ctx.wait(1300);
    st().setFxEnabledForDeck('A', 'echo', false);
    st().setEqBand('A', 'low', 0);

    // Aurora continue jusqu'à la fin réelle du morceau.
    await waitForDeckEnd('B', ctx, remainingB * 1000 + 8000);
  } finally {
    st().pauseDeck('A');
    st().pauseDeck('B');
    disableAllFx('A');
    disableAllFx('B');
    st().setEqBand('A', 'low', 0);
    st().setFilter('B', oldFilterB);
    st().setCrossfaderCurve(oldCurve);
  }

  if (!ctx.signal.aborted) {
    st().seekDeck('A', aPos);
    st().seekDeck('B', bPos);
    st().setCrossfader(1);
  }
}

// ---------------------------------------------------------------------------
// Parcours 3 : Pirate Drop → Korean
// ---------------------------------------------------------------------------

export async function demoThirdMark(ctx: TutorialDemoContext): Promise<void> {
  await ensureAudioReady();
  const res = await ensureTutorialPair(ctx.pairId);
  if (!res.ok) throw new Error(res.error ?? 'Impossible de charger les deux morceaux.');
  const st = () => getState();
  applyThirdMarkers();
  st().pauseDeck('A');
  st().pauseDeck('B');
  const out = getThirdOutTime();
  const entry = getThirdInTime();
  st().setCrossfader(0);
  st().seekDeck('A', out);
  st().seekDeck('B', entry);
}

export async function demoThirdTransition(ctx: TutorialDemoContext): Promise<void> {
  await ensureAudioReady();
  const res = await ensureTutorialPair(ctx.pairId);
  if (!res.ok) throw new Error(res.error ?? 'Impossible de charger les deux morceaux.');
  const st = () => getState();
  ensureTempoAlignment();
  disableAllFx('A');
  disableAllFx('B');
  if (st().decks.A.hotCues[0] == null || st().decks.B.hotCues[0] == null) applyThirdMarkers();

  st().pauseDeck('A');
  st().pauseDeck('B');
  if (st().master.muted) st().toggleMasterMute();
  if (st().master.volume <= 0.05) st().setMasterVolume(0.72);
  if (st().decks.A.volume < 0.3) st().setDeckVolume('A', 0.85);
  if (st().decks.B.volume < 0.3) st().setDeckVolume('B', 0.85);

  const out = getThirdOutTime();
  const entry = getThirdInTime();
  const fadeMs = 2400;
  const fadeSec = fadeMs / 1000;
  const pre = Math.max(0, out - fadeSec - 0.5);
  const oldCurve = st().master.curve;
  const oldFilterB = st().decks.B.filter;
  st().setCrossfaderCurve(0.05);
  st().setCrossfader(0);
  st().seekDeck('A', pre);
  st().seekDeck('B', entry);

  st().selectFx('echo');
  st().setPadBank(0);
  st().updateDeckFx('A', { intensity: 0.5, level: 0.72 }, 'echo');

  st().playDeck('A');
  ctx.setFlag('aStarted');
  ctx.setFlag('heardA');
  ctx.setFlag('crossfaderLeft');

  try {
    await ctx.wait(450);
    st().setFilter('B', 0.4);
    st().playDeck('B');
    ctx.setFlag('bStarted');
    ctx.setFlag('heardB');
    await ctx.wait(150);
    st().setFxEnabledForDeck('A', 'echo', true);
    ctx.setFlag('fxTriggered');

    await smoothCrossfade(ctx, {
      from: 0,
      to: 1,
      ms: fadeMs,
      steps: 32,
      onStep: (eased, raw) => {
        st().setCrossfader(eased);
        st().setEqBand('A', 'low', -0.6 * Math.min(1, raw * 1.15));
        st().setFilter('B', Math.max(0, 0.4 * (1 - Math.min(1, raw * 1.2))));
      },
    });
    ctx.setFlag('crossfaderRight');
    st().pauseDeck('A');
    st().setFilter('B', 0);

    await ctx.wait(850);
    st().setFxEnabledForDeck('A', 'echo', false);
    st().setEqBand('A', 'low', 0);
    await ctx.wait(250);
  } finally {
    st().pauseDeck('A');
    st().pauseDeck('B');
    disableAllFx('A');
    disableAllFx('B');
    st().setFilter('B', oldFilterB);
    st().setEqBand('A', 'low', 0);
    st().setCrossfaderCurve(oldCurve);
  }

  if (!ctx.signal.aborted) {
    st().seekDeck('A', out);
    st().seekDeck('B', entry);
    st().setCrossfader(1);
  }
}

export async function demoThirdOutro(ctx: TutorialDemoContext): Promise<void> {
  await ensureAudioReady();
  const res = await ensureTutorialPair(ctx.pairId);
  if (!res.ok) throw new Error(res.error ?? 'Impossible de charger les deux morceaux.');
  const st = () => getState();
  disableAllFx('A');
  disableAllFx('B');
  st().pauseDeck('A');
  if (st().master.muted) st().toggleMasterMute();
  st().setCrossfader(1);
  ctx.setFlag('crossfaderRight');
  const entry = getThirdInTime();
  st().seekDeck('B', entry);
  st().setDeckVolume('B', 0.85);
  st().setGain('B', 1);
  st().seekDeck('A', getThirdOutTime());
  st().playDeck('B');
  ctx.setFlag('bStarted');
  ctx.setFlag('heardB');
  await ctx.wait(750);
  st().pauseDeck('B');
  st().seekDeck('B', entry);
  st().setCrossfader(1);
}

/** Parcours 3 : démo finale — joue tout Pirate Drop puis Korean jusqu'à la fin, avec fondu progressif. */
export async function demoFinalThird(ctx: TutorialDemoContext): Promise<void> {
  await ensureAudioReady();
  const res = await ensureTutorialPair(ctx.pairId);
  if (!res.ok) throw new Error(res.error ?? 'Impossible de charger les deux morceaux.');
  const st = () => getState();
  ensureTempoAlignment();
  normalizeMix(0.74);
  applyThirdMarkers();

  const trackB = st().tracks.find((t) => t.id === st().decks.B.trackId);
  const out = getThirdOutTime();
  const entry = getThirdInTime();
  const fadeMs = 3200;
  const fadeSec = fadeMs / 1000;
  const bLeadSec = 0.8;
  const fadeStartAt = Math.max(0, out - fadeSec);
  const startBAt = Math.max(0, fadeStartAt - bLeadSec);
  const oldCurve = st().master.curve;
  const oldFilterB = st().decks.B.filter;
  const remainingB = Math.max(1, (trackB?.duration ?? entry + 60) - entry);

  st().setCrossfaderCurve(0.05);
  st().setCrossfader(0);
  st().seekDeck('A', 0);
  st().selectFx('echo');
  st().setPadBank(0);
  st().updateDeckFx('A', { intensity: 0.5, level: 0.72 }, 'echo');

  const t0 = performance.now();
  st().playDeck('A');
  ctx.setFlag('aStarted');
  ctx.setFlag('heardA');
  ctx.setFlag('crossfaderLeft');

  try {
    // Toute la partie Pirate Drop avant la transition est réellement jouée.
    await waitUntilElapsed(t0, startBAt, ctx);
    st().seekDeck('B', entry);
    st().setFilter('B', 0.45);
    st().playDeck('B');
    ctx.setFlag('bStarted');
    ctx.setFlag('heardB');

    await waitUntilElapsed(t0, fadeStartAt, ctx);
    st().setFxEnabledForDeck('A', 'echo', true);
    ctx.setFlag('fxTriggered');
    await smoothCrossfade(ctx, {
      from: 0,
      to: 1,
      ms: fadeMs,
      steps: 40,
      onStep: (eased, raw) => {
        st().setCrossfader(eased);
        st().setEqBand('A', 'low', -0.6 * Math.min(1, raw * 1.1));
        st().setFilter('B', Math.max(0, 0.45 * (1 - Math.min(1, raw * 1.15))));
      },
    });
    ctx.setFlag('crossfaderRight');
    st().setEqBand('A', 'low', -0.6);
    st().setFilter('B', 0);
    st().pauseDeck('A');

    // Queue d'écho sur Pirate Drop avant extinction complète.
    await ctx.wait(1500);
    st().setFxEnabledForDeck('A', 'echo', false);
    st().setEqBand('A', 'low', 0);

    // Korean continue jusqu'à la fin réelle du morceau.
    await waitForDeckEnd('B', ctx, remainingB * 1000 + 8000);
  } finally {
    st().pauseDeck('A');
    st().pauseDeck('B');
    disableAllFx('A');
    disableAllFx('B');
    st().setFilter('B', oldFilterB);
    st().setEqBand('A', 'low', 0);
    st().setCrossfaderCurve(oldCurve);
  }

  if (!ctx.signal.aborted) {
    st().seekDeck('A', out);
    st().seekDeck('B', entry);
    st().setCrossfader(1);
  }
}
