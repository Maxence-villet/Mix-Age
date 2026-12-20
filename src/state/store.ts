import { create } from 'zustand';
import { getEngine } from '../audio/engine';
import { analyzeAudioFile } from '../audio/analysis';
import { clearDecoded, putDecoded, removeDecoded, takeDecoded } from '../audio/decodeCache';
import { FX_TYPES, PAD_BANKS, createDeckFxState } from '../fx/fxDefs';
import type {
  AutoTuneState,
  DeckId,
  DeckState,
  DockTab,
  FxState,
  FxType,
  MasterState,
  MobileTab,
  ToastItem,
  TrackItem,
} from '../types';
import { HOT_CUE_COLORS, PITCH_RANGES, clamp, frac } from '../types';

export interface FxPatch {
  intensity?: number;
  level?: number;
  params?: Record<string, number>;
}

export interface UiState {
  mobileTab: MobileTab;
  dockTab: DockTab;
  engineError: string | null;
  audioReady: boolean;
  fullscreen: boolean;
}

export interface AppState {
  tracks: TrackItem[];
  decks: Record<DeckId, DeckState>;
  master: MasterState;
  fxSelected: FxType;
  fxAssignA: boolean;
  fxAssignB: boolean;
  padBank: number;
  fxFaderKey: string;
  ui: UiState;
  toasts: ToastItem[];

  // --- Général ---
  initAudio: () => Promise<boolean>;
  pushToast: (kind: ToastItem['kind'], message: string) => void;
  dismissToast: (id: number) => void;

  // --- File d'attente ---
  importFiles: (files: File[]) => Promise<void>;
  removeTrack: (id: string) => void;
  clearQueue: () => void;
  moveTrack: (fromIndex: number, toIndex: number) => void;
  loadOnDeck: (deckId: DeckId, trackId: string) => Promise<void>;
  unloadDeck: (deckId: DeckId) => void;

  // --- Transport ---
  toggleDeckPlay: (deckId: DeckId) => void;
  playDeck: (deckId: DeckId) => void;
  pauseDeck: (deckId: DeckId) => void;
  stopDeck: (deckId: DeckId) => void;
  cueDown: (deckId: DeckId) => void;
  cueUp: (deckId: DeckId) => void;
  returnToCue: (deckId: DeckId) => void;
  playFromStart: (deckId: DeckId) => void;
  seekDeck: (deckId: DeckId, sec: number) => void;

  // --- Pitch / tempo / sync ---
  setPitchPos: (deckId: DeckId, pos: number) => void;
  setPitchRange: (deckId: DeckId, range: 6 | 10 | 16 | 100) => void;
  toggleMasterTempo: (deckId: DeckId) => void;
  toggleQuantize: (deckId: DeckId) => void;
  setJogMode: (deckId: DeckId, mode: DeckState['jogMode']) => void;
  setDeckBpm: (deckId: DeckId, bpm: number) => void;
  toggleSync: (deckId: DeckId) => void;
  pitchBend: (deckId: DeckId, dir: -1 | 1, active: boolean) => void;

  // --- Mixage ---
  setEqBand: (deckId: DeckId, band: 'high' | 'mid' | 'low', value: number) => void;
  toggleKill: (deckId: DeckId, band: 'high' | 'mid' | 'low') => void;
  setFilter: (deckId: DeckId, v: number) => void;
  setGain: (deckId: DeckId, v: number) => void;
  setDeckVolume: (deckId: DeckId, v: number) => void;
  toggleCue: (deckId: DeckId) => void;

  // --- Boucles ---
  toggleAutoLoop: (deckId: DeckId, beats: number) => void;
  setLoopIn: (deckId: DeckId) => void;
  setLoopOut: (deckId: DeckId) => void;
  reloop: (deckId: DeckId) => void;
  exitLoop: (deckId: DeckId) => void;
  loopMove: (deckId: DeckId, dir: -1 | 1) => void;
  loopScale: (deckId: DeckId, factor: 0.5 | 2) => void;
  setLoopBeats: (deckId: DeckId, beats: number) => void;

  // --- Hot cues ---
  hotCueTap: (deckId: DeckId, index: number) => void;
  hotCueClear: (deckId: DeckId, index: number) => void;
  hotCueClearAll: (deckId: DeckId) => void;
  /** Place un hot cue à un instant précis (sans déplacer la lecture). */
  placeHotCueAt: (deckId: DeckId, index: number, sec: number) => void;
  /** Place le point CUE du deck à un instant précis. */
  setDeckCuePoint: (deckId: DeckId, sec: number) => void;

  // --- FX ---
  selectFx: (type: FxType) => void;
  toggleFxAssign: (deck: DeckId) => void;
  toggleSelectedFx: () => void;
  updateSelectedFx: (patch: FxPatch) => void;
  setFxEnabledForDeck: (deckId: DeckId, type: FxType, enabled: boolean) => void;
  /** Met à jour l'effet sélectionné (ou `type`) sur un seul deck. */
  updateDeckFx: (deckId: DeckId, patch: FxPatch, type?: FxType) => void;
  toggleFxOnDeck: (deckId: DeckId, type: FxType) => void;
  setPadBank: (bank: number) => void;
  setFxFaderKey: (key: string) => void;

  // --- Auto-Tune ---
  setAutoTune: (deckId: DeckId, patch: Partial<AutoTuneState>) => void;

  // --- Master / casque / général ---
  setMasterVolume: (v: number) => void;
  toggleMasterMute: () => void;
  setCrossfader: (v: number) => void;
  setCrossfaderCurve: (v: number) => void;
  cutCrossfader: (deck: DeckId) => void;
  setCueMix: (v: number) => void;
  setCueVolume: (v: number) => void;
  toggleSplitCue: () => void;
  masterTogglePlay: () => void;
  panic: () => void;
  resetTable: () => void;
  toggleFullscreen: () => Promise<void>;

  // --- UI ---
  setMobileTab: (tab: MobileTab) => void;
  setDockTab: (tab: DockTab) => void;
}

// ---------------------------------------------------------------------------
// État initial (aucune persistance : tout est perdu au rechargement)
// ---------------------------------------------------------------------------

function createDeckState(): DeckState {
  return {
    trackId: null,
    loading: false,
    playing: false,
    rate: 1,
    pitchPos: 0,
    pitchRange: 10,
    masterTempo: false,
    sync: false,
    quantize: true,
    jogMode: 'vinyl',
    cuePoint: 0,
    loop: null,
    lastLoop: null,
    loopIn: null,
    hotCues: Array(8).fill(null),
    eq: { high: 0, mid: 0, low: 0 },
    kills: { high: false, mid: false, low: false },
    filter: 0,
    gain: 1,
    volume: 0.85,
    cueOn: false,
    fx: createDeckFxState(),
    autoTune: { enabled: false, key: 0, scale: 'major', strength: 0.8, speed: 0.5 },
    effectiveBpm: null,
  };
}

function createMasterState(): MasterState {
  return {
    volume: 0.8,
    crossfader: 0.5,
    curve: 0.35,
    cueMix: 0,
    cueVolume: 0.7,
    splitCue: false,
    muted: false,
  };
}

let toastSeq = 1;
let trackSeq = 1;

function getTrackFrom(state: Pick<AppState, 'tracks'>, trackId: string | null): TrackItem | null {
  if (!trackId) return null;
  return state.tracks.find((t) => t.id === trackId) ?? null;
}

function computeEffectiveBpm(track: TrackItem | null, rate: number): number | null {
  if (!track || track.bpm <= 0) return null;
  return track.bpm * rate;
}

function computePitchForRate(
  targetRate: number,
  currentRange: 6 | 10 | 16 | 100,
): { pos: number; range: 6 | 10 | 16 | 100; rate: number } {
  const needed = Math.abs(targetRate - 1) * 100;
  let range = currentRange;
  if (needed > range) {
    const found = PITCH_RANGES.find((r) => r >= needed);
    range = found ?? 100;
  }
  const pos = clamp((targetRate - 1) / (range / 100), -1, 1);
  const rate = clamp(1 + pos * (range / 100), 0.01, 4);
  return { pos, range, rate };
}

function disableAllFx(fx: Record<FxType, FxState>): Record<FxType, FxState> {
  const out = {} as Record<FxType, FxState>;
  for (const type of FX_TYPES) {
    out[type] = { ...fx[type], enabled: false };
  }
  return out;
}

function resetDeckTransport(deck: DeckState): DeckState {
  return {
    ...deck,
    loading: false,
    playing: false,
    rate: 1,
    pitchPos: 0,
    masterTempo: false,
    sync: false,
    cuePoint: 0,
    loop: null,
    lastLoop: null,
    loopIn: null,
    hotCues: Array(8).fill(null),
    autoTune: { ...deck.autoTune, enabled: false },
    fx: disableAllFx(deck.fx),
    effectiveBpm: null,
  };
}

export const useAppStore = create<AppState>()((set, get) => {
  const pushToast = (kind: ToastItem['kind'], message: string): void => {
    const id = toastSeq++;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, message }] }));
    window.setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 4500);
  };

  const safeDeck = (id: DeckId) => {
    try {
      return getEngine().deck(id);
    } catch {
      return null;
    }
  };

  const getDeckPos = (deckId: DeckId): number => {
    const c = safeDeck(deckId);
    if (c) return c.getPosition();
    return 0;
  };

  const getDeckDuration = (deckId: DeckId): number => {
    const c = safeDeck(deckId);
    if (c && c.isLoaded()) return c.duration;
    const track = getTrackFrom(get(), get().decks[deckId].trackId);
    return track?.duration ?? 0;
  };

  const beatDurForFx = (deckId: DeckId): number => {
    const s = get();
    const deck = s.decks[deckId];
    const track = getTrackFrom(s, deck.trackId);
    const bpm = track && track.bpm > 0 ? track.bpm * deck.rate : 120;
    return 60 / bpm;
  };

  const applyFxBeatDur = (deckId: DeckId): void => {
    const c = safeDeck(deckId);
    if (c) c.setFxBeatDur(beatDurForFx(deckId));
  };

  /** Recale le tempo d'un deck synchronisé sur l'autre deck (sans toucher à sa phase). */
  const syncDeckToOther = (deckId: DeckId): void => {
    const s = get();
    const deck = s.decks[deckId];
    const otherId: DeckId = deckId === 'A' ? 'B' : 'A';
    const other = s.decks[otherId];
    const track = getTrackFrom(s, deck.trackId);
    const otherTrack = getTrackFrom(s, other.trackId);
    if (!track || track.bpm <= 0 || !otherTrack || other.effectiveBpm == null) return;
    const targetRate = clamp(other.effectiveBpm / track.bpm, 0.01, 4);
    const calc = computePitchForRate(targetRate, deck.pitchRange);
    if (Math.abs(calc.rate - deck.rate) < 0.0002 && calc.range === deck.pitchRange) return;
    const effectiveBpm = track.bpm * calc.rate;
    set((st) => ({
      decks: {
        ...st.decks,
        [deckId]: { ...st.decks[deckId], pitchPos: calc.pos, pitchRange: calc.range, rate: calc.rate, effectiveBpm },
      },
    }));
    const c = safeDeck(deckId);
    if (c) c.setBaseRate(calc.rate);
    applyFxBeatDur(deckId);
  };

  /** Si l'autre deck est synchronisé, il suit le changement de tempo du deck source. */
  const syncDependents = (sourceId: DeckId): void => {
    const otherId: DeckId = sourceId === 'A' ? 'B' : 'A';
    if (get().decks[otherId].sync) syncDeckToOther(otherId);
  };

  const applyRate = (deckId: DeckId, pitchPos: number, rate: number, disableSyncOnThis: boolean): void => {
    const s = get();
    const deck = s.decks[deckId];
    const track = getTrackFrom(s, deck.trackId);
    const effectiveBpm = computeEffectiveBpm(track, rate);
    set({
      decks: {
        ...s.decks,
        [deckId]: {
          ...deck,
          pitchPos,
          rate,
          effectiveBpm,
          sync: disableSyncOnThis ? false : deck.sync,
        },
      },
    });
    const c = safeDeck(deckId);
    if (c) c.setBaseRate(rate);
    applyFxBeatDur(deckId);
    syncDependents(deckId);
  };

  const syncAllToEngine = (): void => {
    const s = get();
    const engine = getEngine();
    if (!engine.isInitialized()) return;
    engine.setMasterVolume(s.master.volume);
    engine.setMasterMuted(s.master.muted);
    engine.setCrossfader(s.master.crossfader);
    engine.setCrossfaderCurve(s.master.curve);
    engine.setCueMix(s.master.cueMix);
    engine.setCueVolume(s.master.cueVolume);
    engine.setSplitCue(s.master.splitCue);
    for (const id of ['A', 'B'] as DeckId[]) {
      const d = s.decks[id];
      const c = engine.deck(id);
      c.setGain(d.gain);
      c.setVolume(d.volume);
      c.setEq(d.eq.high, d.eq.mid, d.eq.low, d.kills);
      c.setFilter(d.filter);
      c.setCueSend(d.cueOn);
      c.setMasterTempo(d.masterTempo);
      c.setBaseRate(d.rate);
      c.setAutoTune(d.autoTune);
      for (const type of FX_TYPES) c.setFx(type, d.fx[type]);
      c.setFxBeatDur(beatDurForFx(id));
    }
  };

  const ensureAudio = async (explain: boolean): Promise<boolean> => {
    const engine = getEngine();
    try {
      await engine.init();
      if (!get().ui.audioReady) {
        set((s) => ({ ui: { ...s.ui, audioReady: true, engineError: null } }));
        syncAllToEngine();
      }
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      set((s) => ({ ui: { ...s.ui, audioReady: false, engineError: msg } }));
      if (explain) pushToast('error', msg);
      return false;
    }
  };

  const applyLoopState = (deckId: DeckId, loop: DeckState['loop']): void => {
    const s = get();
    const deck = s.decks[deckId];
    const next: DeckState = {
      ...deck,
      loop,
      lastLoop: loop ? { start: loop.start, end: loop.end } : deck.lastLoop,
    };
    set({ decks: { ...s.decks, [deckId]: next } });
    const c = safeDeck(deckId);
    if (c) {
      if (loop && loop.active) c.setLoop(loop.start, loop.end, true);
      else c.clearLoop();
    }
  };

  const beatDurSource = (deckId: DeckId): number => {
    const s = get();
    const track = getTrackFrom(s, s.decks[deckId].trackId);
    return 60 / (track && track.bpm > 0 ? track.bpm : 120);
  };

  const seekDeckInternal = (deckId: DeckId, pos: number): void => {
    const deck = get().decks[deckId];
    const duration = getDeckDuration(deckId);
    const target = clamp(pos, 0, Math.max(0, duration - 0.001));
    // Sortir de la boucle si la cible est en dehors
    if (deck.loop?.active && (target < deck.loop.start || target >= deck.loop.end)) {
      applyLoopState(deckId, null);
    }
    const c = safeDeck(deckId);
    if (c) c.seek(target);
  };

  const toggleFxForDeck = (deckId: DeckId, type: FxType, enabled: boolean): void => {
    const s = get();
    const deck = s.decks[deckId];
    const nextState: FxState = { ...deck.fx[type], enabled };
    set({
      decks: {
        ...s.decks,
        [deckId]: { ...deck, fx: { ...deck.fx, [type]: nextState } },
      },
    });
    const c = safeDeck(deckId);
    if (c) {
      if (enabled) applyFxBeatDur(deckId);
      c.setFx(type, nextState);
    }
  };

  const selectFxInternal = (type: FxType) => set({ fxSelected: type });

  return {
    tracks: [],
    decks: { A: createDeckState(), B: createDeckState() },
    master: createMasterState(),
    fxSelected: 'echo',
    fxAssignA: true,
    fxAssignB: false,
    padBank: 0,
    fxFaderKey: 'intensity',
    ui: { mobileTab: 'A', dockTab: 'queue', engineError: null, audioReady: false, fullscreen: false },
    toasts: [],

    // -----------------------------------------------------------------------
    // Général
    // -----------------------------------------------------------------------

    initAudio: async () => ensureAudio(false),

    pushToast,

    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

    // -----------------------------------------------------------------------
    // File d'attente
    // -----------------------------------------------------------------------

    importFiles: async (files) => {
      if (files.length === 0) return;
      await ensureAudio(true);

      const supportedExt = ['mp3', 'wav', 'aac', 'm4a', 'ogg', 'oga', 'opus', 'flac', 'webm', 'aiff', 'aif', 'mp4'];
      const newTracks: TrackItem[] = [];
      for (const file of files) {
        const name = file.name || 'Sans titre';
        const ext = name.toLowerCase().split('.').pop() ?? '';
        const typeOk = file.type.startsWith('audio/') || file.type === 'video/mp4' || supportedExt.includes(ext);
        const base: TrackItem = {
          id: `trk_${Date.now().toString(36)}_${trackSeq++}`,
          name,
          file,
          size: file.size,
          type: file.type || ext || 'audio',
          duration: 0,
          status: 'analyzing',
          peaks: null,
          peakCount: 0,
          bpm: 0,
          detectedBpm: 0,
          bpmConfidence: 0,
          firstBeat: 0,
          musicalKey: '—',
          keyConfidence: 0,
        };
        if (!typeOk) {
          base.status = 'error';
          base.error = 'Format non reconnu';
          pushToast('error', `« ${name} » : format non reconnu (${file.type || ext || 'inconnu'}).`);
        }
        newTracks.push(base);
      }

      set((s) => ({ tracks: [...s.tracks, ...newTracks] }));

      // Fréquence d'échantillonnage du contexte de lecture (pour réutiliser le tampon décodé)
      let targetSr = 44100;
      try {
        const c = getEngine().ctx;
        if (c && c.sampleRate > 0) targetSr = c.sampleRate;
      } catch {
        /* ignore */
      }

      for (const item of newTracks) {
        if (item.status === 'error') continue;
        try {
          const res = await analyzeAudioFile(item.file, targetSr);
          putDecoded(item.id, res.audioBuffer);
          set((s) => ({
            tracks: s.tracks.map((t) =>
              t.id === item.id
                ? {
                    ...t,
                    status: 'ready',
                    duration: res.duration,
                    peaks: res.peaks,
                    peakCount: res.peakCount,
                    bpm: res.bpm > 0 ? res.bpm : 0,
                    detectedBpm: res.bpm,
                    bpmConfidence: res.bpmConfidence,
                    firstBeat: res.firstBeat,
                    musicalKey: res.musicalKey,
                    keyConfidence: res.keyConfidence,
                  }
                : t,
            ),
          }));
          if (res.bpm <= 0) {
            pushToast('info', `« ${item.name} » : BPM non détecté, saisissez-le manuellement.`);
          }
        } catch (e) {
          const msg = e instanceof Error ? e.message : "Erreur d'analyse";
          set((s) => ({
            tracks: s.tracks.map((t) => (t.id === item.id ? { ...t, status: 'error', error: msg } : t)),
          }));
          pushToast('error', `« ${item.name} » : ${msg}`);
        }
      }
    },

    removeTrack: (id) => {
      const s = get();
      for (const deckId of ['A', 'B'] as DeckId[]) {
        if (s.decks[deckId].trackId === id) get().unloadDeck(deckId);
      }
      removeDecoded(id);
      set((st) => ({ tracks: st.tracks.filter((t) => t.id !== id) }));
    },

    clearQueue: () => {
      const s = get();
      for (const deckId of ['A', 'B'] as DeckId[]) {
        if (s.decks[deckId].trackId) get().unloadDeck(deckId);
      }
      clearDecoded();
      set({ tracks: [] });
    },

    moveTrack: (fromIndex, toIndex) => {
      set((s) => {
        const n = s.tracks.length;
        if (fromIndex < 0 || fromIndex >= n) return {};
        const to = clamp(toIndex, 0, n - 1);
        if (to === fromIndex) return {};
        const arr = s.tracks.slice();
        const [item] = arr.splice(fromIndex, 1);
        arr.splice(to, 0, item);
        return { tracks: arr };
      });
    },

    loadOnDeck: async (deckId, trackId) => {
      const s0 = get();
      const track = s0.tracks.find((t) => t.id === trackId);
      if (!track) return;
      if (track.status === 'error') {
        pushToast('error', `« ${track.name} » n'est pas lisible : ${track.error ?? 'erreur'}.`);
        return;
      }
      if (track.status === 'analyzing') {
        pushToast('info', 'Analyse en cours, patientez quelques secondes…');
        return;
      }
      const ok = await ensureAudio(true);
      if (!ok) return;
      const engine = getEngine();
      const ctl = engine.deck(deckId);
      const prev = get().decks[deckId];
      const fresh = {
        ...resetDeckTransport(prev),
        trackId,
        loading: true,
        cuePoint: 0,
        effectiveBpm: null,
      };
      set((st) => ({ decks: { ...st.decks, [deckId]: fresh } }));

      // Réinitialise le moteur du deck pour le nouveau morceau
      try {
        ctl.unload();
        ctl.setCuePoint(0);
        ctl.setBaseRate(1);
        ctl.setBend(1);
        ctl.setMasterTempo(false);
        ctl.setCueSend(prev.cueOn);
        ctl.setAutoTune(fresh.autoTune);
        for (const type of FX_TYPES) ctl.setFx(type, fresh.fx[type]);
        ctl.setFxBeatDur(60 / Math.max(60, track.bpm || 120));
      } catch {
        /* ignore */
      }

      try {
        const cached = takeDecoded(trackId, engine.ctx?.sampleRate ?? 44100);
        await ctl.loadFile(track.file, cached);
        const cur = get().decks[deckId];
        if (cur.trackId !== trackId) return;
        const eff = computeEffectiveBpm(track, 1);
        set((st) => ({
          decks: {
            ...st.decks,
            [deckId]: { ...st.decks[deckId], loading: false, effectiveBpm: eff },
          },
        }));
        applyFxBeatDur(deckId);
        syncDependents(deckId);
        pushToast('success', `« ${track.name} » chargé sur le deck ${deckId}.`);
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Erreur de décodage';
        if (msg === 'Chargement remplacé.') return;
        set((st) => ({
          decks: {
            ...st.decks,
            [deckId]: { ...resetDeckTransport(st.decks[deckId]), trackId: null, loading: false },
          },
        }));
        pushToast('error', `Impossible de charger « ${track.name} » : ${msg}`);
      }
    },

    unloadDeck: (deckId) => {
      const s = get();
      const deck = s.decks[deckId];
      if (!deck.trackId) return;
      const c = safeDeck(deckId);
      if (c) {
        c.pause();
        c.unload();
        c.setCueSend(false);
      }
      const next = { ...resetDeckTransport(deck), trackId: null };
      set({ decks: { ...s.decks, [deckId]: next } });
      syncDependents(deckId);
    },

    // -----------------------------------------------------------------------
    // Transport
    // -----------------------------------------------------------------------

    toggleDeckPlay: (deckId) => {
      const c = safeDeck(deckId);
      const deck = get().decks[deckId];
      if (!c || !deck.trackId || deck.loading) return;
      c.togglePlay();
    },

    playDeck: (deckId) => {
      const c = safeDeck(deckId);
      const deck = get().decks[deckId];
      if (!c || !deck.trackId || deck.loading) return;
      c.play();
    },

    pauseDeck: (deckId) => {
      const c = safeDeck(deckId);
      if (c) c.pause();
    },

    stopDeck: (deckId) => {
      const c = safeDeck(deckId);
      if (c) c.pause();
    },

    cueDown: (deckId) => {
      const c = safeDeck(deckId);
      const deck = get().decks[deckId];
      if (!c || !deck.trackId || deck.loading) return;
      if (deck.loop?.active) applyLoopState(deckId, null);
      c.cueDown();
    },

    cueUp: (deckId) => {
      const c = safeDeck(deckId);
      if (c) c.cueUp();
    },

    returnToCue: (deckId) => {
      const c = safeDeck(deckId);
      const deck = get().decks[deckId];
      if (!c || !deck.trackId) return;
      if (deck.loop?.active) applyLoopState(deckId, null);
      c.returnToCue();
    },

    playFromStart: (deckId) => {
      const c = safeDeck(deckId);
      const deck = get().decks[deckId];
      if (!c || !deck.trackId) return;
      if (deck.loop?.active) applyLoopState(deckId, null);
      c.playFromStart();
    },

    seekDeck: (deckId, sec) => {
      const deck = get().decks[deckId];
      if (!deck.trackId) return;
      seekDeckInternal(deckId, sec);
    },

    // -----------------------------------------------------------------------
    // Pitch / tempo / sync
    // -----------------------------------------------------------------------

    setPitchPos: (deckId, pos) => {
      const deck = get().decks[deckId];
      const p = clamp(pos, -1, 1);
      const rate = clamp(1 + p * (deck.pitchRange / 100), 0.01, 4);
      applyRate(deckId, p, rate, true);
    },

    setPitchRange: (deckId, range) => {
      if (!PITCH_RANGES.includes(range)) return;
      const deck = get().decks[deckId];
      if (range === deck.pitchRange) return;
      const rate = clamp(1 + deck.pitchPos * (range / 100), 0.01, 4);
      const s = get();
      const track = getTrackFrom(s, deck.trackId);
      const effectiveBpm = computeEffectiveBpm(track, rate);
      set({
        decks: {
          ...s.decks,
          [deckId]: { ...deck, pitchRange: range, rate, effectiveBpm, sync: false },
        },
      });
      const c = safeDeck(deckId);
      if (c) c.setBaseRate(rate);
      applyFxBeatDur(deckId);
      syncDependents(deckId);
    },

    toggleMasterTempo: (deckId) => {
      const s = get();
      const deck = s.decks[deckId];
      const on = !deck.masterTempo;
      set({ decks: { ...s.decks, [deckId]: { ...deck, masterTempo: on } } });
      const c = safeDeck(deckId);
      if (c) c.setMasterTempo(on);
    },

    toggleQuantize: (deckId) => {
      const s = get();
      const deck = s.decks[deckId];
      set({ decks: { ...s.decks, [deckId]: { ...deck, quantize: !deck.quantize } } });
    },

    setJogMode: (deckId, mode) => {
      const s = get();
      const deck = s.decks[deckId];
      set({ decks: { ...s.decks, [deckId]: { ...deck, jogMode: mode } } });
    },

    setDeckBpm: (deckId, bpm) => {
      const s = get();
      const deck = s.decks[deckId];
      const track = getTrackFrom(s, deck.trackId);
      if (!track) {
        pushToast('info', "Chargez d'abord un morceau sur ce deck.");
        return;
      }
      const clean = clamp(bpm, 40, 250);
      if (!isFinite(clean) || clean <= 0) return;
      const newBeatDur = 60 / clean;
      const newTracks = s.tracks.map((t) =>
        t.id === track.id
          ? { ...t, bpm: clean, detectedBpm: t.detectedBpm, firstBeat: t.firstBeat % newBeatDur }
          : t,
      );
      // met à jour le BPM effectif des decks utilisant ce morceau
      const decks = { ...s.decks };
      for (const id of ['A', 'B'] as DeckId[]) {
        if (decks[id].trackId === track.id) {
          decks[id] = { ...decks[id], effectiveBpm: clean * decks[id].rate };
        }
      }
      set({ tracks: newTracks, decks });
      if (get().decks.A.sync) syncDeckToOther('A');
      if (get().decks.B.sync) syncDeckToOther('B');
    },

    toggleSync: (deckId) => {
      const s = get();
      const deck = s.decks[deckId];
      const otherId: DeckId = deckId === 'A' ? 'B' : 'A';
      const other = s.decks[otherId];
      if (deck.sync) {
        set({ decks: { ...s.decks, [deckId]: { ...deck, sync: false } } });
        return;
      }
      const track = getTrackFrom(s, deck.trackId);
      const otherTrack = getTrackFrom(s, other.trackId);
      if (!track || !deck.trackId) {
        pushToast('info', 'Chargez un morceau sur ce deck pour utiliser SYNC.');
        return;
      }
      if (track.bpm <= 0) {
        pushToast('info', 'BPM inconnu : saisissez-le manuellement avant de synchroniser.');
        return;
      }
      if (!otherTrack || other.effectiveBpm == null || otherTrack.bpm <= 0) {
        pushToast('info', "L'autre deck n'a pas de BPM : chargez-y un morceau.");
        return;
      }
      const targetBpm = other.effectiveBpm;
      const targetRate = clamp(targetBpm / track.bpm, 0.01, 4);
      const calc = computePitchForRate(targetRate, deck.pitchRange);
      const effectiveBpm = track.bpm * calc.rate;

      const me = safeDeck(deckId);
      const otherCtl = safeDeck(otherId);
      if (me) {
        me.setBaseRate(calc.rate);
        if (otherCtl) {
          // Alignement de phase : on décale la position du deck pour coller au temps de l'autre
          const beatDurMe = 60 / track.bpm;
          const beatDurOther = 60 / otherTrack.bpm;
          const posMe = me.getPosition();
          const posOther = otherCtl.getPosition();
          const phaseOther = frac((posOther - otherTrack.firstBeat) / beatDurOther);
          const phaseMe = frac((posMe - track.firstBeat) / beatDurMe);
          let diff = phaseOther - phaseMe;
          if (diff > 0.5) diff -= 1;
          if (diff < -0.5) diff += 1;
          let newPos = posMe + diff * beatDurMe;
          const dur = me.duration;
          if (dur > 0) {
            while (newPos < 0) newPos += dur;
            while (newPos >= dur) newPos -= dur;
            me.seek(newPos);
            if (deck.loop?.active) applyLoopState(deckId, null);
          }
        }
      }

      set({
        decks: {
          ...s.decks,
          [deckId]: {
            ...deck,
            sync: true,
            pitchPos: calc.pos,
            pitchRange: calc.range,
            rate: calc.rate,
            effectiveBpm,
          },
        },
      });
      applyFxBeatDur(deckId);
      pushToast('success', `Deck ${deckId} synchronisé à ${effectiveBpm.toFixed(2)} BPM.`);
    },

    pitchBend: (deckId, dir, active) => {
      const c = safeDeck(deckId);
      if (!c) return;
      c.setBend(active ? 1 + dir * 0.04 : 1);
    },

    // -----------------------------------------------------------------------
    // Mixage
    // -----------------------------------------------------------------------

    setEqBand: (deckId, band, value) => {
      const s = get();
      const deck = s.decks[deckId];
      const v = clamp(value, -1, 1);
      const eq = { ...deck.eq, [band]: v };
      set({ decks: { ...s.decks, [deckId]: { ...deck, eq } } });
      const c = safeDeck(deckId);
      if (c) c.setEq(eq.high, eq.mid, eq.low, deck.kills);
    },

    toggleKill: (deckId, band) => {
      const s = get();
      const deck = s.decks[deckId];
      const kills = { ...deck.kills, [band]: !deck.kills[band] };
      set({ decks: { ...s.decks, [deckId]: { ...deck, kills } } });
      const c = safeDeck(deckId);
      if (c) c.setEq(deck.eq.high, deck.eq.mid, deck.eq.low, kills);
    },

    setFilter: (deckId, v) => {
      const s = get();
      const deck = s.decks[deckId];
      const f = clamp(v, -1, 1);
      set({ decks: { ...s.decks, [deckId]: { ...deck, filter: f } } });
      const c = safeDeck(deckId);
      if (c) c.setFilter(f);
    },

    setGain: (deckId, v) => {
      const s = get();
      const deck = s.decks[deckId];
      const g = clamp(v, 0, 1.5);
      set({ decks: { ...s.decks, [deckId]: { ...deck, gain: g } } });
      const c = safeDeck(deckId);
      if (c) c.setGain(g);
    },

    setDeckVolume: (deckId, v) => {
      const s = get();
      const deck = s.decks[deckId];
      const vol = clamp(v, 0, 1);
      set({ decks: { ...s.decks, [deckId]: { ...deck, volume: vol } } });
      const c = safeDeck(deckId);
      if (c) c.setVolume(vol);
    },

    toggleCue: (deckId) => {
      const s = get();
      const deck = s.decks[deckId];
      const on = !deck.cueOn;
      set({ decks: { ...s.decks, [deckId]: { ...deck, cueOn: on } } });
      const c = safeDeck(deckId);
      if (c) c.setCueSend(on);
    },

    // -----------------------------------------------------------------------
    // Boucles
    // -----------------------------------------------------------------------

    toggleAutoLoop: (deckId, beats) => {
      const s = get();
      const deck = s.decks[deckId];
      const track = getTrackFrom(s, deck.trackId);
      if (!deck.trackId || !track) {
        pushToast('info', 'Chargez un morceau sur ce deck pour activer une boucle.');
        return;
      }
      if (deck.loop?.active && deck.loop.beats === beats) {
        applyLoopState(deckId, null);
        return;
      }
      const bd = 60 / (track.bpm > 0 ? track.bpm : 120);
      const duration = getDeckDuration(deckId);
      if (duration <= 0.1) return;
      let len = beats * bd;
      if (len > duration) len = duration;
      let start: number;
      if (deck.loop?.active) {
        // Changement de longueur : on conserve le début de la boucle en cours
        start = deck.loop.start;
        if (start + len > duration) start = Math.max(0, duration - len);
      } else {
        const pos = getDeckPos(deckId);
        start = pos;
        if (deck.quantize && track.bpm > 48) {
          const gridPos = (pos - track.firstBeat) / bd;
          start = track.firstBeat + Math.round(gridPos) * bd;
          if (start < 0) start = 0;
        }
        if (start + len > duration) start = Math.max(0, duration - len);
      }
      const loop = { active: true, start, end: start + len, beats };
      applyLoopState(deckId, loop);
    },

    setLoopIn: (deckId) => {
      const s = get();
      const deck = s.decks[deckId];
      if (!deck.trackId) return;
      const pos = getDeckPos(deckId);
      set({ decks: { ...s.decks, [deckId]: { ...deck, loopIn: pos } } });
      pushToast('info', `Deck ${deckId} — point IN placé à ${pos.toFixed(2)} s.`);
    },

    setLoopOut: (deckId) => {
      const s = get();
      const deck = s.decks[deckId];
      const track = getTrackFrom(s, deck.trackId);
      if (!deck.trackId || !track) return;
      const pos = getDeckPos(deckId);
      if (deck.loopIn == null) {
        set({ decks: { ...s.decks, [deckId]: { ...deck, loopIn: pos } } });
        pushToast('info', 'Point IN défini. Appuyez sur OUT pour fermer la boucle.');
        return;
      }
      const start = Math.min(deck.loopIn, pos);
      const end = Math.max(deck.loopIn, pos);
      if (end - start < 0.05) {
        pushToast('info', 'Boucle trop courte : déplacez la lecture puis réessayez OUT.');
        return;
      }
      const loop = { active: true, start, end, beats: null };
      set((st) => ({ decks: { ...st.decks, [deckId]: { ...st.decks[deckId], loopIn: null } } }));
      applyLoopState(deckId, loop);
    },

    reloop: (deckId) => {
      const s = get();
      const deck = s.decks[deckId];
      if (!deck.lastLoop) {
        pushToast('info', 'Aucune boucle mémorisée sur ce deck.');
        return;
      }
      const len = deck.lastLoop.end - deck.lastLoop.start;
      const loop = { active: true, start: deck.lastLoop.start, end: deck.lastLoop.end, beats: deck.loop?.beats ?? null };
      if (len > 0.02) applyLoopState(deckId, loop);
    },

    exitLoop: (deckId) => {
      const deck = get().decks[deckId];
      if (!deck.loop) return;
      applyLoopState(deckId, null);
    },

    loopMove: (deckId, dir) => {
      const s = get();
      const deck = s.decks[deckId];
      if (!deck.loop?.active) return;
      const duration = getDeckDuration(deckId);
      const len = deck.loop.end - deck.loop.start;
      let newStart = deck.loop.start + dir * len;
      if (newStart + len > duration) newStart = 0;
      if (newStart < 0) newStart = Math.max(0, duration - len);
      if (newStart + len > duration) newStart = Math.max(0, duration - len);
      applyLoopState(deckId, { ...deck.loop, start: newStart, end: newStart + len });
    },

    loopScale: (deckId, factor) => {
      const s = get();
      const deck = s.decks[deckId];
      if (!deck.loop?.active) return;
      const duration = getDeckDuration(deckId);
      const len = deck.loop.end - deck.loop.start;
      let newLen = len * factor;
      const maxLen = Math.max(0.1, duration - deck.loop.start);
      if (newLen > maxLen) newLen = maxLen;
      if (newLen < 0.05) newLen = 0.05;
      if (newLen < 0.05) return;
      let beats = deck.loop.beats;
      if (beats != null) beats = clamp(beats * factor, 0.03125, 64);
      applyLoopState(deckId, {
        active: true,
        start: deck.loop.start,
        end: deck.loop.start + newLen,
        beats,
      });
    },

    setLoopBeats: (deckId, beats) => {
      const s = get();
      const deck = s.decks[deckId];
      if (!deck.loop?.active) return;
      const duration = getDeckDuration(deckId);
      const bd = beatDurSource(deckId);
      let len = clamp(beats, 0.03125, 64) * bd;
      if (len < 0.05) len = 0.05;
      const maxLen = Math.max(0.05, duration - deck.loop.start);
      if (len > maxLen) len = maxLen;
      applyLoopState(deckId, {
        active: true,
        start: deck.loop.start,
        end: deck.loop.start + len,
        beats: clamp(beats, 0.03125, 64),
      });
    },

    // -----------------------------------------------------------------------
    // Hot cues
    // -----------------------------------------------------------------------

    hotCueTap: (deckId, index) => {
      const s = get();
      const deck = s.decks[deckId];
      if (!deck.trackId) return;
      const existing = deck.hotCues[index];
      if (existing != null) {
        if (deck.loop?.active && (existing < deck.loop.start || existing >= deck.loop.end)) {
          applyLoopState(deckId, null);
        }
        const c = safeDeck(deckId);
        if (c) c.seek(existing);
      } else {
        let pos = getDeckPos(deckId);
        if (deck.quantize) {
          const track = getTrackFrom(s, deck.trackId);
          if (track && track.bpm > 48) {
            const bd = 60 / track.bpm;
            const q = track.firstBeat + Math.round((pos - track.firstBeat) / bd) * bd;
            if (q >= 0 && q < getDeckDuration(deckId)) pos = q;
          }
        }
        const hot = deck.hotCues.slice();
        hot[index] = pos;
        set({ decks: { ...s.decks, [deckId]: { ...deck, hotCues: hot } } });
      }
    },

    hotCueClear: (deckId, index) => {
      const s = get();
      const deck = s.decks[deckId];
      if (deck.hotCues[index] == null) return;
      const hot = deck.hotCues.slice();
      hot[index] = null;
      set({ decks: { ...s.decks, [deckId]: { ...deck, hotCues: hot } } });
    },

    hotCueClearAll: (deckId) => {
      const s = get();
      const deck = s.decks[deckId];
      set({ decks: { ...s.decks, [deckId]: { ...deck, hotCues: Array(8).fill(null) } } });
    },

    placeHotCueAt: (deckId, index, sec) => {
      const s = get();
      const deck = s.decks[deckId];
      if (!deck.trackId || index < 0 || index > 7) return;
      const track = getTrackFrom(s, deck.trackId);
      const dur = getDeckDuration(deckId) || track?.duration || 0;
      if (dur <= 0.05) return;
      const hot = deck.hotCues.slice();
      hot[index] = clamp(sec, 0, Math.max(0, dur - 0.05));
      set({ decks: { ...s.decks, [deckId]: { ...deck, hotCues: hot } } });
    },

    setDeckCuePoint: (deckId, sec) => {
      const s = get();
      const deck = s.decks[deckId];
      if (!deck.trackId) return;
      const track = getTrackFrom(s, deck.trackId);
      const dur = getDeckDuration(deckId) || track?.duration || 0;
      if (dur <= 0.05) return;
      const t = clamp(sec, 0, dur);
      set({ decks: { ...s.decks, [deckId]: { ...deck, cuePoint: t } } });
      const c = safeDeck(deckId);
      if (c) c.setCuePoint(t);
    },

    // -----------------------------------------------------------------------
    // FX
    // -----------------------------------------------------------------------

    selectFx: (type) => selectFxInternal(type),

    toggleFxAssign: (deck) => {
      const s = get();
      if (deck === 'A') {
        if (s.fxAssignA && !s.fxAssignB) return; // au moins un deck assigné
        set({ fxAssignA: !s.fxAssignA });
      } else {
        if (s.fxAssignB && !s.fxAssignA) return;
        set({ fxAssignB: !s.fxAssignB });
      }
    },

    toggleSelectedFx: () => {
      const s = get();
      const type = s.fxSelected;
      const assigned: DeckId[] = [];
      if (s.fxAssignA) assigned.push('A');
      if (s.fxAssignB) assigned.push('B');
      if (assigned.length === 0) return;
      const allOn = assigned.every((id) => s.decks[id].fx[type].enabled);
      const enable = !allOn;
      for (const id of assigned) toggleFxForDeck(id, type, enable);
    },

    updateSelectedFx: (patch) => {
      const s = get();
      const type = s.fxSelected;
      const assigned: DeckId[] = [];
      if (s.fxAssignA) assigned.push('A');
      if (s.fxAssignB) assigned.push('B');
      if (assigned.length === 0) return;
      const decks = { ...s.decks };
      for (const id of assigned) {
        const deck = decks[id];
        const cur = deck.fx[type];
        const next: FxState = {
          ...cur,
          intensity: patch.intensity !== undefined ? clamp(patch.intensity, 0, 1) : cur.intensity,
          level: patch.level !== undefined ? clamp(patch.level, 0, 1) : cur.level,
          params: { ...cur.params, ...(patch.params ?? {}) },
        };
        decks[id] = { ...deck, fx: { ...deck.fx, [type]: next } };
        const c = safeDeck(id);
        if (c) {
          if (next.enabled) applyFxBeatDur(id);
          c.setFx(type, next);
        }
      }
      set({ decks });
    },

    setFxEnabledForDeck: (deckId, type, enabled) => {
      toggleFxForDeck(deckId, type, enabled);
    },

    updateDeckFx: (deckId, patch, typeArg) => {
      const s = get();
      const type = typeArg ?? s.fxSelected;
      const deck = s.decks[deckId];
      const cur = deck.fx[type];
      const next: FxState = {
        ...cur,
        intensity: patch.intensity !== undefined ? clamp(patch.intensity, 0, 1) : cur.intensity,
        level: patch.level !== undefined ? clamp(patch.level, 0, 1) : cur.level,
        params: { ...cur.params, ...(patch.params ?? {}) },
      };
      set({ decks: { ...s.decks, [deckId]: { ...deck, fx: { ...deck.fx, [type]: next } } } });
      const c = safeDeck(deckId);
      if (c) {
        if (next.enabled) applyFxBeatDur(deckId);
        c.setFx(type, next);
      }
    },

    toggleFxOnDeck: (deckId, type) => {
      const cur = get().decks[deckId].fx[type];
      toggleFxForDeck(deckId, type, !cur.enabled);
    },

    setPadBank: (bank) => {
      const n = PAD_BANKS.length;
      set({ padBank: ((Math.round(bank) % n) + n) % n });
    },

    setFxFaderKey: (key) => set({ fxFaderKey: key }),

    // -----------------------------------------------------------------------
    // Auto-Tune
    // -----------------------------------------------------------------------

    setAutoTune: (deckId, patch) => {
      const s = get();
      const deck = s.decks[deckId];
      const next: AutoTuneState = { ...deck.autoTune, ...patch };
      set({ decks: { ...s.decks, [deckId]: { ...deck, autoTune: next } } });
      const c = safeDeck(deckId);
      if (c) c.setAutoTune(next);
    },

    // -----------------------------------------------------------------------
    // Master / casque / général
    // -----------------------------------------------------------------------

    setMasterVolume: (v) => {
      const vol = clamp(v, 0, 1);
      set((s) => ({ master: { ...s.master, volume: vol } }));
      try {
        getEngine().setMasterVolume(vol);
      } catch {
        /* ignore */
      }
    },

    toggleMasterMute: () => {
      const muted = !get().master.muted;
      set((s) => ({ master: { ...s.master, muted } }));
      try {
        getEngine().setMasterMuted(muted);
      } catch {
        /* ignore */
      }
    },

    setCrossfader: (v) => {
      const x = clamp(v, 0, 1);
      set((s) => ({ master: { ...s.master, crossfader: x } }));
      try {
        getEngine().setCrossfader(x);
      } catch {
        /* ignore */
      }
    },

    setCrossfaderCurve: (v) => {
      const c = clamp(v, 0, 1);
      set((s) => ({ master: { ...s.master, curve: c } }));
      try {
        getEngine().setCrossfaderCurve(c);
      } catch {
        /* ignore */
      }
    },

    cutCrossfader: (deck) => {
      get().setCrossfader(deck === 'A' ? 0 : 1);
    },

    setCueMix: (v) => {
      const m = clamp(v, 0, 1);
      set((s) => ({ master: { ...s.master, cueMix: m } }));
      try {
        getEngine().setCueMix(m);
      } catch {
        /* ignore */
      }
    },

    setCueVolume: (v) => {
      const m = clamp(v, 0, 1);
      set((s) => ({ master: { ...s.master, cueVolume: m } }));
      try {
        getEngine().setCueVolume(m);
      } catch {
        /* ignore */
      }
    },

    toggleSplitCue: () => {
      const split = !get().master.splitCue;
      set((s) => ({ master: { ...s.master, splitCue: split } }));
      try {
        getEngine().setSplitCue(split);
      } catch {
        /* ignore */
      }
    },

    masterTogglePlay: () => {
      const s = get();
      const anyPlaying = s.decks.A.playing || s.decks.B.playing;
      if (anyPlaying) {
        get().pauseDeck('A');
        get().pauseDeck('B');
      } else {
        if (s.decks.A.trackId && !s.decks.A.loading) get().playDeck('A');
        if (s.decks.B.trackId && !s.decks.B.loading) get().playDeck('B');
      }
    },

    panic: () => {
      const s = get();
      const decks = { ...s.decks };
      for (const id of ['A', 'B'] as DeckId[]) {
        const c = safeDeck(id);
        if (c) {
          c.setBend(1);
          c.pause();
        }
        const fx = disableAllFx(s.decks[id].fx);
        for (const type of FX_TYPES) {
          if (c) c.setFx(type, fx[type]);
        }
        const autoTune = { ...s.decks[id].autoTune, enabled: false };
        if (c) c.setAutoTune(autoTune);
        decks[id] = { ...s.decks[id], playing: false, fx, autoTune };
      }
      set({ decks });
      pushToast('success', 'PANIC : lecture et effets arrêtés.');
    },

    resetTable: () => {
      for (const id of ['A', 'B'] as DeckId[]) {
        const c = safeDeck(id);
        if (c) {
          c.pause();
          c.unload();
        }
      }
      clearDecoded();
      const master = createMasterState();
      const decks: Record<DeckId, DeckState> = {
        A: { ...createDeckState(), fx: createDeckFxState() },
        B: { ...createDeckState(), fx: createDeckFxState() },
      };
      set({
        decks,
        master,
        fxSelected: 'echo',
        fxAssignA: true,
        fxAssignB: false,
        padBank: 0,
        fxFaderKey: 'intensity',
      });
      syncAllToEngine();
      pushToast('success', 'Table réinitialisée.');
    },

    toggleFullscreen: async () => {
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen();
          set((s) => ({ ui: { ...s.ui, fullscreen: false } }));
        } else {
          await document.documentElement.requestFullscreen();
          set((s) => ({ ui: { ...s.ui, fullscreen: true } }));
        }
      } catch {
        pushToast('info', 'Le mode plein écran est indisponible sur cet appareil.');
      }
    },

    // -----------------------------------------------------------------------
    // UI
    // -----------------------------------------------------------------------

    setMobileTab: (tab) => set((s) => ({ ui: { ...s.ui, mobileTab: tab } })),
    setDockTab: (tab) => set((s) => ({ ui: { ...s.ui, dockTab: tab } })),
  };
});

// Callbacks moteur → store (fin de morceau, play/pause interne, point CUE)
const engine = getEngine();
engine.setCallbacks({
  onDeckTransport: (id, playing) => {
    useAppStore.setState((s) => ({ decks: { ...s.decks, [id]: { ...s.decks[id], playing } } }));
  },
  onDeckEnded: (id) => {
    useAppStore.setState((s) => ({ decks: { ...s.decks, [id]: { ...s.decks[id], playing: false } } }));
  },
  onDeckCuePoint: (id, sec) => {
    useAppStore.setState((s) => ({ decks: { ...s.decks, [id]: { ...s.decks[id], cuePoint: sec } } }));
  },
});

// Export utilitaire pour les composants (couleurs des hot cues)
export { HOT_CUE_COLORS };

// Réexport de commodité
export { getEngine };
export type { DeckId, DeckState, TrackItem, FxState, FxType, AutoTuneState, MasterState };
