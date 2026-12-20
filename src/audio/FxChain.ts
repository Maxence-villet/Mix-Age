import type { FxState, FxType } from '../types';
import { clamp } from '../types';

interface Block {
  in: GainNode;
  out: GainNode;
  dry: GainNode;
  wet: GainNode;
}

/** Courbe tonale partagée : 0 = sombre (~400 Hz), 1 = ouvert (~14,4 kHz). */
function toneHz(tone: number, lo = 400, hi = 14400): number {
  return lo + Math.pow(clamp(tone, 0, 1), 2) * (hi - lo);
}

/**
 * Chaîne d'effets insérée dans le flux d'un deck (après l'EQ/filtre, avant le fader).
 * Tous les effets sont présents en série ; chacun possède un chemin dry et un chemin wet.
 * Chaque effet expose 4 paramètres réels p1..p4 (voir fxDefs.ts).
 * Les effets à base de worklet (repeat/trans/noise) sont traités par fx-processor.js.
 */
export class FxChain {
  readonly input: GainNode;
  readonly output: GainNode;

  private ctx: AudioContext;
  private states: Record<FxType, FxState>;
  private beatDur = 0.5;
  private wetConnected: Partial<Record<FxType, boolean>> = {};
  private wetTimers: Partial<Record<FxType, number>> = {};
  private lfoConnected: Record<string, boolean> = {};
  private disposed = false;

  // Echo
  private bEcho: Block;
  private echoDelay: DelayNode;
  private echoTone: BiquadFilterNode;
  private echoFb: GainNode;
  private echoLfo: OscillatorNode;
  private echoMod: GainNode;

  // Delay
  private bDelay: Block;
  private delayDelay: DelayNode;
  private delayTone: BiquadFilterNode;
  private delayFb: GainNode;
  private delayLfo: OscillatorNode;
  private delayMod: GainNode;

  // Reverb
  private bReverb: Block;
  private reverbPre: DelayNode;
  private reverbLowcut: BiquadFilterNode;
  private convolver: ConvolverNode;
  private reverbTone: BiquadFilterNode;
  private reverbDecay = -1;
  private reverbTimer: number | null = null;

  // Flanger
  private bFlanger: Block;
  private flangerDelay: DelayNode;
  private flangerTone: BiquadFilterNode;
  private flangerDepth: GainNode;
  private flangerFb: GainNode;
  private flangerLfo: OscillatorNode;

  // Phaser
  private bPhaser: Block;
  private phaserStages: BiquadFilterNode[] = [];
  private phaserDepth: GainNode;
  private phaserFb: GainNode;
  private phaserLfo: OscillatorNode;

  // Chorus
  private bChorus: Block;
  private chorusDelayL: DelayNode;
  private chorusDelayR: DelayNode;
  private chorusDepthL: GainNode;
  private chorusDepthR: GainNode;
  private chorusTone: BiquadFilterNode;
  private chorusLfo: OscillatorNode;

  // Filtres HP / LP (pente réglable : 2 ou 4 pôles, modulation LFO)
  private bHp: Block;
  private hpFilter1: BiquadFilterNode;
  private hpFilter2: BiquadFilterNode;
  private hpDirect: GainNode;
  private hpSecond: GainNode;
  private hpSum: GainNode;
  private hpLfo: OscillatorNode;
  private hpMod: GainNode;

  private bLp: Block;
  private lpFilter1: BiquadFilterNode;
  private lpFilter2: BiquadFilterNode;
  private lpDirect: GainNode;
  private lpSecond: GainNode;
  private lpSum: GainNode;
  private lpLfo: OscillatorNode;
  private lpMod: GainNode;

  // Worklets
  private bRepeat: Block;
  private repeatNode: AudioWorkletNode;
  private bTrans: Block;
  private transNode: AudioWorkletNode;
  private bNoise: Block;
  private noiseNode: AudioWorkletNode;

  constructor(ctx: AudioContext, initialStates: Record<FxType, FxState>) {
    this.ctx = ctx;
    this.states = initialStates;
    this.input = ctx.createGain();
    this.output = ctx.createGain();

    // ----- Echo -----
    this.bEcho = this.createBlock();
    this.echoDelay = ctx.createDelay(4);
    this.echoDelay.delayTime.value = 0.5;
    this.echoTone = ctx.createBiquadFilter();
    this.echoTone.type = 'lowpass';
    this.echoTone.frequency.value = 6000;
    this.echoFb = ctx.createGain();
    this.echoFb.gain.value = 0;
    this.echoLfo = ctx.createOscillator();
    this.echoLfo.type = 'sine';
    this.echoLfo.frequency.value = 0.35;
    this.echoMod = ctx.createGain();
    this.echoMod.gain.value = 0;
    this.echoMod.connect(this.echoDelay.delayTime);
    this.echoLfo.start();
    this.bEcho.in.connect(this.echoDelay);
    this.echoDelay.connect(this.echoTone);
    this.echoTone.connect(this.echoFb);
    this.echoFb.connect(this.echoDelay);
    this.bEcho.wet.gain.value = 0;
    this.bEcho.dry.gain.value = 1;

    // ----- Delay -----
    this.bDelay = this.createBlock();
    this.delayDelay = ctx.createDelay(2);
    this.delayDelay.delayTime.value = 0.35;
    this.delayTone = ctx.createBiquadFilter();
    this.delayTone.type = 'lowpass';
    this.delayTone.frequency.value = 5000;
    this.delayFb = ctx.createGain();
    this.delayFb.gain.value = 0;
    this.delayLfo = ctx.createOscillator();
    this.delayLfo.type = 'sine';
    this.delayLfo.frequency.value = 0.27;
    this.delayMod = ctx.createGain();
    this.delayMod.gain.value = 0;
    this.delayMod.connect(this.delayDelay.delayTime);
    this.delayLfo.start();
    this.bDelay.in.connect(this.delayDelay);
    this.delayDelay.connect(this.delayTone);
    this.delayTone.connect(this.delayFb);
    this.delayFb.connect(this.delayDelay);
    this.bDelay.wet.gain.value = 0;
    this.bDelay.dry.gain.value = 1;

    // ----- Reverb -----
    this.bReverb = this.createBlock();
    this.reverbPre = ctx.createDelay(0.3);
    this.reverbPre.delayTime.value = 0;
    this.reverbLowcut = ctx.createBiquadFilter();
    this.reverbLowcut.type = 'highpass';
    this.reverbLowcut.frequency.value = 20;
    this.reverbLowcut.Q.value = 0.7;
    this.convolver = ctx.createConvolver();
    this.convolver.normalize = true;
    this.reverbTone = ctx.createBiquadFilter();
    this.reverbTone.type = 'lowpass';
    this.reverbTone.frequency.value = 6000;
    this.bReverb.in.connect(this.reverbPre);
    this.reverbPre.connect(this.reverbLowcut);
    this.reverbLowcut.connect(this.convolver);
    this.convolver.connect(this.reverbTone);
    this.bReverb.wet.gain.value = 0;
    this.bReverb.dry.gain.value = 1;
    this.convolver.buffer = this.makeImpulse(2.2);
    this.reverbDecay = 2.2;

    // ----- Flanger -----
    this.bFlanger = this.createBlock();
    this.flangerDelay = ctx.createDelay(0.05);
    this.flangerDelay.delayTime.value = 0.006;
    this.flangerTone = ctx.createBiquadFilter();
    this.flangerTone.type = 'lowpass';
    this.flangerTone.frequency.value = 14000;
    this.flangerFb = ctx.createGain();
    this.flangerFb.gain.value = 0;
    this.flangerLfo = ctx.createOscillator();
    this.flangerLfo.type = 'sine';
    this.flangerLfo.frequency.value = 0.35;
    this.flangerDepth = ctx.createGain();
    this.flangerDepth.gain.value = 0.002;
    this.flangerDepth.connect(this.flangerDelay.delayTime);
    this.flangerLfo.start();
    this.bFlanger.in.connect(this.flangerDelay);
    this.flangerDelay.connect(this.flangerTone);
    this.flangerDelay.connect(this.flangerFb);
    this.flangerFb.connect(this.flangerDelay);
    this.bFlanger.wet.gain.value = 0;
    this.bFlanger.dry.gain.value = 1;

    // ----- Phaser -----
    this.bPhaser = this.createBlock();
    this.phaserLfo = ctx.createOscillator();
    this.phaserLfo.type = 'sine';
    this.phaserLfo.frequency.value = 0.4;
    this.phaserDepth = ctx.createGain();
    this.phaserDepth.gain.value = 500;
    this.phaserLfo.start();
    let phPrev: AudioNode = this.bPhaser.in;
    for (let i = 0; i < 4; i++) {
      const ap = ctx.createBiquadFilter();
      ap.type = 'allpass';
      ap.frequency.value = 900;
      ap.Q.value = 0.8;
      this.phaserDepth.connect(ap.frequency);
      phPrev.connect(ap);
      phPrev = ap;
      this.phaserStages.push(ap);
    }
    this.phaserFb = ctx.createGain();
    this.phaserFb.gain.value = 0;
    phPrev.connect(this.phaserFb);
    this.phaserFb.connect(this.phaserStages[0]);
    this.bPhaser.wet.gain.value = 0;
    this.bPhaser.dry.gain.value = 1;

    // ----- Chorus -----
    this.bChorus = this.createBlock();
    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);
    this.chorusDelayL = ctx.createDelay(0.06);
    this.chorusDelayR = ctx.createDelay(0.06);
    this.chorusDelayL.delayTime.value = 0.016;
    this.chorusDelayR.delayTime.value = 0.016;
    this.chorusLfo = ctx.createOscillator();
    this.chorusLfo.type = 'sine';
    this.chorusLfo.frequency.value = 0.6;
    this.chorusDepthL = ctx.createGain();
    this.chorusDepthR = ctx.createGain();
    this.chorusDepthL.gain.value = 0.002;
    this.chorusDepthR.gain.value = -0.002;
    this.chorusTone = ctx.createBiquadFilter();
    this.chorusTone.type = 'lowpass';
    this.chorusTone.frequency.value = 14000;
    this.chorusDepthL.connect(this.chorusDelayL.delayTime);
    this.chorusDepthR.connect(this.chorusDelayR.delayTime);
    this.chorusLfo.start();
    this.bChorus.in.connect(splitter);
    splitter.connect(this.chorusDelayL, 0);
    splitter.connect(this.chorusDelayR, 1);
    this.chorusDelayL.connect(merger, 0, 0);
    this.chorusDelayR.connect(merger, 0, 1);
    merger.connect(this.chorusTone);
    this.bChorus.wet.gain.value = 0;
    this.bChorus.dry.gain.value = 1;

    // ----- HP (2 pôles + 2e paire commutable => 4 pôles) -----
    this.bHp = this.createBlock();
    this.hpFilter1 = ctx.createBiquadFilter();
    this.hpFilter1.type = 'highpass';
    this.hpFilter1.frequency.value = 900;
    this.hpFilter1.Q.value = 1.2;
    this.hpFilter2 = ctx.createBiquadFilter();
    this.hpFilter2.type = 'highpass';
    this.hpFilter2.frequency.value = 900;
    this.hpFilter2.Q.value = 1.2;
    this.hpDirect = ctx.createGain();
    this.hpDirect.gain.value = 1;
    this.hpSecond = ctx.createGain();
    this.hpSecond.gain.value = 0;
    this.hpSum = ctx.createGain();
    this.hpLfo = ctx.createOscillator();
    this.hpLfo.type = 'sine';
    this.hpLfo.frequency.value = 0.3;
    this.hpMod = ctx.createGain();
    this.hpMod.gain.value = 0;
    this.hpMod.connect(this.hpFilter1.frequency);
    this.hpMod.connect(this.hpFilter2.frequency);
    this.hpLfo.start();
    this.bHp.in.connect(this.hpFilter1);
    this.hpFilter1.connect(this.hpDirect);
    this.hpDirect.connect(this.hpSum);
    this.hpFilter1.connect(this.hpFilter2);
    this.hpFilter2.connect(this.hpSecond);
    this.hpSecond.connect(this.hpSum);
    this.bHp.dry.gain.value = 1;
    this.bHp.wet.gain.value = 0;

    // ----- LP -----
    this.bLp = this.createBlock();
    this.lpFilter1 = ctx.createBiquadFilter();
    this.lpFilter1.type = 'lowpass';
    this.lpFilter1.frequency.value = 5000;
    this.lpFilter1.Q.value = 1.2;
    this.lpFilter2 = ctx.createBiquadFilter();
    this.lpFilter2.type = 'lowpass';
    this.lpFilter2.frequency.value = 5000;
    this.lpFilter2.Q.value = 1.2;
    this.lpDirect = ctx.createGain();
    this.lpDirect.gain.value = 1;
    this.lpSecond = ctx.createGain();
    this.lpSecond.gain.value = 0;
    this.lpSum = ctx.createGain();
    this.lpLfo = ctx.createOscillator();
    this.lpLfo.type = 'sine';
    this.lpLfo.frequency.value = 0.24;
    this.lpMod = ctx.createGain();
    this.lpMod.gain.value = 0;
    this.lpMod.connect(this.lpFilter1.frequency);
    this.lpMod.connect(this.lpFilter2.frequency);
    this.lpLfo.start();
    this.bLp.in.connect(this.lpFilter1);
    this.lpFilter1.connect(this.lpDirect);
    this.lpDirect.connect(this.lpSum);
    this.lpFilter1.connect(this.lpFilter2);
    this.lpFilter2.connect(this.lpSecond);
    this.lpSecond.connect(this.lpSum);
    this.bLp.dry.gain.value = 1;
    this.bLp.wet.gain.value = 0;

    // ----- Worklets -----
    const workletOpts: AudioWorkletNodeOptions = {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
    };

    this.bRepeat = this.createBlock();
    this.repeatNode = new AudioWorkletNode(ctx, 'fx-processor', workletOpts);
    this.bRepeat.in.connect(this.repeatNode);
    this.bRepeat.dry.gain.value = 1;
    this.bRepeat.wet.gain.value = 0;

    this.bTrans = this.createBlock();
    this.transNode = new AudioWorkletNode(ctx, 'fx-processor', workletOpts);
    this.bTrans.in.connect(this.transNode);
    this.bTrans.dry.gain.value = 1;
    this.bTrans.wet.gain.value = 0;

    this.bNoise = this.createBlock();
    this.noiseNode = new AudioWorkletNode(ctx, 'fx-processor', workletOpts);
    this.bNoise.in.connect(this.noiseNode);
    this.bNoise.dry.gain.value = 1;
    this.bNoise.wet.gain.value = 0;

    // ----- Mise en série des blocs -----
    const chain: Block[] = [
      this.bEcho,
      this.bDelay,
      this.bReverb,
      this.bFlanger,
      this.bPhaser,
      this.bChorus,
      this.bHp,
      this.bLp,
      this.bRepeat,
      this.bTrans,
      this.bNoise,
    ];
    let prev: AudioNode = this.input;
    for (const b of chain) {
      prev.connect(b.in);
      prev = b.out;
    }
    prev.connect(this.output);
  }

  private createBlock(): Block {
    const inp = this.ctx.createGain();
    const out = this.ctx.createGain();
    const dry = this.ctx.createGain();
    const wet = this.ctx.createGain();
    inp.connect(dry);
    dry.connect(out);
    wet.connect(out);
    dry.gain.value = 1;
    wet.gain.value = 0;
    return { in: inp, out, dry, wet };
  }

  private smooth(param: AudioParam, value: number, tau = 0.015): void {
    param.setTargetAtTime(value, this.ctx.currentTime, tau);
  }

  private makeImpulse(seconds: number): AudioBuffer {
    const sr = this.ctx.sampleRate;
    const len = Math.max(1, Math.floor(sr * clamp(seconds, 0.2, 6)));
    const buf = this.ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // bruit × décroissance exponentielle lissée
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.6) * (1 - 0.5 * t);
      }
    }
    return buf;
  }

  private scheduleReverbIR(seconds: number): void {
    if (this.reverbTimer !== null) window.clearTimeout(this.reverbTimer);
    this.reverbTimer = window.setTimeout(() => {
      this.reverbTimer = null;
      if (Math.abs(seconds - this.reverbDecay) < 0.01) return;
      this.reverbDecay = seconds;
      this.convolver.buffer = this.makeImpulse(seconds);
    }, 120);
  }

  setBeatDur(sec: number): void {
    const v = clamp(sec, 0.1, 3);
    if (Math.abs(v - this.beatDur) < 0.0005) return;
    this.beatDur = v;
    // Re-applique les effets dépendant du tempo
    this.setEffect('echo', this.states.echo);
    this.setEffect('beatRepeat', this.states.beatRepeat);
    this.setEffect('roll', this.states.roll);
    this.setEffect('loopRoll', this.states.loopRoll);
    this.setEffect('trans', this.states.trans);
  }

  private connectLfo(key: string, osc: OscillatorNode, targets: AudioNode[]): void {
    if (this.lfoConnected[key]) return;
    for (const t of targets) {
      try {
        osc.connect(t);
      } catch {
        /* ignore */
      }
    }
    this.lfoConnected[key] = true;
  }

  private disconnectLfo(key: string, osc: OscillatorNode, targets: AudioNode[]): void {
    if (!this.lfoConnected[key]) return;
    for (const t of targets) {
      try {
        osc.disconnect(t);
      } catch {
        /* ignore */
      }
    }
    this.lfoConnected[key] = false;
  }

  /**
   * Branche/débranche le chemin wet d'un effet. Débranché, ses nœuds (convolution,
   * allpass, delays, worklets, LFO) ne sont plus tirés par le graphe audio : aucun CPU.
   * Le débranchement est différé après le fondu anti-clic.
   */
  private routeWet(
    type: FxType,
    node: AudioNode,
    block: Block,
    on: boolean,
    opts?: { stillActive?: () => boolean; onEnable?: () => void; onDisable?: () => void },
  ): void {
    const timer = this.wetTimers[type];
    const connected = this.wetConnected[type] === true;
    if (on) {
      if (timer !== undefined) {
        window.clearTimeout(timer);
        this.wetTimers[type] = undefined;
      }
      if (!connected) {
        try {
          node.connect(block.wet);
        } catch {
          /* ignore */
        }
        this.wetConnected[type] = true;
      }
      opts?.onEnable?.();
      return;
    }
    if (connected && timer === undefined) {
      this.wetTimers[type] = window.setTimeout(() => {
        this.wetTimers[type] = undefined;
        if (this.disposed) return;
        if (opts?.stillActive && opts.stillActive()) return;
        try {
          node.disconnect(block.wet);
        } catch {
          /* ignore */
        }
        this.wetConnected[type] = false;
        opts?.onDisable?.();
      }, 130);
    }
  }

  setEffect(type: FxType, state: FxState): void {
    this.states[type] = state;
    const on = state.enabled;
    const inten = clamp(state.intensity, 0, 1);
    const lvl = clamp(state.level, 0, 1);
    const p = state.params ?? {};

    switch (type) {
      case 'echo': {
        const time = clamp((p.p1 ?? 1) * this.beatDur, 0.02, 3.5);
        this.smooth(this.echoDelay.delayTime, time, 0.05);
        this.smooth(this.echoTone.frequency, toneHz(p.p3 ?? 0.7), 0.03);
        this.smooth(this.echoFb.gain, clamp(p.p2 ?? 0.45, 0, 0.85), 0.03);
        // Modulation : léger vibrato de la ligne de retard (±12 ms max)
        this.smooth(this.echoMod.gain, clamp(p.p4 ?? 0, 0, 1) * 0.012, 0.03);
        this.smooth(this.bEcho.wet.gain, on ? inten * lvl * 0.95 : 0);
        this.routeWet('echo', this.echoTone, this.bEcho, on, {
          onEnable: () => this.connectLfo('echo', this.echoLfo, [this.echoMod]),
          onDisable: () => this.disconnectLfo('echo', this.echoLfo, [this.echoMod]),
        });
        break;
      }
      case 'delay': {
        const time = clamp(p.p1 ?? 0.34, 0.02, 1.9);
        this.smooth(this.delayDelay.delayTime, time, 0.05);
        this.smooth(this.delayTone.frequency, toneHz(p.p3 ?? 0.65), 0.03);
        this.smooth(this.delayFb.gain, clamp(p.p2 ?? 0.4, 0, 0.85), 0.03);
        this.smooth(this.delayMod.gain, clamp(p.p4 ?? 0, 0, 1) * 0.006, 0.03);
        this.smooth(this.bDelay.wet.gain, on ? inten * lvl * 0.95 : 0);
        this.routeWet('delay', this.delayTone, this.bDelay, on, {
          onEnable: () => this.connectLfo('delay', this.delayLfo, [this.delayMod]),
          onDisable: () => this.disconnectLfo('delay', this.delayLfo, [this.delayMod]),
        });
        break;
      }
      case 'reverb': {
        const decay = clamp(p.p1 ?? 2.2, 0.4, 6);
        if (Math.abs(decay - this.reverbDecay) > 0.05) this.scheduleReverbIR(decay);
        this.smooth(this.reverbTone.frequency, toneHz(p.p2 ?? 0.6, 350), 0.03);
        this.smooth(this.reverbPre.delayTime, clamp(p.p3 ?? 0, 0, 150) / 1000, 0.05);
        this.smooth(this.reverbLowcut.frequency, clamp(p.p4 ?? 20, 20, 1000), 0.03);
        this.smooth(this.bReverb.wet.gain, on ? inten * lvl * 1.1 : 0);
        this.routeWet('reverb', this.reverbTone, this.bReverb, on);
        break;
      }
      case 'flanger': {
        this.smooth(this.flangerLfo.frequency, clamp(p.p1 ?? 0.35, 0.05, 2), 0.03);
        this.smooth(this.flangerDepth.gain, 0.0005 + clamp(p.p2 ?? 0.6, 0, 1) * 0.004, 0.03);
        this.smooth(this.flangerFb.gain, clamp(p.p3 ?? 0.5, 0, 0.8), 0.03);
        this.smooth(this.flangerTone.frequency, toneHz(p.p4 ?? 1), 0.03);
        this.smooth(this.bFlanger.wet.gain, on ? inten * lvl * 0.8 : 0);
        this.routeWet('flanger', this.flangerTone, this.bFlanger, on, {
          onEnable: () => this.connectLfo('flanger', this.flangerLfo, [this.flangerDepth]),
          onDisable: () => this.disconnectLfo('flanger', this.flangerLfo, [this.flangerDepth]),
        });
        break;
      }
      case 'phaser': {
        const center = clamp(p.p4 ?? 900, 300, 1800);
        const depth = clamp(p.p2 ?? 0.6, 0, 1);
        this.smooth(this.phaserLfo.frequency, clamp(p.p1 ?? 0.4, 0.05, 2), 0.03);
        this.smooth(this.phaserDepth.gain, 50 + depth * Math.min(520, center * 0.7), 0.03);
        const fb = clamp(p.p3 ?? 0.5, 0, 0.8);
        this.smooth(this.phaserFb.gain, fb * 0.85, 0.03);
        for (const ap of this.phaserStages) {
          this.smooth(ap.frequency, center, 0.04);
          this.smooth(ap.Q, 0.55 + fb * 2.4, 0.04);
        }
        this.smooth(this.bPhaser.wet.gain, on ? inten * lvl * 0.85 : 0);
        this.routeWet('phaser', this.phaserStages[3], this.bPhaser, on, {
          onEnable: () => this.connectLfo('phaser', this.phaserLfo, [this.phaserDepth]),
          onDisable: () => this.disconnectLfo('phaser', this.phaserLfo, [this.phaserDepth]),
        });
        break;
      }
      case 'chorus': {
        const baseMs = clamp(p.p3 ?? 16, 8, 30);
        this.smooth(this.chorusLfo.frequency, clamp(p.p1 ?? 0.6, 0.05, 2), 0.03);
        this.smooth(this.chorusDelayL.delayTime, baseMs / 1000, 0.05);
        this.smooth(this.chorusDelayR.delayTime, baseMs / 1000, 0.05);
        const amp = 0.0004 + clamp(p.p2 ?? 0.5, 0, 1) * 0.0035;
        this.smooth(this.chorusDepthL.gain, amp, 0.03);
        this.smooth(this.chorusDepthR.gain, -amp, 0.03);
        this.smooth(this.chorusTone.frequency, toneHz(p.p4 ?? 1), 0.03);
        this.smooth(this.bChorus.wet.gain, on ? inten * lvl * 0.7 : 0);
        this.routeWet('chorus', this.chorusTone, this.bChorus, on, {
          onEnable: () => this.connectLfo('chorus', this.chorusLfo, [this.chorusDepthL, this.chorusDepthR]),
          onDisable: () => this.disconnectLfo('chorus', this.chorusLfo, [this.chorusDepthL, this.chorusDepthR]),
        });
        break;
      }
      case 'hp': {
        const freq = clamp(p.p1 ?? 900, 100, 12000);
        const q = clamp(p.p2 ?? 1.2, 0.3, 16);
        const slope = clamp(p.p3 ?? 0, 0, 1);
        this.smooth(this.hpFilter1.frequency, freq, 0.025);
        this.smooth(this.hpFilter2.frequency, freq, 0.025);
        this.smooth(this.hpFilter1.Q, q, 0.025);
        this.smooth(this.hpFilter2.Q, Math.max(0.3, q * 0.7), 0.025);
        this.smooth(this.hpDirect.gain, 1 - slope, 0.025);
        this.smooth(this.hpSecond.gain, slope, 0.025);
        this.smooth(this.hpMod.gain, clamp(p.p4 ?? 0, 0, 1) * freq * 0.45, 0.03);
        this.smooth(this.bHp.dry.gain, on ? 1 - inten : 1);
        this.smooth(this.bHp.wet.gain, on ? inten * lvl : 0);
        this.routeWet('hp', this.hpSum, this.bHp, on, {
          onEnable: () => this.connectLfo('hp', this.hpLfo, [this.hpMod]),
          onDisable: () => this.disconnectLfo('hp', this.hpLfo, [this.hpMod]),
        });
        break;
      }
      case 'lp': {
        const freq = clamp(p.p1 ?? 5000, 100, 18000);
        const q = clamp(p.p2 ?? 1.2, 0.3, 16);
        const slope = clamp(p.p3 ?? 0, 0, 1);
        this.smooth(this.lpFilter1.frequency, freq, 0.025);
        this.smooth(this.lpFilter2.frequency, freq, 0.025);
        this.smooth(this.lpFilter1.Q, q, 0.025);
        this.smooth(this.lpFilter2.Q, Math.max(0.3, q * 0.7), 0.025);
        this.smooth(this.lpDirect.gain, 1 - slope, 0.025);
        this.smooth(this.lpSecond.gain, slope, 0.025);
        this.smooth(this.lpMod.gain, clamp(p.p4 ?? 0, 0, 1) * freq * 0.4, 0.03);
        this.smooth(this.bLp.dry.gain, on ? 1 - inten : 1);
        this.smooth(this.bLp.wet.gain, on ? inten * lvl : 0);
        this.routeWet('lp', this.lpSum, this.bLp, on, {
          onEnable: () => this.connectLfo('lp', this.lpLfo, [this.lpMod]),
          onDisable: () => this.disconnectLfo('lp', this.lpLfo, [this.lpMod]),
        });
        break;
      }
      case 'beatRepeat':
      case 'roll':
      case 'loopRoll': {
        this.refreshRepeat();
        break;
      }
      case 'trans': {
        if (on) {
          this.transNode.port.postMessage({
            type: 'config',
            mode: 'trans',
            stepSec: clamp((p.p1 ?? 0.5) * this.beatDur, 0.02, 2),
            depth: clamp(p.p2 ?? 0.75, 0, 1),
            tone: clamp(p.p3 ?? 1, 0, 1),
            smoothMs: clamp(p.p4 ?? 1.2, 0.2, 20),
          });
          this.smooth(this.bTrans.dry.gain, 1 - inten);
          this.smooth(this.bTrans.wet.gain, inten * lvl);
          this.routeWet('trans', this.transNode, this.bTrans, true);
        } else {
          this.transNode.port.postMessage({ type: 'config', mode: 'off' });
          this.smooth(this.bTrans.dry.gain, 1);
          this.smooth(this.bTrans.wet.gain, 0);
          this.routeWet('trans', this.transNode, this.bTrans, false);
        }
        break;
      }
      case 'noise': {
        // Le bruit s'ajoute au signal (dry toujours à 1)
        if (on) {
          this.noiseNode.port.postMessage({
            type: 'config',
            mode: 'noise',
            color: clamp(p.p1 ?? 0.5, 0, 1),
            sweep: clamp(p.p2 ?? 0, 0, 1),
            width: clamp(p.p3 ?? 1, 0, 1),
            lowcut: clamp(p.p4 ?? 0, 0, 1),
          });
          this.smooth(this.bNoise.dry.gain, 1);
          this.smooth(this.bNoise.wet.gain, inten * lvl);
          this.routeWet('noise', this.noiseNode, this.bNoise, true);
        } else {
          this.noiseNode.port.postMessage({ type: 'config', mode: 'off' });
          this.smooth(this.bNoise.wet.gain, 0);
          this.smooth(this.bNoise.dry.gain, 1);
          this.routeWet('noise', this.noiseNode, this.bNoise, false);
        }
        break;
      }
    }
  }

  private refreshRepeat(): void {
    const order: FxType[] = ['beatRepeat', 'roll', 'loopRoll'];
    let chosen: FxType | null = null;
    for (const t of order) {
      if (this.states[t].enabled) {
        chosen = t;
        break;
      }
    }
    if (chosen) {
      const st = this.states[chosen];
      const sliceSec = clamp((st.params.p1 ?? 0.25) * this.beatDur, 0.02, 3.5);
      this.repeatNode.port.postMessage({
        type: 'config',
        mode: 'repeat',
        sliceSec,
        decay: clamp(st.params.p2 ?? 1, 0.3, 1),
        tone: clamp(st.params.p3 ?? 1, 0, 1),
        gate: clamp(st.params.p4 ?? 1, 0.1, 1),
      });
      this.routeWet('beatRepeat', this.repeatNode, this.bRepeat, true, {
        stillActive: () => this.states.beatRepeat.enabled || this.states.roll.enabled || this.states.loopRoll.enabled,
      });
      this.smooth(this.bRepeat.dry.gain, 1 - st.intensity);
      this.smooth(this.bRepeat.wet.gain, st.intensity * st.level);
    } else {
      this.repeatNode.port.postMessage({ type: 'config', mode: 'off' });
      this.routeWet('beatRepeat', this.repeatNode, this.bRepeat, false, {
        stillActive: () => this.states.beatRepeat.enabled || this.states.roll.enabled || this.states.loopRoll.enabled,
      });
      this.smooth(this.bRepeat.dry.gain, 1);
      this.smooth(this.bRepeat.wet.gain, 0);
    }
  }

  /** Coupe tous les effets (utilisé au déchargement d'un morceau). */
  clearAll(): void {
    for (const type of Object.keys(this.states) as FxType[]) {
      this.setEffect(type, { ...this.states[type], enabled: false });
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.reverbTimer !== null) window.clearTimeout(this.reverbTimer);
    for (const key of Object.keys(this.wetTimers) as FxType[]) {
      const t = this.wetTimers[key];
      if (t !== undefined) window.clearTimeout(t);
    }
    this.wetTimers = {};
    try {
      this.echoLfo.stop();
      this.delayLfo.stop();
      this.flangerLfo.stop();
      this.phaserLfo.stop();
      this.chorusLfo.stop();
      this.hpLfo.stop();
      this.lpLfo.stop();
    } catch {
      /* ignore */
    }
  }
}
