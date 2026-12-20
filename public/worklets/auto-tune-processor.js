/**
 * AutoTuneProcessor — correction de hauteur vocale en temps réel.
 *
 * Ce n'est PAS un simple filtre ni un changement de vitesse :
 *  1. détection de la fréquence fondamentale f0 (algorithme YIN, sur signal décimé à ~12 kHz),
 *  2. quantification vers la note la plus proche de la gamme (tonalité + majeur/mineur),
 *  3. calcul du ratio de décalage en cents (force de correction, lissage = vitesse de correction),
 *  4. pitch-shifting granulaire à deux têtes de lecture (ligne à retard), en continu.
 *
 * Le processeur transmet aussi la note détectée à l'interface (affichage temps réel).
 */

const RING_SIZE = 8192;
const RING_MASK = RING_SIZE - 1;

const DEC = Math.max(1, Math.round(sampleRate / 12000));
const DEC_SR = sampleRate / DEC;
const DET_LEN = 1024;
const DET_HOP = 256;
const DET_W = 256;
const TAU_MIN = Math.max(2, Math.floor(DEC_SR / 1000)); // f0 max ~1000 Hz
const TAU_MAX = Math.min(Math.ceil(DEC_SR / 65), DET_LEN - DET_W - 4);

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];

class AutoTuneProcessor extends AudioWorkletProcessor {
  constructor() {
    super();

    this.enabled = false;
    this.key = 0; // 0 = C
    this.scale = 'major';
    this.strength = 0.8;
    this.speed = 0.5;

    this.allowed = new Uint8Array(12);
    this.recomputeScale();

    // Ligne à retard (pitch shifter)
    this.ringL = new Float32Array(RING_SIZE);
    this.ringR = new Float32Array(RING_SIZE);
    this.wIdx = 0;
    this.grain = Math.round(sampleRate * 0.028);
    this.p1 = 0;
    this.p2 = 0.5;
    this.ratio = 1;
    this.targetRatio = 1;
    this.appliedRatio = 1;
    this.wet = 0;
    this.wetK = 1 - Math.exp(-1 / (0.008 * sampleRate));
    this.ratioK = 1 - Math.exp(-1 / (0.015 * sampleRate));
    // Table de sinus pour les gains equal-power (évite 2 Math.sin par échantillon)
    this.sinTable = new Float32Array(1025);
    for (let i = 0; i <= 1024; i++) this.sinTable[i] = Math.sin((Math.PI * i) / 1024);

    // Détection
    this.detBuf = new Float32Array(DET_LEN);
    this.detFill = 0;
    this.decSum = 0;
    this.decCount = 0;
    this.sq = new Float32Array(DET_LEN + 2);
    this.diffArr = new Float32Array(TAU_MAX + 2);
    this.cmndArr = new Float32Array(TAU_MAX + 2);

    this.lastF0 = 0;
    this.lastMidi = 0;
    this.lastConf = 0;
    this.targetMidi = null;
    this.cents = 0;

    this.reportCounter = 0;

    this.port.onmessage = (e) => this.handleMessage(e.data);
  }

  handleMessage(m) {
    if (m.type !== 'config') return;
    if (m.key !== undefined) this.key = ((m.key % 12) + 12) % 12;
    if (m.scale !== undefined) this.scale = m.scale === 'minor' ? 'minor' : 'major';
    if (m.strength !== undefined) this.strength = Math.max(0, Math.min(1, m.strength));
    if (m.speed !== undefined) this.speed = Math.max(0, Math.min(1, m.speed));
    const wasEnabled = this.enabled;
    if (m.enabled !== undefined) this.enabled = !!m.enabled;
    this.recomputeScale();
    if (this.enabled && !wasEnabled) {
      // redémarre proprement la détection
      this.detFill = 0;
      this.decSum = 0;
      this.decCount = 0;
    }
    if (m.enabled && m.strength !== undefined && m.key === undefined) {
      // rien de plus
    }
  }

  recomputeScale() {
    const pcs = this.scale === 'major' ? MAJOR : MINOR;
    this.allowed.fill(0);
    for (let i = 0; i < pcs.length; i++) {
      this.allowed[(pcs[i] + this.key) % 12] = 1;
    }
  }

  computeTarget(f0) {
    const midi = 69 + 12 * Math.log2(f0 / 440);
    if (midi < 24 || midi > 108) return;
    const lo = Math.floor(midi) - 2;
    const hi = Math.ceil(midi) + 2;
    let bestN = null;
    let bestDist = 99;
    for (let n = lo; n <= hi; n++) {
      const pc = ((n % 12) + 12) % 12;
      if (!this.allowed[pc]) continue;
      const dist = Math.abs(n - midi);
      if (dist < bestDist) {
        bestDist = dist;
        bestN = n;
      }
    }
    if (bestN === null) return;
    const targetFreq = 440 * Math.pow(2, (bestN - 69) / 12);
    let cents = 1200 * Math.log2(targetFreq / f0) * this.strength;
    if (cents > 240) cents = 240;
    if (cents < -240) cents = -240;
    this.cents = cents;
    this.targetMidi = bestN;
    this.targetRatio = Math.pow(2, cents / 1200);
  }

  smoothRatio() {
    const tau = 0.01 + (1 - this.speed) * 0.3; // 10 ms (rapide) → 310 ms (lent)
    const alpha = 1 - Math.exp(-(DET_HOP / DEC_SR) / tau);
    this.ratio += (this.targetRatio - this.ratio) * alpha;
  }

  runDetection() {
    const x = this.detBuf;
    const W = DET_W;

    let e0 = 0;
    for (let i = 0; i < W; i++) e0 += x[i] * x[i];
    const rms = Math.sqrt(e0 / W);
    if (rms < 0.0025) {
      // silence : retour doux vers l'unité
      this.lastConf = 0;
      this.lastF0 = 0;
      this.targetMidi = null;
      this.cents = 0;
      this.targetRatio = 1;
      this.smoothRatio();
      return;
    }

    const sq = this.sq;
    sq[0] = 0;
    for (let i = 0; i < DET_LEN; i++) sq[i + 1] = sq[i] + x[i] * x[i];

    const d = this.diffArr;
    const cm = this.cmndArr;
    let running = 0;
    const tauMax = TAU_MAX;
    const tauMin = TAU_MIN;

    for (let tau = 1; tau <= tauMax; tau++) {
      let ac = 0;
      for (let i = 0; i < W; i++) ac += x[i] * x[i + tau];
      const eTau = sq[W + tau] - sq[tau];
      let dd = e0 + eTau - 2 * ac;
      if (dd < 0) dd = 0;
      d[tau] = dd;
      running += dd;
      cm[tau] = running > 0 ? (dd * tau) / running : 1;
    }

    // Premier minimum local sous le seuil (YIN)
    let bestTau = -1;
    for (let tau = tauMin; tau <= tauMax - 1; tau++) {
      if (cm[tau] < 0.18 && cm[tau] <= cm[tau + 1] && cm[tau] <= cm[tau - 1]) {
        bestTau = tau;
        break;
      }
    }
    if (bestTau < 0) {
      let minV = 1;
      let minT = -1;
      for (let tau = tauMin; tau <= tauMax; tau++) {
        if (cm[tau] < minV) {
          minV = cm[tau];
          minT = tau;
        }
      }
      if (minT > 0 && minV < 0.4) bestTau = minT;
    }
    if (bestTau < 0) {
      this.lastConf = 0;
      this.lastF0 = 0;
      this.targetMidi = null;
      this.targetRatio = 1;
      this.smoothRatio();
      return;
    }

    // Interpolation parabolique du minimum
    const t = bestTau;
    const y0 = cm[t - 1];
    const y1 = cm[t];
    const y2 = t + 1 <= tauMax ? cm[t + 1] : y1;
    const denom = y0 - 2 * y1 + y2;
    let delta = denom !== 0 ? (0.5 * (y0 - y2)) / denom : 0;
    if (delta > 1) delta = 1;
    if (delta < -1) delta = -1;
    const tauRef = t + delta;
    const f0 = DEC_SR / tauRef;
    const conf = Math.max(0, Math.min(1, 1 - y1));

    this.lastF0 = f0;
    this.lastConf = conf;
    this.lastMidi = 69 + 12 * Math.log2(f0 / 440);

    if (conf > 0.55 && f0 >= 65 && f0 <= 1100) {
      this.computeTarget(f0);
    }
    this.smoothRatio();
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const out = outputs[0];
    const outL = out[0];
    const outR = out[1] || out[0];
    const inL = input && input[0] ? input[0] : null;
    const inR = input && input[1] ? input[1] : inL;
    const n = outL.length;
    if (!outL) return true;

    // Veille complète quand l'effet est désactivé (et fondu terminé) : simple copie.
    // Le ring est quand même alimenté pour être prêt au prochain réveil.
    if (!this.enabled && this.wet < 0.0005) {
      const ringL = this.ringL;
      const ringR = this.ringR;
      let w = this.wIdx;
      for (let i = 0; i < n; i++) {
        const l = inL ? inL[i] : 0;
        const r = inR ? inR[i] : 0;
        w = (w + 1) & RING_MASK;
        ringL[w] = l;
        ringR[w] = r;
        outL[i] = l;
        outR[i] = r;
      }
      this.wIdx = w;
      this.wet = 0;
      this.appliedRatio = 1;
      this.ratio = 1;
      this.targetRatio = 1;
      return true;
    }

    const wetTarget = this.enabled ? 1 : 0;
    const ringL = this.ringL;
    const ringR = this.ringR;
    const grain = this.grain;
    const wK = this.wetK;
    const rK = this.ratioK;
    const DECN = DEC;
    const sinTbl = this.sinTable;

    for (let i = 0; i < n; i++) {
      const l = inL ? inL[i] : 0;
      const r = inR ? inR[i] : 0;

      this.wIdx = (this.wIdx + 1) & RING_MASK;
      const w = this.wIdx;
      ringL[w] = l;
      ringR[w] = r;

      // Décimation + détection
      if (this.enabled) {
        this.decSum += (l + r) * 0.5;
        this.decCount++;
        if (this.decCount >= DECN) {
          const v = this.decSum / DECN;
          this.decSum = 0;
          this.decCount = 0;
          this.detBuf[this.detFill++] = v;
          if (this.detFill >= DET_LEN) {
            this.runDetection();
            this.detBuf.copyWithin(0, DET_HOP);
            this.detFill = DET_LEN - DET_HOP;
          }
        }
      }

      this.appliedRatio += (this.ratio - this.appliedRatio) * rK;
      this.wet += (wetTarget - this.wet) * wK;

      let outl = l;
      let outr = r;

      if (this.wet > 0.0005) {
        // Deux têtes de lecture décalées de moitié de grain, en fondu equal-power.
        // Si ratio > 1 (pitch vers le haut), le retard doit diminuer pour lire plus vite.
        const step = (1 - this.appliedRatio) / grain;
        this.p1 += step;
        if (this.p1 >= 1) this.p1 -= 1;
        else if (this.p1 < 0) this.p1 += 1;
        this.p2 = this.p1 + 0.5;
        if (this.p2 >= 1) this.p2 -= 1;

        const d1 = this.p1 * grain;
        const d2 = this.p2 * grain;
        const g1 = Math.sin(Math.PI * this.p1);
        const g2 = Math.sin(Math.PI * this.p2);

        const pos1 = w - (d1 < 2 ? 2 : d1);
        const pos2 = w - (d2 < 2 ? 2 : d2);

        const i1 = Math.floor(pos1);
        const f1 = pos1 - i1;
        const a1 = i1 & RING_MASK;
        const b1 = (i1 + 1) & RING_MASK;

        const i2 = Math.floor(pos2);
        const f2 = pos2 - i2;
        const a2 = i2 & RING_MASK;
        const b2 = (i2 + 1) & RING_MASK;

        const shL =
          (ringL[a1] + (ringL[b1] - ringL[a1]) * f1) * g1 +
          (ringL[a2] + (ringL[b2] - ringL[a2]) * f2) * g2;
        const shR =
          (ringR[a1] + (ringR[b1] - ringR[a1]) * f1) * g1 +
          (ringR[a2] + (ringR[b2] - ringR[a2]) * f2) * g2;

        const wet = this.wet;
        outl = l * (1 - wet) + shL * wet;
        outr = r * (1 - wet) + shR * wet;
      }

      outL[i] = outl;
      outR[i] = outr;
    }

    this.reportCounter += n;
    if (this.reportCounter >= sampleRate * 0.1) {
      this.reportCounter = 0;
      this.port.postMessage({
        type: 'pitch',
        f0: this.lastF0,
        midi: this.lastMidi,
        targetMidi: this.targetMidi,
        confidence: this.lastConf,
        cents: this.cents,
        ratio: this.ratio,
        enabled: this.enabled,
      });
    }
    return true;
  }
}

registerProcessor('auto-tune', AutoTuneProcessor);
