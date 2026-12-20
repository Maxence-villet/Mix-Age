import { DeckController, crossfaderGains, volumeToGain } from './DeckController';
import type { DeckId, FxState, FxType } from '../types';
import { clamp } from '../types';
import { createDeckFxState } from '../fx/fxDefs';

export interface DeckLevels {
  peakL: number;
  peakR: number;
  rmsL: number;
  rmsR: number;
  clip: boolean;
}

export interface EngineCallbacks {
  onDeckEnded?: (id: DeckId) => void;
  onDeckTransport?: (id: DeckId, playing: boolean) => void;
  onDeckCuePoint?: (id: DeckId, sec: number) => void;
}

/**
 * Bus master + bus casque + création des deux decks.
 *
 * Master : decks → masterBus → masterVolume → limiteur → mute → pan → sortie
 *                                     └→ analyseurs stéréo (VU / clip)
 * Casque : cueBus (PFL pré-fader) → mélange CUE/MASTER → volume → pan → sortie
 *
 * Sans sortie casque séparée dans le navigateur, le bus casque est renvoyé dans la
 * sortie principale (ou en split : casque à gauche, master à droite).
 */
export class AudioEngine {
  ctx: AudioContext | null = null;

  masterBus!: GainNode;
  cueBus!: GainNode;
  meterSink!: GainNode;

  private masterVolume!: GainNode;
  private masterLimiter!: DynamicsCompressorNode;
  private masterMute!: GainNode;
  private masterPan!: StereoPannerNode;
  private masterSplitter!: ChannelSplitterNode;
  private masterAnalyserL!: AnalyserNode;
  private masterAnalyserR!: AnalyserNode;
  private masterMeterL = new Float32Array(512);
  private masterMeterR = new Float32Array(512);
  private masterLevelCache: DeckLevels = { peakL: 0, peakR: 0, rmsL: 0, rmsR: 0, clip: false };
  private masterLevelCacheAt = 0;

  private cueCueGain!: GainNode;
  private cueMasterGain!: GainNode;
  private cueSum!: GainNode;
  private cueVolumeGain!: GainNode;
  private cuePan!: StereoPannerNode;

  private decks: Partial<Record<DeckId, DeckController>> = {};

  private initPromise: Promise<void> | null = null;
  private callbacks: EngineCallbacks = {};

  private masterVol = 0.8;
  private muted = false;
  private crossfader = 0.5;
  private curve = 0.35;
  private cueMix = 0;
  private cueVol = 0.7;
  private split = false;

  private visibilityHandler = (): void => {
    if (document.visibilityState === 'visible' && this.ctx && this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => undefined);
    }
  };

  setCallbacks(cb: EngineCallbacks): void {
    this.callbacks = cb;
  }

  isInitialized(): boolean {
    return !!this.ctx && !!this.decks.A && !!this.decks.B;
  }

  contextState(): AudioContextState | 'none' {
    return this.ctx ? this.ctx.state : 'none';
  }

  async init(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.setup().catch((err) => {
        this.initPromise = null;
        throw err;
      });
    }
    await this.initPromise;
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        /* nécessite un geste utilisateur */
      }
    }
  }

  private async setup(): Promise<void> {
    const AC: typeof AudioContext | undefined =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) throw new Error('Web Audio API non supportée par ce navigateur.');
    if (!window.isSecureContext) {
      throw new Error(
        "Contexte non sécurisé : les AudioWorklet nécessitent HTTPS ou localhost. Utilisez « bun run dev:https » puis acceptez le certificat.",
      );
    }
    const ctx = new AC({ latencyHint: 'interactive' });
    if (!ctx.audioWorklet) {
      throw new Error('AudioWorklet indisponible dans ce navigateur.');
    }
    this.ctx = ctx;

    const base = import.meta.env.BASE_URL || '/';
    await ctx.audioWorklet.addModule(`${base}worklets/deck-source-processor.js`);
    await ctx.audioWorklet.addModule(`${base}worklets/auto-tune-processor.js`);
    await ctx.audioWorklet.addModule(`${base}worklets/fx-processor.js`);

    this.buildMaster(ctx);

    this.decks.A = new DeckController(ctx, 'A', this, createDeckFxState());
    this.decks.B = new DeckController(ctx, 'B', this, createDeckFxState());

    for (const id of ['A', 'B'] as DeckId[]) {
      const d = this.decks[id]!;
      d.onTransport = (playing) => this.callbacks.onDeckTransport?.(id, playing);
      d.onEnded = () => this.callbacks.onDeckEnded?.(id);
      d.onCuePoint = (sec) => this.callbacks.onDeckCuePoint?.(id, sec);
      // valeurs initiales cohérentes avec le store
      d.setBaseRate(1);
      d.setVolume(0.85);
      d.setGain(1);
      d.setEq(0, 0, 0, { high: false, mid: false, low: false });
      d.setFilter(0);
      d.setCueSend(false);
    }

    this.applyCrossfader();
    this.applyMaster();
    this.applyCueMix();
    document.addEventListener('visibilitychange', this.visibilityHandler);
    ctx.addEventListener('statechange', () => {
      if (ctx.state === 'suspended' && document.visibilityState === 'visible') {
        // certains navigateurs suspendent l'audio en arrière-plan : on ne force pas,
        // le prochain geste utilisateur relancera le contexte.
      }
    });
  }

  private buildMaster(ctx: AudioContext): void {
    this.masterBus = ctx.createGain();
    this.masterVolume = ctx.createGain();
    this.masterVolume.gain.value = volumeToGain(this.masterVol);
    this.masterSplitter = ctx.createChannelSplitter(2);
    this.masterAnalyserL = ctx.createAnalyser();
    this.masterAnalyserL.fftSize = 512;
    this.masterAnalyserL.smoothingTimeConstant = 0.3;
    this.masterAnalyserR = ctx.createAnalyser();
    this.masterAnalyserR.fftSize = 512;
    this.masterAnalyserR.smoothingTimeConstant = 0.3;

    this.masterLimiter = ctx.createDynamicsCompressor();
    this.masterLimiter.threshold.value = -2;
    this.masterLimiter.knee.value = 2;
    this.masterLimiter.ratio.value = 20;
    this.masterLimiter.attack.value = 0.002;
    this.masterLimiter.release.value = 0.12;

    this.masterMute = ctx.createGain();
    this.masterMute.gain.value = this.muted ? 0 : 1;

    this.masterPan = ctx.createStereoPanner();
    this.masterPan.pan.value = 0;

    this.meterSink = ctx.createGain();
    this.meterSink.gain.value = 0;
    this.meterSink.connect(ctx.destination);

    // Chemin master
    this.masterBus.connect(this.masterVolume);
    this.masterVolume.connect(this.masterSplitter);
    this.masterSplitter.connect(this.masterAnalyserL, 0);
    this.masterSplitter.connect(this.masterAnalyserR, 1);
    this.masterAnalyserL.connect(this.meterSink);
    this.masterAnalyserR.connect(this.meterSink);
    this.masterVolume.connect(this.masterLimiter);
    this.masterLimiter.connect(this.masterMute);
    this.masterMute.connect(this.masterPan);
    this.masterPan.connect(ctx.destination);

    // Chemin casque / pré-écoute
    this.cueBus = ctx.createGain();
    this.cueCueGain = ctx.createGain();
    this.cueMasterGain = ctx.createGain();
    this.cueSum = ctx.createGain();
    this.cueVolumeGain = ctx.createGain();
    this.cuePan = ctx.createStereoPanner();
    this.cuePan.pan.value = 0;

    this.cueBus.connect(this.cueCueGain);
    this.cueCueGain.connect(this.cueSum);
    this.masterMute.connect(this.cueMasterGain);
    this.cueMasterGain.connect(this.cueSum);
    this.cueSum.connect(this.cueVolumeGain);
    this.cueVolumeGain.connect(this.cuePan);
    this.cuePan.connect(ctx.destination);
  }

  deck(id: DeckId): DeckController {
    const d = this.decks[id];
    if (!d) throw new Error("Moteur audio non initialisé.");
    return d;
  }

  // --- Master ---

  setMasterVolume(v: number): void {
    this.masterVol = clamp(v, 0, 1);
    if (this.ctx && this.masterVolume) {
      this.masterVolume.gain.setTargetAtTime(volumeToGain(this.masterVol), this.ctx.currentTime, 0.02);
    }
  }

  setMasterMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterMute) {
      this.masterMute.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.01);
    }
  }

  setCrossfader(v: number): void {
    this.crossfader = clamp(v, 0, 1);
    this.applyCrossfader();
  }

  setCrossfaderCurve(curve: number): void {
    this.curve = clamp(curve, 0, 1);
    this.applyCrossfader();
  }

  private applyCrossfader(): void {
    if (!this.isInitialized()) return;
    const g = crossfaderGains(this.crossfader, this.curve);
    this.decks.A?.setCrossfaderGain(g.a);
    this.decks.B?.setCrossfaderGain(g.b);
  }

  private applyMaster(): void {
    if (!this.ctx || !this.masterVolume) return;
    const now = this.ctx.currentTime;
    this.masterVolume.gain.setTargetAtTime(volumeToGain(this.masterVol), now, 0.02);
    this.masterMute.gain.setTargetAtTime(this.muted ? 0 : 1, now, 0.01);
  }

  setCueMix(v: number): void {
    this.cueMix = clamp(v, 0, 1);
    this.applyCueMix();
  }

  setCueVolume(v: number): void {
    this.cueVol = clamp(v, 0, 1);
    this.applyCueMix();
  }

  setSplitCue(split: boolean): void {
    this.split = split;
    this.applyCueMix();
  }

  private applyCueMix(): void {
    if (!this.ctx || !this.cueCueGain) return;
    const now = this.ctx.currentTime;
    this.cueCueGain.gain.setTargetAtTime(1 - this.cueMix, now, 0.02);
    this.cueMasterGain.gain.setTargetAtTime(this.cueMix * 0.9, now, 0.02);
    this.cueVolumeGain.gain.setTargetAtTime(volumeToGain(this.cueVol), now, 0.02);
    this.masterPan.pan.setTargetAtTime(this.split ? 1 : 0, now, 0.02);
    this.cuePan.pan.setTargetAtTime(this.split ? -1 : 0, now, 0.02);
  }

  getMasterLevels(): DeckLevels {
    if (!this.masterAnalyserL) {
      return { peakL: 0, peakR: 0, rmsL: 0, rmsR: 0, clip: false };
    }
    const now = performance.now();
    if (now - this.masterLevelCacheAt < 30) return this.masterLevelCache;
    this.masterAnalyserL.getFloatTimeDomainData(this.masterMeterL);
    this.masterAnalyserR.getFloatTimeDomainData(this.masterMeterR);
    let peakL = 0;
    let peakR = 0;
    let sumL = 0;
    let sumR = 0;
    const n = this.masterMeterL.length;
    for (let i = 0; i < n; i++) {
      const l = this.masterMeterL[i];
      const r = this.masterMeterR[i];
      const al = l < 0 ? -l : l;
      const ar = r < 0 ? -r : r;
      if (al > peakL) peakL = al;
      if (ar > peakR) peakR = ar;
      sumL += l * l;
      sumR += r * r;
    }
    this.masterLevelCacheAt = now;
    this.masterLevelCache = {
      peakL,
      peakR,
      rmsL: Math.sqrt(sumL / n),
      rmsR: Math.sqrt(sumR / n),
      clip: peakL > 0.985 || peakR > 0.985,
    };
    return this.masterLevelCache;
  }

  reportDeckFxApplied(id: DeckId, type: FxType, state: FxState): void {
    // hook utilitaire (les decks appliquent directement via setFx)
    this.decks[id]?.setFx(type, state);
  }

  getDeckLevels(id: DeckId): DeckLevels {
    if (!this.isInitialized()) {
      return { peakL: 0, peakR: 0, rmsL: 0, rmsR: 0, clip: false };
    }
    return this.decks[id]!.getLevels();
  }

  dispose(): void {
    document.removeEventListener('visibilitychange', this.visibilityHandler);
    this.decks.A?.dispose();
    this.decks.B?.dispose();
    if (this.ctx) {
      this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.decks = {};
    this.initPromise = null;
  }
}

let engineSingleton: AudioEngine | null = null;

export function getEngine(): AudioEngine {
  if (!engineSingleton) engineSingleton = new AudioEngine();
  return engineSingleton;
}
