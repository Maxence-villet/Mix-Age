/**
 * FxProcessor — effets DSP temps réel :
 *  - 'repeat' : Beat Repeat / Roll / Loop Roll (capture puis bouclage sans clic)
 *               avec décroissance, tonalité (passe-bas) et gate par tranche,
 *  - 'trans'  : gate rythmique synchronisé au tempo (profondeur, tonalité, lissage),
 *  - 'noise'  : générateur de bruit filtré (couleur, balayage, largeur stéréo, coupe-bas).
 * En mode 'off', le processeur recopie simplement l'entrée vers la sortie.
 */

const MAX_SECONDS = 4;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

class FxProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sr = sampleRate;
    this.mode = 'off';

    // --- Repeat ---
    this.maxSlice = Math.ceil(this.sr * MAX_SECONDS);
    this.xf = Math.min(256, Math.floor(this.sr * 0.006)); // ~6 ms de fondu
    this.loopL = new Float32Array(this.maxSlice + this.xf + 16);
    this.loopR = new Float32Array(this.maxSlice + this.xf + 16);
    this.sliceLen = Math.round(this.sr * 0.125);
    this.phase = 'off'; // 'capture' | 'loop'
    this.capLen = 0;
    this.capIdx = 0;
    this.loopPos = 0;
    this.decay = 1;
    this.tone = 1;
    this.gate = 1;
    this.repGain = 1; // gain courant (décroissance par répétition)
    this.repGainSm = 1;
    this.repEnv = 1; // enveloppe du gate
    this.repToneL = 0;
    this.repToneR = 0;

    // --- Trans ---
    this.stepLen = Math.round(this.sr * 0.25);
    this.depth = 0.75;
    this.transPos = 0;
    this.gateS = 1;
    this.transTone = 1;
    this.smoothMs = 1.2;
    this.transLpL = 0;
    this.transLpR = 0;

    // --- Noise ---
    this.color = 0.5;
    this.sweep = 0;
    this.width = 1;
    this.lowcut = 0;
    this.noiseLpL = 0;
    this.noiseLpR = 0;
    this.noiseCutL = 0;
    this.noiseCutR = 0;
    this.noiseT = 0;

    this.port.onmessage = (e) => this.handleMessage(e.data);
  }

  handleMessage(m) {
    if (!m || m.type !== 'config') return;
    let sliceChanged = false;
    if (m.sliceSec !== undefined) {
      let len = Math.round(m.sliceSec * this.sr);
      if (len < 64) len = 64;
      if (len > this.maxSlice - this.xf - 8) len = this.maxSlice - this.xf - 8;
      if (len !== this.sliceLen) {
        this.sliceLen = len;
        sliceChanged = true;
      }
    }
    if (m.stepSec !== undefined) {
      let step = Math.round(m.stepSec * this.sr);
      if (step < 16) step = 16;
      this.stepLen = step;
    }
    if (m.depth !== undefined) this.depth = clamp(m.depth, 0, 1);
    if (m.color !== undefined) this.color = clamp(m.color, 0, 1);
    if (m.decay !== undefined) this.decay = clamp(m.decay, 0.05, 1);
    if (m.tone !== undefined) this.tone = clamp(m.tone, 0, 1);
    if (m.gate !== undefined) this.gate = clamp(m.gate, 0.02, 1);
    if (m.smoothMs !== undefined) this.smoothMs = clamp(m.smoothMs, 0.05, 200);
    if (m.sweep !== undefined) this.sweep = clamp(m.sweep, 0, 1);
    if (m.width !== undefined) this.width = clamp(m.width, 0, 1);
    if (m.lowcut !== undefined) this.lowcut = clamp(m.lowcut, 0, 1);

    if (m.mode !== undefined && m.mode !== this.mode) {
      this.mode = m.mode;
      this.phase = 'off';
      this.gateS = 1;
      this.transPos = 0;
      this.transLpL = 0;
      this.transLpR = 0;
      this.noiseLpL = 0;
      this.noiseLpR = 0;
      this.noiseCutL = 0;
      this.noiseCutR = 0;
      this.noiseT = 0;
      if (this.mode === 'repeat') this.startCapture();
    } else if (this.mode === 'repeat' && sliceChanged) {
      this.startCapture();
    }
  }

  startCapture() {
    this.capLen = this.sliceLen + this.xf;
    this.capIdx = 0;
    this.loopPos = 0;
    this.phase = 'capture';
    this.repGain = 1;
    this.repGainSm = 1;
    this.repEnv = 1;
    this.repToneL = 0;
    this.repToneR = 0;
  }

  toneAlpha(tone) {
    const fc = 300 * Math.pow(15000 / 300, clamp(tone, 0, 1));
    return 1 - Math.exp((-2 * Math.PI * fc) / this.sr);
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const out = outputs[0];
    const outL = out[0];
    const outR = out[1] || out[0];
    const inL = input && input[0] ? input[0] : null;
    const inR = input && input[1] ? input[1] : inL;
    const n = outL.length;

    if (this.mode === 'off') {
      for (let i = 0; i < n; i++) {
        outL[i] = inL ? inL[i] : 0;
        outR[i] = inR ? inR[i] : 0;
      }
      return true;
    }

    if (this.mode === 'repeat') {
      const loopL = this.loopL;
      const loopR = this.loopR;
      const sl = this.sliceLen;
      const xf = Math.min(this.xf, Math.max(1, Math.floor(sl / 4)));
      const alpha = this.toneAlpha(this.tone);
      const envK = 1 - Math.exp(-1 / (0.0016 * this.sr));
      const gainK = 1 - Math.exp(-1 / (0.004 * this.sr));
      const gateLen = Math.max(1, Math.floor(sl * this.gate));
      for (let i = 0; i < n; i++) {
        const il = inL ? inL[i] : 0;
        const ir = inR ? inR[i] : 0;
        if (this.phase === 'capture') {
          if (this.capIdx < this.capLen) {
            loopL[this.capIdx] = il;
            loopR[this.capIdx] = ir;
            this.capIdx++;
          }
          outL[i] = il;
          outR[i] = ir;
          if (this.capIdx >= this.capLen) {
            this.phase = 'loop';
            this.loopPos = 0;
            this.repGain = 1;
            this.repGainSm = 1;
            this.repEnv = 1;
            this.repToneL = 0;
            this.repToneR = 0;
          }
        } else if (this.phase === 'loop') {
          const base = xf + this.loopPos;
          let ol = loopL[base];
          let or = loopR[base];
          if (this.loopPos >= sl - xf) {
            // Fondu de fin de boucle vers le pré-roll (début de la capture)
            const k = (this.loopPos - (sl - xf) + 1) / xf;
            const pre = this.loopPos - (sl - xf);
            ol = ol * (1 - k) + loopL[pre] * k;
            or = or * (1 - k) + loopR[pre] * k;
          }
          // Tonalité (passe-bas un pôle)
          this.repToneL += alpha * (ol - this.repToneL);
          this.repToneR += alpha * (or - this.repToneR);
          ol = this.repToneL;
          or = this.repToneR;
          // Gate (fenêtre sur le début de chaque tranche)
          const target = this.loopPos < gateLen ? 1 : 0;
          this.repEnv += (target - this.repEnv) * envK;
          // Décroissance lissée appliquée à chaque répétition
          this.repGainSm += (this.repGain - this.repGainSm) * gainK;
          const g = this.repEnv * this.repGainSm;
          outL[i] = ol * g;
          outR[i] = or * g;
          this.loopPos++;
          if (this.loopPos >= sl) {
            this.loopPos = 0;
            this.repGain *= this.decay;
          }
        } else {
          outL[i] = il;
          outR[i] = ir;
        }
      }
      return true;
    }

    if (this.mode === 'trans') {
      const stepLen = Math.max(16, this.stepLen);
      const openFrac = Math.max(0.06, 1 - this.depth * 0.94);
      const smooth = Math.max(0.05, this.smoothMs);
      const gateK = 1 - Math.exp(-1 / (smooth * 0.001 * this.sr));
      const alpha = this.toneAlpha(this.transTone);
      let lpL = this.transLpL;
      let lpR = this.transLpR;
      for (let i = 0; i < n; i++) {
        this.transPos += 1 / stepLen;
        if (this.transPos >= 1) this.transPos -= Math.floor(this.transPos);
        const target = this.transPos < openFrac ? 1 : 0;
        this.gateS += (target - this.gateS) * gateK;
        const il = inL ? inL[i] : 0;
        const ir = inR ? inR[i] : 0;
        lpL += alpha * (il - lpL);
        lpR += alpha * (ir - lpR);
        outL[i] = lpL * this.gateS;
        outR[i] = lpR * this.gateS;
      }
      this.transLpL = lpL;
      this.transLpR = lpR;
      return true;
    }

    if (this.mode === 'noise') {
      const dt = 1 / this.sr;
      const width = this.width;
      const sweep = this.sweep;
      // Paramètres du filtre calculés une fois par bloc (au lieu de par échantillon)
      const tStart = this.noiseT;
      const rampBlock = ((tStart + n * dt * 0.5) % 2) / 2;
      const effColor = clamp(this.color + sweep * (rampBlock - 0.5), 0, 1);
      const fc = 250 * Math.pow(14000 / 250, effColor);
      const alpha = 1 - Math.exp((-2 * Math.PI * fc) / this.sr);
      const comp = Math.min(8, Math.sqrt((2 - alpha) / Math.max(alpha, 0.0005)));
      const cutHz = 5 + this.lowcut * this.lowcut * 1600;
      const cutA = 1 - Math.exp((-2 * Math.PI * cutHz) / this.sr);
      let sl = this.noiseLpL;
      let sr = this.noiseLpR;
      let cl = this.noiseCutL;
      let cr = this.noiseCutR;
      if (width >= 0.999) {
        for (let i = 0; i < n; i++) {
          const nl = Math.random() * 2 - 1;
          const nr = Math.random() * 2 - 1;
          sl += alpha * (nl - sl);
          sr += alpha * (nr - sr);
          cl += cutA * (sl - cl);
          cr += cutA * (sr - cr);
          outL[i] = (sl - cl) * comp * 0.32;
          outR[i] = (sr - cr) * comp * 0.32;
        }
      } else if (width <= 0.001) {
        for (let i = 0; i < n; i++) {
          const n0 = Math.random() * 2 - 1;
          sl += alpha * (n0 - sl);
          cl += cutA * (sl - cl);
          const v = (sl - cl) * comp * 0.32;
          outL[i] = v;
          outR[i] = v;
        }
        sr = sl;
        cr = cl;
      } else {
        const w = width;
        const iw = 1 - width;
        for (let i = 0; i < n; i++) {
          const common = Math.random() * 2 - 1;
          const nl = common * iw + (Math.random() * 2 - 1) * w;
          const nr = common * iw + (Math.random() * 2 - 1) * w;
          sl += alpha * (nl - sl);
          sr += alpha * (nr - sr);
          cl += cutA * (sl - cl);
          cr += cutA * (sr - cr);
          outL[i] = (sl - cl) * comp * 0.32;
          outR[i] = (sr - cr) * comp * 0.32;
        }
      }
      this.noiseLpL = sl;
      this.noiseLpR = sr;
      this.noiseCutL = cl;
      this.noiseCutR = cr;
      this.noiseT = (tStart + n * dt) % 8;
      return true;
    }

    return true;
  }
}

registerProcessor('fx-processor', FxProcessor);
