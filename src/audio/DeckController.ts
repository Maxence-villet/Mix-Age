import { FxChain } from './FxChain';
import type { AutoTuneState, DeckId, FxState, FxType, JogMode } from '../types';
import { clamp } from '../types';
import type { AudioEngine, DeckLevels } from './engine';

export interface AutoTuneInfo {
  f0: number;
  midi: number;
  targetMidi: number | null;
  confidence: number;
  cents: number;
  ratio: number;
  enabled: boolean;
}

export function volumeToGain(v: number): number {
  return Math.pow(clamp(v, 0, 1), 1.5);
}

/** Courbe de gain du crossfader : 0 = fondu doux equal-power, 1 = cut scratch. */
export function crossfaderGains(x: number, curve: number): { a: number; b: number } {
  const t = clamp(x, 0, 1);
  const c = clamp(curve, 0, 1);
  const eqA = Math.cos((t * Math.PI) / 2);
  const eqB = Math.sin((t * Math.PI) / 2);
  // cut : transition très rapide autour du centre
  const smooth = (e0: number, e1: number, v: number) => {
    const u = clamp((v - e0) / (e1 - e0), 0, 1);
    return u * u * (3 - 2 * u);
  };
  const cutB = smooth(0.42, 0.58, t);
  const cutA = 1 - cutB;
  return {
    a: eqA * (1 - c) + cutA * c,
    b: eqB * (1 - c) + cutB * c,
  };
}

/**
 * Deck complet : source worklet → Auto-Tune → gain → EQ 3 bandes (split + kills)
 * → filtre → FX → tap cue (PFL) → fader de voie → analyseur → crossfader.
 */
export class DeckController {
  readonly id: DeckId;

  private ctx: AudioContext;
  private engine: AudioEngine;

  private source: AudioWorkletNode;
  private autoTuneNode: AudioWorkletNode;

  private gainStage: GainNode;

  // EQ
  private lowLP: BiquadFilterNode;
  private midHP: BiquadFilterNode;
  private midLP: BiquadFilterNode;
  private highHP: BiquadFilterNode;
  private lowGain: GainNode;
  private midGain: GainNode;
  private highGain: GainNode;
  private eqSum: GainNode;

  // Filtre résonant (LPHP)
  private filterIn: GainNode;
  private filterDry: GainNode;
  private filterWet: GainNode;
  private filterBiquad: BiquadFilterNode;
  private filterOut: GainNode;

  private fx: FxChain;

  // Sortie
  private cueSend: GainNode;
  private volumeGain: GainNode;
  private splitter: ChannelSplitterNode;
  private analyserL: AnalyserNode;
  private analyserR: AnalyserNode;
  private meterL = new Float32Array(512);
  private meterR = new Float32Array(512);
  private levelCache: DeckLevels = { peakL: 0, peakR: 0, rmsL: 0, rmsR: 0, clip: false };
  private levelCacheAt = 0;
  private filterValue = 0;
  private filterBiquadOn = true;
  private filterOffTimer: number | null = null;
  private xfGain: GainNode;

  // État transport / lecture
  duration = 0;
  playing = false;
  private trackLoaded = false;
  private loadToken = 0;

  private baseRate = 1;
  private bend = 1;
  private masterTempo = false;

  private cuePoint = 0;
  private cuePreview = false;

  private loopActive = false;
  private loopStart = 0;
  private loopEnd = 0;

  private jogActive = false;

  // Suivi de position (interpolation entre les messages du worklet)
  private repPos = 0;
  private repRate = 0;
  private repAt = 0;
  private ignorePosUntil = 0;

  private autoTuneState: AutoTuneState = {
    enabled: false,
    key: 0,
    scale: 'major',
    strength: 0.8,
    speed: 0.5,
  };
  private autoTuneInfo: AutoTuneInfo = {
    f0: 0,
    midi: 0,
    targetMidi: null,
    confidence: 0,
    cents: 0,
    ratio: 1,
    enabled: false,
  };

  onTransport?: (playing: boolean) => void;
  onEnded?: () => void;
  onCuePoint?: (sec: number) => void;

  constructor(ctx: AudioContext, id: DeckId, engine: AudioEngine, fxStates: Record<FxType, FxState>) {
    this.ctx = ctx;
    this.id = id;
    this.engine = engine;

    const workletOpts: AudioWorkletNodeOptions = {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
    };

    this.source = new AudioWorkletNode(ctx, 'deck-source', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
    });
    this.autoTuneNode = new AudioWorkletNode(ctx, 'auto-tune', workletOpts);
    this.source.port.addEventListener('message', this.handleWorkletMessage);
    this.autoTuneNode.port.addEventListener('message', this.handleAutoTuneMessage);
    // Avec addEventListener, MessagePort exige un appel explicite à start()
    this.source.port.start();
    this.autoTuneNode.port.start();

    this.gainStage = ctx.createGain();
    this.gainStage.gain.value = 1;

    // --- EQ 3 bandes (séparation de spectre + gains de bande pour les kills) ---
    this.lowLP = ctx.createBiquadFilter();
    this.lowLP.type = 'lowpass';
    this.lowLP.frequency.value = 250;
    this.lowLP.Q.value = 0.7071;

    this.midHP = ctx.createBiquadFilter();
    this.midHP.type = 'highpass';
    this.midHP.frequency.value = 250;
    this.midHP.Q.value = 0.7071;
    this.midLP = ctx.createBiquadFilter();
    this.midLP.type = 'lowpass';
    this.midLP.frequency.value = 2500;
    this.midLP.Q.value = 0.7071;

    this.highHP = ctx.createBiquadFilter();
    this.highHP.type = 'highpass';
    this.highHP.frequency.value = 2500;
    this.highHP.Q.value = 0.7071;

    this.lowGain = ctx.createGain();
    this.midGain = ctx.createGain();
    this.highGain = ctx.createGain();
    this.lowGain.gain.value = 1;
    this.midGain.gain.value = 1;
    this.highGain.gain.value = 1;
    this.eqSum = ctx.createGain();

    // --- Filtre résonant avec bypass propre (dry/wet) ---
    this.filterIn = ctx.createGain();
    this.filterDry = ctx.createGain();
    this.filterWet = ctx.createGain();
    this.filterBiquad = ctx.createBiquadFilter();
    this.filterBiquad.type = 'allpass';
    this.filterBiquad.frequency.value = 1000;
    this.filterBiquad.Q.value = 0.9;
    this.filterOut = ctx.createGain();
    this.filterDry.gain.value = 1;
    this.filterWet.gain.value = 0;

    this.fx = new FxChain(ctx, fxStates);

    this.cueSend = ctx.createGain();
    this.cueSend.gain.value = 0;
    this.volumeGain = ctx.createGain();
    this.volumeGain.gain.value = volumeToGain(0.85);

    this.splitter = ctx.createChannelSplitter(2);
    this.analyserL = ctx.createAnalyser();
    this.analyserL.fftSize = 512;
    this.analyserL.smoothingTimeConstant = 0.3;
    this.analyserR = ctx.createAnalyser();
    this.analyserR.fftSize = 512;
    this.analyserR.smoothingTimeConstant = 0.3;

    this.xfGain = ctx.createGain();
    this.xfGain.gain.value = 0.707;

    // --- Connexions ---
    this.source.connect(this.autoTuneNode);
    this.autoTuneNode.connect(this.gainStage);

    this.gainStage.connect(this.lowLP);
    this.lowLP.connect(this.lowGain);
    this.lowGain.connect(this.eqSum);

    this.gainStage.connect(this.midHP);
    this.midHP.connect(this.midLP);
    this.midLP.connect(this.midGain);
    this.midGain.connect(this.eqSum);

    this.gainStage.connect(this.highHP);
    this.highHP.connect(this.highGain);
    this.highGain.connect(this.eqSum);

    this.eqSum.connect(this.filterIn);
    this.filterIn.connect(this.filterDry);
    this.filterDry.connect(this.filterOut);
    this.filterIn.connect(this.filterBiquad);
    this.filterBiquad.connect(this.filterWet);
    this.filterWet.connect(this.filterOut);

    this.filterOut.connect(this.fx.input);
    // Tap CUE pre-fader (PFL)
    this.fx.output.connect(this.cueSend);
    this.cueSend.connect(engine.cueBus);
    // Voie principale
    this.fx.output.connect(this.volumeGain);
    this.volumeGain.connect(this.splitter);
    this.splitter.connect(this.analyserL, 0);
    this.splitter.connect(this.analyserR, 1);
    this.analyserL.connect(engine.meterSink);
    this.analyserR.connect(engine.meterSink);
    this.volumeGain.connect(this.xfGain);
    this.xfGain.connect(engine.masterBus);

    this.repAt = performance.now();
  }

  private handleWorkletMessage = (ev: MessageEvent): void => {
    const m = ev.data;
    if (!m) return;
    if (m.type === 'pos') {
      const now = performance.now();
      if (now >= this.ignorePosUntil) {
        this.repPos = m.pos;
        this.repRate = m.rate;
        this.repAt = now;
      }
    } else if (m.type === 'ended') {
      if (this.playing) {
        this.playing = false;
        this.repPos = this.duration;
        this.repRate = 0;
        this.repAt = performance.now();
        this.onTransport?.(false);
        this.onEnded?.();
      }
    }
  };

  private handleAutoTuneMessage = (ev: MessageEvent): void => {
    const m = ev.data;
    if (!m || m.type !== 'pitch') return;
    this.autoTuneInfo = {
      f0: m.f0 || 0,
      midi: m.midi || 0,
      targetMidi: m.targetMidi ?? null,
      confidence: m.confidence || 0,
      cents: m.cents || 0,
      ratio: m.ratio || 1,
      enabled: !!m.enabled,
    };
  };

  // ---------------------------------------------------------------------------
  // Chargement
  // ---------------------------------------------------------------------------

  async loadFile(file: File, predecoded?: AudioBuffer | null): Promise<number> {
    const token = ++this.loadToken;
    this.playing = false;
    this.cuePreview = false;
    this.jogActive = false;
    this.loopActive = false;
    this.loopStart = 0;
    this.loopEnd = 0;
    this.cuePoint = 0;
    this.source.port.postMessage({ type: 'setJog', active: false, rate: 0 });
    this.source.port.postMessage({ type: 'pause' });

    let buf: AudioBuffer;
    if (predecoded && predecoded.length > 0 && Math.abs(predecoded.sampleRate - this.ctx.sampleRate) < 1) {
      // Tampon déjà décodé à l'import : aucun décodage supplémentaire.
      buf = predecoded;
    } else {
      const raw = await file.arrayBuffer();
      if (token !== this.loadToken) throw new Error('Chargement remplacé.');
      buf = await this.ctx.decodeAudioData(raw);
      if (token !== this.loadToken) throw new Error('Chargement remplacé.');
    }

    const len = buf.length;
    if (len === 0) throw new Error('Fichier audio vide.');

    const L = new Float32Array(len);
    L.set(buf.getChannelData(0));
    let R: Float32Array;
    if (buf.numberOfChannels > 1) {
      R = new Float32Array(len);
      R.set(buf.getChannelData(1));
    } else {
      R = new Float32Array(L);
    }

    this.duration = len / this.ctx.sampleRate;
    this.repPos = 0;
    this.repRate = 0;
    this.repAt = performance.now();

    await new Promise<void>((resolve) => {
      const onMsg = (ev: MessageEvent): void => {
        if (ev.data && ev.data.type === 'loaded') {
          this.source.port.removeEventListener('message', onMsg);
          resolve();
        }
      };
      this.source.port.addEventListener('message', onMsg);
      this.source.port.postMessage({ type: 'load', left: L, right: R, length: len }, [L.buffer, R.buffer]);
    });

    if (token !== this.loadToken) throw new Error('Chargement remplacé.');

    this.trackLoaded = true;
    this.duration = len / this.ctx.sampleRate;
    this.playing = false;
    this.repPos = 0;
    this.repRate = 0;
    this.repAt = performance.now();
    this.ignorePosUntil = 0;
    return this.duration;
  }

  unload(): void {
    this.loadToken++;
    this.trackLoaded = false;
    this.playing = false;
    this.cuePreview = false;
    this.jogActive = false;
    this.loopActive = false;
    this.duration = 0;
    this.baseRate = 1;
    this.bend = 1;
    this.autoTuneState = { ...this.autoTuneState, enabled: false };
    this.source.port.postMessage({ type: 'unload' });
    this.autoTuneNode.port.postMessage({ type: 'config', enabled: false });
    this.fx.clearAll();
  }

  isLoaded(): boolean {
    return this.trackLoaded;
  }

  // ---------------------------------------------------------------------------
  // Transport
  // ---------------------------------------------------------------------------

  private sendSeek(target: number): void {
    const pos = clamp(target, 0, Math.max(0, this.duration - 0.001));
    this.repPos = pos;
    this.repRate = 0;
    this.repAt = performance.now();
    this.ignorePosUntil = performance.now() + 40;
    this.source.port.postMessage({ type: 'seek', pos });
  }

  getPosition(): number {
    if (!this.trackLoaded) return 0;
    const now = performance.now();
    let pos = this.repPos;
    if (now >= this.ignorePosUntil) {
      pos += ((now - this.repAt) / 1000) * this.repRate;
    } else {
      pos = this.repPos;
    }
    if (this.loopActive && this.loopEnd > this.loopStart) {
      const len = this.loopEnd - this.loopStart;
      if (pos >= this.loopEnd || pos < this.loopStart) {
        let p = (pos - this.loopStart) % len;
        if (p < 0) p += len;
        pos = this.loopStart + p;
      }
    } else {
      if (pos < 0) pos = 0;
      if (pos > this.duration) pos = this.duration;
    }
    return pos;
  }

  play(): void {
    if (!this.trackLoaded) return;
    const pos = this.getPosition();
    if (pos >= this.duration - 0.02) {
      this.sendSeek(this.cuePoint >= 0 && this.cuePoint < this.duration - 0.02 ? this.cuePoint : 0);
    }
    this.playing = true;
    this.source.port.postMessage({ type: 'play' });
    this.onTransport?.(true);
  }

  pause(): void {
    if (!this.trackLoaded) return;
    if (!this.playing) return;
    this.playing = false;
    this.source.port.postMessage({ type: 'pause' });
    this.onTransport?.(false);
  }

  togglePlay(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  seek(sec: number): void {
    if (!this.trackLoaded) return;
    this.sendSeek(sec);
  }

  cueDown(): void {
    if (!this.trackLoaded) return;
    if (this.playing) {
      this.sendSeek(this.cuePoint);
      this.pause();
    } else {
      const pos = clamp(this.getPosition(), 0, Math.max(0, this.duration - 0.01));
      this.cuePoint = pos;
      this.onCuePoint?.(pos);
      this.cuePreview = true;
      this.play();
    }
  }

  cueUp(): void {
    if (this.cuePreview) {
      this.cuePreview = false;
      this.pause();
      this.sendSeek(this.cuePoint);
    }
  }

  returnToCue(): void {
    if (!this.trackLoaded) return;
    this.sendSeek(this.cuePoint);
  }

  playFromStart(): void {
    if (!this.trackLoaded) return;
    this.sendSeek(0);
    this.play();
  }

  getCuePoint(): number {
    return this.cuePoint;
  }

  setCuePoint(sec: number): void {
    this.cuePoint = clamp(sec, 0, this.duration);
  }

  // ---------------------------------------------------------------------------
  // Pitch / tempo / jog
  // ---------------------------------------------------------------------------

  setBaseRate(rate: number): void {
    this.baseRate = clamp(rate, 0, 4);
    this.source.port.postMessage({ type: 'setBaseRate', value: this.baseRate });
  }

  setBend(mult: number): void {
    this.bend = mult;
    this.source.port.postMessage({ type: 'setBend', value: mult });
  }

  setMasterTempo(on: boolean): void {
    this.masterTempo = on;
    this.source.port.postMessage({ type: 'setMasterTempo', value: on });
  }

  jogStart(mode: JogMode, isPlaying: boolean): void {
    if (!this.trackLoaded) return;
    if (mode === 'vinyl' || !isPlaying) {
      this.jogActive = true;
      this.source.port.postMessage({ type: 'setJog', active: true, rate: 0 });
    }
  }

  jogMove(mode: JogMode, revPerSec: number, isPlaying: boolean): void {
    if (!this.trackLoaded) return;
    const RATE_PER_REV = 1 / 0.6; // 0.6 tour/s ⇒ vitesse normale
    if (mode === 'vinyl' || !isPlaying) {
      if (!this.jogActive) {
        this.jogActive = true;
        this.source.port.postMessage({ type: 'setJog', active: true, rate: 0 });
      }
      const r = clamp(revPerSec * RATE_PER_REV, -6, 6);
      this.source.port.postMessage({ type: 'setJog', active: true, rate: r });
    } else {
      // Mode CDJ en lecture : pitch bend temporaire
      const bendAmt = clamp(revPerSec * 0.05, -0.09, 0.09);
      this.setBend(1 + bendAmt);
    }
  }

  jogEnd(mode: JogMode, isPlaying: boolean): void {
    if (!this.trackLoaded) return;
    if (mode === 'vinyl' || !isPlaying) {
      this.jogActive = false;
      this.source.port.postMessage({ type: 'setJog', active: false, rate: 0 });
    } else {
      this.setBend(1);
    }
  }

  // ---------------------------------------------------------------------------
  // Boucles
  // ---------------------------------------------------------------------------

  setLoop(start: number, end: number, active: boolean): void {
    if (!this.trackLoaded) return;
    const s = clamp(start, 0, this.duration);
    const e = clamp(end, 0, this.duration);
    this.loopStart = s;
    this.loopEnd = e;
    this.loopActive = active && e - s > 0.02;
    this.source.port.postMessage({ type: 'setLoop', active: this.loopActive, start: s, end: e });
    if (this.loopActive) {
      const p = this.getPosition();
      if (p < s || p >= e) {
        this.repPos = s;
        this.repRate = 0;
        this.repAt = performance.now();
      }
    }
  }

  clearLoop(): void {
    this.loopActive = false;
    this.source.port.postMessage({ type: 'clearLoop' });
  }

  // ---------------------------------------------------------------------------
  // Mixage : gain, EQ, filtre, fader, cue, FX, Auto-Tune
  // ---------------------------------------------------------------------------

  setGain(v: number): void {
    this.gainStage.gain.setTargetAtTime(clamp(v, 0, 2), this.ctx.currentTime, 0.02);
  }

  setVolume(v: number): void {
    this.volumeGain.gain.setTargetAtTime(volumeToGain(v), this.ctx.currentTime, 0.015);
  }

  setCrossfaderGain(v: number): void {
    this.xfGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.012);
  }

  setCueSend(on: boolean): void {
    this.cueSend.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.012);
  }

  setEq(high: number, mid: number, low: number, kills: { high: boolean; mid: boolean; low: boolean }): void {
    const now = this.ctx.currentTime;
    const toGain = (knob: number, kill: boolean): number => {
      if (kill) return 0;
      const k = clamp(knob, -1, 1);
      const db = k >= 0 ? k * 6 : k * 26;
      return Math.pow(10, db / 20);
    };
    // setTargetAtTime n'atteint jamais exactement 0 : rampe linéaire courte pour les kills
    const apply = (param: AudioParam, value: number) => {
      if (value === 0) {
        param.cancelScheduledValues(now);
        param.setTargetAtTime(0, now, 0.012);
      } else {
        param.setTargetAtTime(value, now, 0.02);
      }
    };
    apply(this.lowGain.gain, toGain(low, kills.low));
    apply(this.midGain.gain, toGain(mid, kills.mid));
    apply(this.highGain.gain, toGain(high, kills.high));
  }

  setFilter(knob: number): void {
    const v = clamp(knob, -1, 1);
    this.filterValue = v;
    const now = this.ctx.currentTime;
    const a = Math.abs(v);
    if (a < 0.004) {
      this.filterWet.gain.setTargetAtTime(0, now, 0.015);
      this.filterDry.gain.setTargetAtTime(1, now, 0.015);
      // Débranche le biquad après le fondu : aucun calcul de filtre tant que le filtre est au repos.
      if (this.filterBiquadOn && this.filterOffTimer === null) {
        this.filterOffTimer = window.setTimeout(() => {
          this.filterOffTimer = null;
          if (Math.abs(this.filterValue) >= 0.004 || !this.filterBiquadOn) return;
          try {
            this.filterBiquad.disconnect(this.filterWet);
          } catch {
            /* ignore */
          }
          this.filterBiquadOn = false;
        }, 130);
      }
      return;
    }
    if (this.filterOffTimer !== null) {
      window.clearTimeout(this.filterOffTimer);
      this.filterOffTimer = null;
    }
    if (!this.filterBiquadOn) {
      try {
        this.filterBiquad.connect(this.filterWet);
      } catch {
        /* ignore */
      }
      this.filterBiquadOn = true;
    }
    if (v < 0) {
      // Low-pass : de 20 kHz (v→0⁻) à 200 Hz (v = -1)
      this.filterBiquad.type = 'lowpass';
      const freq = 20000 * Math.pow(0.01, -v);
      this.filterBiquad.frequency.setTargetAtTime(clamp(freq, 100, 20000), now, 0.02);
      this.filterBiquad.Q.setTargetAtTime(0.9 + a * 2.5, now, 0.02);
    } else {
      // High-pass : de 20 Hz (v→0⁺) à 8 kHz (v = 1)
      this.filterBiquad.type = 'highpass';
      const freq = 20 * Math.pow(400, v);
      this.filterBiquad.frequency.setTargetAtTime(clamp(freq, 20, 18000), now, 0.02);
      this.filterBiquad.Q.setTargetAtTime(0.9 + a * 2.5, now, 0.02);
    }
    // wet = a, dry = 1 - a
    this.filterWet.gain.setTargetAtTime(a, now, 0.015);
    this.filterDry.gain.setTargetAtTime(1 - a, now, 0.015);
  }

  setFx(type: FxType, state: FxState): void {
    this.fx.setEffect(type, state);
  }

  setFxBeatDur(sec: number): void {
    this.fx.setBeatDur(sec);
  }

  setAutoTune(state: AutoTuneState): void {
    this.autoTuneState = { ...state };
    if (!state.enabled) {
      // Reflète immédiatement l'état dans l'UI (le worklet se met en veille sans message).
      this.autoTuneInfo = { ...this.autoTuneInfo, enabled: false, f0: 0, confidence: 0, cents: 0, ratio: 1, targetMidi: null };
    } else {
      this.autoTuneInfo = { ...this.autoTuneInfo, enabled: true };
    }
    this.autoTuneNode.port.postMessage({
      type: 'config',
      enabled: state.enabled,
      key: state.key,
      scale: state.scale,
      strength: state.strength,
      speed: state.speed,
    });
  }

  getAutoTuneInfo(): AutoTuneInfo {
    return this.autoTuneInfo;
  }

  // ---------------------------------------------------------------------------
  // Niveaux
  // ---------------------------------------------------------------------------

  getLevels(): DeckLevels {
    const now = performance.now();
    if (now - this.levelCacheAt < 30) return this.levelCache;
    this.analyserL.getFloatTimeDomainData(this.meterL);
    this.analyserR.getFloatTimeDomainData(this.meterR);
    let peakL = 0;
    let peakR = 0;
    let sumL = 0;
    let sumR = 0;
    const n = this.meterL.length;
    for (let i = 0; i < n; i++) {
      const l = this.meterL[i];
      const r = this.meterR[i];
      const al = l < 0 ? -l : l;
      const ar = r < 0 ? -r : r;
      if (al > peakL) peakL = al;
      if (ar > peakR) peakR = ar;
      sumL += l * l;
      sumR += r * r;
    }
    this.levelCacheAt = now;
    this.levelCache = {
      peakL,
      peakR,
      rmsL: Math.sqrt(sumL / n),
      rmsR: Math.sqrt(sumR / n),
      clip: peakL > 0.985 || peakR > 0.985,
    };
    return this.levelCache;
  }

  dispose(): void {
    try {
      if (this.filterOffTimer !== null) window.clearTimeout(this.filterOffTimer);
      this.source.port.removeEventListener('message', this.handleWorkletMessage);
      this.autoTuneNode.port.removeEventListener('message', this.handleAutoTuneMessage);
      this.fx.dispose();
      this.source.disconnect();
      this.autoTuneNode.disconnect();
    } catch {
      /* ignore */
    }
  }
}
