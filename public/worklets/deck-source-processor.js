/**
 * DeckSourceProcessor — moteur de lecture temps réel d'un deck DJ.
 *
 * Le morceau décodé (stéréo Float32) est transféré à ce processeur (zéro copie).
 * Il gère :
 *  - la position de lecture sub-échantillon (interpolation Hermite cubique),
 *  - le pitch / tempo (baseRate × bend), y compris le scratch (sens négatif),
 *  - le MASTER TEMPO (WSOLA : étirement temporel sans changer la hauteur),
 *  - les boucles sans coupure (fondu enchaîné au point de bouclage),
 *  - les sauts sans clic (fondu de 2 ms),
 *  - le jog wheel (mode Vinyl : arrêt/scratch, mode CDJ : bend/scrub).
 */

const LOOP_XFADE = 64; // ~1.3 ms à 48 kHz : fondu au point de boucle
const WS_FRAME = 1024;
const WS_HOP = 512;
const WS_COARSE = 256;
const WS_COARSE_STEP = 4;
const WS_FINE = 3;
const WS_CORR_COARSE = 96;
const WS_CORR_FINE = 128;

class DeckSourceProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sr = sampleRate;

    this.L = null;
    this.R = null;
    this.length = 0;

    this.pos = 0; // position de lecture en échantillons (float64)
    this.baseRate = 1; // vitesse demandée (pitch)
    this.bend = 1; // pitch bend temporaire (multiplicateur)
    this.rate = 1; // vitesse lissée réellement appliquée
    this.playing = false; // transport play/pause
    this.env = 0; // enveloppe d'amplitude (anti-clic)

    this.jogActive = false; // jog touché
    this.jogRate = 0; // vitesse imposée par le jog (signée)

    this.masterTempo = false;
    this.mtMix = 0;
    this.mtWasOn = false;

    this.loopActive = false;
    this.loopStart = 0;
    this.loopEnd = 0;

    this.pendingSeek = -1;
    this.seekFade = 1;
    this.endReported = false;

    this.reportCounter = 0;
    this.silentReported = false;

    // --- WSOLA (Master Tempo) ---
    this.wsWin = new Float32Array(WS_FRAME);
    for (let i = 0; i < WS_FRAME; i++) {
      this.wsWin[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WS_FRAME);
    }
    this.prevHL = new Float32Array(WS_HOP);
    this.prevHR = new Float32Array(WS_HOP);
    this.pendL = new Float32Array(WS_HOP);
    this.pendR = new Float32Array(WS_HOP);
    this.wsPendRead = 0;
    this.wsPendLen = 0;
    this.wsPrevStart = 0;
    this.wsFirst = true;
    this.wsMono = new Float32Array(WS_CORR_FINE + 8);

    this.port.onmessage = (e) => this.handleMessage(e.data);
  }

  handleMessage(m) {
    switch (m.type) {
      case 'load': {
        this.L = m.left;
        this.R = m.right;
        this.length = m.length;
        this.pos = 0;
        this.playing = false;
        this.env = 0;
        this.jogActive = false;
        this.jogRate = 0;
        this.loopActive = false;
        this.loopStart = 0;
        this.loopEnd = 0;
        this.pendingSeek = -1;
        this.seekFade = 1;
        this.endReported = false;
        this.mtMix = 0;
        this.mtWasOn = false;
        this.rate = 1;
        this.resetWsola();
        this.port.postMessage({ type: 'loaded', duration: this.length / this.sr });
        this.reportPos();
        break;
      }
      case 'unload': {
        this.L = null;
        this.R = null;
        this.length = 0;
        this.playing = false;
        this.env = 0;
        this.rate = 0;
        break;
      }
      case 'play': {
        if (!this.L) break;
        if (this.pos >= this.length - 2) {
          this.pos = 0;
          this.resetWsola();
        }
        this.endReported = false;
        this.playing = true;
        this.rate = this.baseRate * this.bend; // démarrage instantané (comme un CDJ)
        break;
      }
      case 'pause': {
        this.playing = false;
        break;
      }
      case 'seek': {
        if (!this.L) break;
        let target = m.pos * this.sr;
        if (target < 0) target = 0;
        if (target > this.length - 1) target = this.length - 1;
        if (!this.playing && !this.jogActive && this.env < 0.003) {
          this.pos = target;
          this.pendingSeek = -1;
          this.seekFade = 1;
          this.resetWsola();
          this.reportPos();
        } else {
          this.pendingSeek = target;
        }
        break;
      }
      case 'setBaseRate': {
        this.baseRate = m.value;
        break;
      }
      case 'setBend': {
        this.bend = m.value;
        break;
      }
      case 'setMasterTempo': {
        this.masterTempo = !!m.value;
        break;
      }
      case 'setJog': {
        this.jogActive = !!m.active;
        this.jogRate = m.rate || 0;
        break;
      }
      case 'setLoop': {
        if (!this.L) break;
        if (m.active) {
          let s = Math.round(m.start * this.sr);
          let e = Math.round(m.end * this.sr);
          if (s < 0) s = 0;
          if (e > this.length) e = this.length;
          if (e - s < 256) break; // boucle trop courte : ignorée
          this.loopStart = s;
          this.loopEnd = e;
          this.loopActive = true;
          if (this.pos < s || this.pos >= e) {
            if (!this.playing && !this.jogActive && this.env < 0.003) {
              this.pos = s;
              this.resetWsola();
            } else {
              this.pendingSeek = s;
            }
          }
          this.resetWsola();
        } else {
          this.loopActive = false;
          this.resetWsola();
        }
        break;
      }
      case 'clearLoop': {
        this.loopActive = false;
        this.resetWsola();
        break;
      }
      case 'getPos': {
        this.reportPos();
        break;
      }
    }
  }

  resetWsola() {
    this.prevHL.fill(0);
    this.prevHR.fill(0);
    this.wsPendLen = 0;
    this.wsPendRead = 0;
    this.wsPrevStart = Math.round(this.pos);
    this.wsFirst = true;
  }

  reportPos() {
    this.port.postMessage({
      type: 'pos',
      pos: this.length > 0 ? this.pos / this.sr : 0,
      rate: this.rate,
      playing: this.playing,
    });
  }

  readInt(arr, idx) {
    return idx >= 0 && idx < this.length ? arr[idx] : 0;
  }

  /** Lecture d'un échantillon entier en tenant compte de la boucle et du fondu de bouclage. */
  sampleLoop(arr, idx) {
    if (!this.loopActive) return this.readInt(arr, idx);
    const len = this.loopEnd - this.loopStart;
    if (len <= 0) return this.readInt(arr, idx);
    let p = idx - this.loopStart;
    p = p - Math.floor(p / len) * len; // [0, len)
    const absP = this.loopStart + p;
    if (this.rate >= 0 && this.loopStart >= LOOP_XFADE && p > len - LOOP_XFADE) {
      const k = (p - (len - LOOP_XFADE)) / LOOP_XFADE;
      const a = this.readInt(arr, absP);
      const b = this.readInt(arr, absP - len); // pré-roll : audio juste avant la boucle
      return a * (1 - k) + b * k;
    }
    return this.readInt(arr, absP);
  }

  /** Interpolation Hermite cubique (4 points) à une position flottante. */
  readDirect(arr, p) {
    const i = Math.floor(p);
    const f = p - i;
    const y0 = this.sampleLoop(arr, i - 1);
    const y1 = this.sampleLoop(arr, i);
    const y2 = this.sampleLoop(arr, i + 1);
    const y3 = this.sampleLoop(arr, i + 2);
    const c0 = y1;
    const c1 = 0.5 * (y2 - y0);
    const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
    const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
    return ((c3 * f + c2) * f + c1) * f + c0;
  }

  monoAt(idx) {
    return 0.5 * (this.sampleLoop(this.L, idx) + this.sampleLoop(this.R, idx));
  }

  /**
   * Génère un pas de WSOLA (WS_HOP échantillons) dans pendL/pendR.
   * Principe : recopie de trames contiguës du morceau avec chevauchement-additions
   * (fenêtre de Hann, 50 %), en choisissant le décalage qui maximise la corrélation
   * avec la suite naturelle du signal. La hauteur est conservée, la durée est étirée.
   */
  wsolaStep() {
    const WH = WS_HOP;
    let start;
    if (this.wsFirst) {
      this.wsFirst = false;
      start = Math.round(this.pos);
    } else {
      const r = Math.max(0.25, Math.min(2.2, Math.abs(this.rate)));
      const target = Math.round(this.wsPrevStart + r * WH);
      const nc = this.wsPrevStart + WH;

      // Recherche grossière
      const Wc = WS_CORR_COARSE;
      for (let i = 0; i < Wc; i++) this.wsMono[i] = this.monoAt(nc + i);
      let bestD = 0;
      let bestScore = -1e30;
      for (let d = -WS_COARSE; d <= WS_COARSE; d += WS_COARSE_STEP) {
        const base = target + d;
        let s = 0;
        for (let i = 0; i < Wc; i++) {
          s += this.monoAt(base + i) * this.wsMono[i];
        }
        if (s > bestScore) {
          bestScore = s;
          bestD = d;
        }
      }

      // Recherche fine
      const Wf = WS_CORR_FINE;
      for (let i = 0; i < Wf; i++) this.wsMono[i] = this.monoAt(nc + i);
      let fineD = bestD;
      bestScore = -1e30;
      for (let d = bestD - WS_FINE; d <= bestD + WS_FINE; d++) {
        const base = target + d;
        let s = 0;
        for (let i = 0; i < Wf; i++) {
          s += this.monoAt(base + i) * this.wsMono[i];
        }
        if (s > bestScore) {
          bestScore = s;
          fineD = d;
        }
      }
      start = target + fineD;
    }

    const win = this.wsWin;
    const pendL = this.pendL;
    const pendR = this.pendR;
    const prevHL = this.prevHL;
    const prevHR = this.prevHR;
    const L = this.L;
    const R = this.R;

    for (let j = 0; j < WH; j++) {
      pendL[j] = prevHL[j] + win[j] * this.sampleLoop(L, start + j);
      pendR[j] = prevHR[j] + win[j] * this.sampleLoop(R, start + j);
    }
    for (let j = 0; j < WH; j++) {
      const idx = start + WH + j;
      prevHL[j] = win[WH + j] * this.sampleLoop(L, idx);
      prevHR[j] = win[WH + j] * this.sampleLoop(R, idx);
    }
    this.wsPrevStart = start;
    this.wsPendRead = 0;
    this.wsPendLen = WH;
  }

  wrapPos() {
    if (this.loopActive) {
      const len = this.loopEnd - this.loopStart;
      if (len > 0) {
        if (this.pos >= this.loopEnd || this.pos < this.loopStart) {
          let p = (this.pos - this.loopStart) % len;
          if (p < 0) p += len;
          this.pos = this.loopStart + p;
        }
      }
    } else {
      if (this.pos < 0) this.pos = 0;
      if (this.pos > this.length) this.pos = this.length;
    }
  }

  applySeekInternal(target) {
    let t = target;
    if (t < 0) t = 0;
    if (t > this.length - 1) t = this.length - 1;
    this.pos = t;
    this.endReported = false;
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    const outL = out[0];
    const outR = out[1] || out[0];
    const n = outL.length;
    if (!this.L || this.length < 2) {
      outL.fill(0);
      outR.fill(0);
      return true;
    }
    const sr = this.sr;

    // Saut en attente alors que le deck est silencieux : application immédiate.
    if (this.pendingSeek >= 0 && !this.playing && !this.jogActive && this.env < 0.003) {
      this.applySeekInternal(this.pendingSeek);
      this.pendingSeek = -1;
      this.seekFade = 1;
      this.resetWsola();
    }

    const active = this.playing || this.jogActive;
    const tRate = this.jogActive ? this.jogRate : this.playing ? this.baseRate * this.bend : 0;

    const silent = !active && this.env < 0.0004 && this.pendingSeek < 0 && this.seekFade >= 1;
    if (silent) {
      outL.fill(0);
      outR.fill(0);
      this.rate = 0;
      this.mtMix = 0;
      this.mtWasOn = false;
      // À l'arrêt, la position ne bouge plus : un seul message de position suffit.
      if (!this.silentReported) {
        this.silentReported = true;
        this.reportPos();
      }
      return true;
    }
    this.silentReported = false;

    const envK = 1 - Math.exp(-1 / (0.0028 * sr));
    const fadeStep = 1 / Math.max(1, 0.0022 * sr);
    const tau = this.jogActive ? 0.0035 : active ? 0.028 : 0.004;
    const rateK = 1 - Math.exp(-1 / (tau * sr));

    const absTarget = Math.abs(tRate);
    const mtTarget =
      this.masterTempo &&
      !this.jogActive &&
      this.playing &&
      absTarget >= 0.45 &&
      absTarget <= 2.2 &&
      Math.abs(tRate - 1) > 0.0025
        ? 1
        : 0;
    const mtK = 1 - Math.exp(-1 / (0.018 * sr));
    if (mtTarget === 1 && !this.mtWasOn) this.resetWsola();
    this.mtWasOn = mtTarget === 1;

    const L = this.L;
    const R = this.R;

    for (let i = 0; i < n; i++) {
      // --- enveloppe d'amplitude (anti-clic, silence à l'arrêt) ---
      let envTarget;
      if (!active) envTarget = 0;
      else if (this.jogActive) envTarget = Math.min(1, Math.abs(this.rate) / 0.03);
      else envTarget = 1;
      this.env += (envTarget - this.env) * envK;

      // --- lissage de la vitesse ---
      this.rate += (tRate - this.rate) * rateK;

      // --- fondu de saut (seek) ---
      if (this.pendingSeek >= 0) {
        if (this.seekFade > 0) {
          this.seekFade -= fadeStep;
          if (this.seekFade <= 0) {
            this.seekFade = 0;
            this.applySeekInternal(this.pendingSeek);
            this.pendingSeek = -1;
            this.resetWsola();
            if (this.playing) this.rate = this.baseRate * this.bend;
          }
        }
      } else if (this.seekFade < 1) {
        this.seekFade += fadeStep;
        if (this.seekFade > 1) this.seekFade = 1;
      }

      // --- Master Tempo (WSOLA) ---
      this.mtMix += (mtTarget - this.mtMix) * mtK;

      // --- lecture ---
      let l = this.readDirect(L, this.pos);
      let r = this.readDirect(R, this.pos);
      if (this.mtMix > 0.0005) {
        if (this.wsPendRead >= this.wsPendLen) this.wsolaStep();
        const wl = this.pendL[this.wsPendRead];
        const wr = this.pendR[this.wsPendRead];
        this.wsPendRead++;
        const mix = this.mtMix;
        l = l * (1 - mix) + wl * mix;
        r = r * (1 - mix) + wr * mix;
      }

      const g = this.env * this.seekFade;
      outL[i] = l * g;
      outR[i] = r * g;

      // --- avancée de la position ---
      if (active || this.env > 0.0005) {
        this.pos += this.rate;
        if (this.loopActive) {
          this.wrapPos();
        } else {
          if (this.pos < 0) this.pos = 0;
          if (this.pos >= this.length - 1) {
            this.pos = this.length - 1;
            if (this.playing && !this.jogActive) {
              this.playing = false;
              if (!this.endReported) {
                this.endReported = true;
                this.port.postMessage({ type: 'ended', pos: this.length / sr });
              }
            }
          }
        }
      }
    }

    this.reportCounter++;
    if (this.reportCounter >= 8) {
      this.reportCounter = 0;
      this.reportPos();
    }
    return true;
  }
}

registerProcessor('deck-source', DeckSourceProcessor);
