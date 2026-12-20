/**
 * Analyse hors-ligne d'un fichier audio importé :
 *  - décodage via OfflineAudioContext (aucune sortie audio requise),
 *  - calcul des pics de waveform,
 *  - détection du BPM + du premier temps (flux spectral + autocorrélation),
 *  - détection de la tonalité (chroma + profils de Krumhansl-Schmuckler).
 * Tout est calculé localement dans le navigateur.
 */

export interface AnalysisResult {
  duration: number;
  peaks: Float32Array;
  peakCount: number;
  bpm: number;
  bpmConfidence: number;
  firstBeat: number;
  musicalKey: string;
  keyConfidence: number;
  /** Tampon décodé (réutilisable tel quel pour le chargement sur un deck). */
  audioBuffer: AudioBuffer;
}

const ANALYSIS_SR = 22050;
const PEAK_COUNT = 4096;

const yieldToUI = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

class FFT {
  n: number;
  private rev: Uint32Array;
  private cosT: Float64Array;
  private sinT: Float64Array;

  constructor(n: number) {
    this.n = n;
    const levels = Math.round(Math.log2(n));
    this.rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let x = i;
      let r = 0;
      for (let j = 0; j < levels; j++) {
        r = (r << 1) | (x & 1);
        x >>= 1;
      }
      this.rev[i] = r;
    }
    this.cosT = new Float64Array(n >> 1);
    this.sinT = new Float64Array(n >> 1);
    for (let i = 0; i < n >> 1; i++) {
      const a = (-2 * Math.PI * i) / n;
      this.cosT[i] = Math.cos(a);
      this.sinT[i] = Math.sin(a);
    }
  }

  transform(re: Float64Array, im: Float64Array): void {
    const n = this.n;
    const rev = this.rev;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        const tr = re[i];
        re[i] = re[j];
        re[j] = tr;
        const ti = im[i];
        im[i] = im[j];
        im[j] = ti;
      }
    }
    const cosT = this.cosT;
    const sinT = this.sinT;
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const c = cosT[k];
          const s = sinT[k];
          const a = i + j;
          const b = a + half;
          const tr = re[b] * c - im[b] * s;
          const ti = re[b] * s + im[b] * c;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
  }
}

function computePeaks(mono: Float32Array, peakCount: number): Float32Array {
  const peaks = new Float32Array(peakCount);
  const len = mono.length;
  if (len === 0) return peaks;
  const bucket = len / peakCount;
  let maxAll = 0;
  for (let i = 0; i < peakCount; i++) {
    const s0 = Math.floor(i * bucket);
    const s1 = Math.min(len, Math.floor((i + 1) * bucket));
    let m = 0;
    for (let j = s0; j < s1; j++) {
      const v = mono[j] < 0 ? -mono[j] : mono[j];
      if (v > m) m = v;
    }
    peaks[i] = m;
    if (m > maxAll) maxAll = m;
  }
  if (maxAll > 0) {
    const inv = 1 / maxAll;
    for (let i = 0; i < peakCount; i++) peaks[i] *= inv;
  }
  return peaks;
}

interface BpmResult {
  bpm: number;
  confidence: number;
  firstBeat: number;
}

async function detectBpm(mono: Float32Array, sr: number): Promise<BpmResult> {
  const duration = mono.length / sr;
  const win = 1024;
  const hop = 512;
  const hopSec = hop / sr;
  const maxAnalyze = 90; // secondes analysées (suffisant pour un BPM stable)
  const startTime = duration > 180 ? Math.min(duration * 0.12, 30) : 0;
  const startSample = Math.floor(startTime * sr);
  const endSample = Math.min(mono.length, startSample + Math.floor(maxAnalyze * sr));
  const frames = Math.floor((endSample - startSample - win) / hop);
  if (frames < 128) {
    return { bpm: 0, confidence: 0, firstBeat: 0 };
  }

  const fft = new FFT(win);
  const re = new Float64Array(win);
  const im = new Float64Array(win);
  const hann = new Float64Array(win);
  for (let i = 0; i < win; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (win - 1));

  const BINS = 180; // jusqu'à ~3.9 kHz à 22 kHz
  const prevMag = new Float64Array(BINS + 1);
  const flux = new Float32Array(frames);

  for (let f = 0; f < frames; f++) {
    const off = startSample + f * hop;
    for (let i = 0; i < win; i++) {
      re[i] = mono[off + i] * hann[i];
      im[i] = 0;
    }
    fft.transform(re, im);
    let s = 0;
    for (let b = 1; b <= BINS; b++) {
      const mag = Math.sqrt(re[b] * re[b] + im[b] * im[b]);
      const diff = mag - prevMag[b];
      if (diff > 0) s += diff;
      prevMag[b] = mag;
    }
    flux[f] = s / BINS;
    if ((f & 255) === 0) await yieldToUI();
  }

  // Enveloppe d'onsets : retrait de la moyenne locale
  let mean = 0;
  for (let i = 0; i < frames; i++) mean += flux[i];
  mean /= frames;
  const onset = new Float32Array(frames);
  for (let i = 0; i < frames; i++) onset[i] = flux[i] - mean;

  // Autocorrélation
  const maxLag = Math.min(frames - 16, Math.ceil((4.0 / hopSec)));
  const acf = new Float32Array(maxLag + 2);
  let e0 = 0;
  for (let i = 0; i < frames; i++) e0 += onset[i] * onset[i];
  if (e0 <= 1e-9) {
    return { bpm: 0, confidence: 0, firstBeat: 0 };
  }
  for (let l = 1; l <= maxLag; l++) {
    let s = 0;
    const cnt = frames - l;
    for (let i = 0; i < cnt; i++) s += onset[i] * onset[i + l];
    acf[l] = s / cnt / (e0 / frames);
  }
  await yieldToUI();

  const acfInterp = (lag: number): number => {
    if (lag < 1 || lag > maxLag - 1) return 0;
    const i = Math.floor(lag);
    const t = lag - i;
    return acf[i] * (1 - t) + acf[i + 1] * t;
  };

  let bestBpm = 0;
  let bestScore = -Infinity;
  for (let bpm = 60; bpm <= 200; bpm += 0.25) {
    const p = 60 / bpm / hopSec;
    const val = acfInterp(p) + 0.5 * acfInterp(2 * p) + 0.33 * acfInterp(3 * p);
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.55, 2));
    const score = val * (0.35 + 0.65 * prior);
    if (score > bestScore) {
      bestScore = score;
      bestBpm = bpm;
    }
  }
  if (bestBpm <= 0) return { bpm: 0, confidence: 0, firstBeat: 0 };

  // Raffinement du pic d'autocorrélation autour de la période trouvée
  const p0 = 60 / bestBpm / hopSec;
  let bestLag = Math.round(p0);
  let bestAcf = -Infinity;
  for (let l = Math.max(2, Math.floor(p0) - 2); l <= Math.min(maxLag - 1, Math.ceil(p0) + 2); l++) {
    if (acf[l] > bestAcf) {
      bestAcf = acf[l];
      bestLag = l;
    }
  }
  let refinedLag = bestLag;
  {
    const a = acf[bestLag - 1];
    const b = acf[bestLag];
    const c = acf[bestLag + 1];
    const den = a - 2 * b + c;
    const delta = den !== 0 ? (0.5 * (a - c)) / den : 0;
    refinedLag = bestLag + Math.max(-0.5, Math.min(0.5, delta));
  }
  let bpm = 60 / (refinedLag * hopSec);
  // Reste dans la plage après raffinement
  while (bpm < 60) bpm *= 2;
  while (bpm > 200) bpm /= 2;
  bpm = Math.round(bpm * 100) / 100;

  // Phase : recherche du décalage qui maximise l'énergie d'onsets sur la grille
  const periodFrames = 60 / bpm / hopSec;
  let bestPhase = 0;
  let bestPhaseScore = -Infinity;
  const stepsPerFrame = 4;
  const phaseSteps = Math.max(1, Math.ceil(periodFrames * stepsPerFrame));
  const fluxInterp = (idx: number): number => {
    if (idx < 0 || idx >= frames - 1) return 0;
    const i = Math.floor(idx);
    const t = idx - i;
    return flux[i] * (1 - t) + flux[i + 1] * t;
  };
  for (let s = 0; s < phaseSteps; s++) {
    const q = s / stepsPerFrame;
    let sc = 0;
    for (let idx = q; idx < frames - 1; idx += periodFrames) {
      sc += fluxInterp(idx);
    }
    if (sc > bestPhaseScore) {
      bestPhaseScore = sc;
      bestPhase = q;
    }
  }
  const beatDur = 60 / bpm;
  const phaseTime = startTime + (bestPhase * hop + win / 2) / sr;
  let firstBeat = phaseTime % beatDur;
  if (firstBeat < 0) firstBeat += beatDur;

  // Confiance : hauteur du pic ACF normalisé au voisinage
  let neighborAvg = 0;
  let neighborCount = 0;
  for (let l = Math.max(2, bestLag - 6); l <= Math.min(maxLag, bestLag + 6); l++) {
    if (Math.abs(l - bestLag) >= 2) {
      neighborAvg += acf[l];
      neighborCount++;
    }
  }
  neighborAvg = neighborCount > 0 ? neighborAvg / neighborCount : 0;
  const contrast = Math.max(0, Math.min(1, (acf[bestLag] - neighborAvg) / Math.max(0.05, acf[bestLag])));
  const confidence = Math.max(0, Math.min(1, 0.4 * Math.max(0, acf[bestLag]) + 0.6 * contrast));

  return { bpm, confidence, firstBeat };
}

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const KEY_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function pearson(a: number[], b: number[]): number {
  const n = a.length;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] - ma;
    const y = b[i] - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  const den = Math.sqrt(da * db);
  return den > 0 ? num / den : 0;
}

async function detectKey(mono: Float32Array, sr: number): Promise<{ musicalKey: string; confidence: number }> {
  const duration = mono.length / sr;
  const n = 4096;
  const fft = new FFT(n);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const hann = new Float64Array(n);
  for (let i = 0; i < n; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));

  const chroma = new Array<number>(12).fill(0);
  const binHz = sr / n;
  const minBin = Math.max(2, Math.floor(65 / binHz));
  const maxBin = Math.min(n / 2 - 1, Math.ceil(2000 / binHz));

  // Table précalculée bin → classe de hauteur (évite un log2 par bin et par trame)
  const binPc = new Int8Array(maxBin + 1);
  for (let b = minBin; b <= maxBin; b++) {
    const midi = 69 + 12 * Math.log2((b * binHz) / 440);
    binPc[b] = ((Math.round(midi) % 12) + 12) % 12;
  }

  // Analyse jusqu'à 75 s réparties dans le morceau (96 trames suffisent pour le chroma)
  const maxFrames = 96;
  const usableStart = Math.floor(mono.length * 0.1);
  const usableEnd = Math.max(usableStart + n, Math.floor(mono.length * 0.9));
  const step = Math.max(n, Math.floor((usableEnd - usableStart) / maxFrames));
  let count = 0;
  for (let off = usableStart; off + n < usableEnd && count < maxFrames; off += step, count++) {
    for (let i = 0; i < n; i++) {
      re[i] = mono[off + i] * hann[i];
      im[i] = 0;
    }
    fft.transform(re, im);
    for (let b = minBin; b <= maxBin; b++) {
      // mag² = re² + im² (pas de sqrt nécessaire pour le chroma)
      const mag2 = re[b] * re[b] + im[b] * im[b];
      if (mag2 <= 0) continue;
      chroma[binPc[b]] += mag2;
    }
    if ((count & 23) === 0) await yieldToUI();
  }

  const total = chroma.reduce((a, b) => a + b, 0);
  if (total <= 0) return { musicalKey: '—', confidence: 0 };
  const norm = chroma.map((v) => v / total);

  let best = { key: '—', score: -Infinity, conf: 0 };
  let second = -Infinity;
  for (let root = 0; root < 12; root++) {
    for (const [mode, profile] of [
      ['maj', MAJOR_PROFILE],
      ['min', MINOR_PROFILE],
    ] as Array<[string, number[]]>) {
      const rotated = new Array<number>(12);
      for (let i = 0; i < 12; i++) rotated[(i + root) % 12] = profile[i];
      const score = pearson(norm, rotated);
      if (score > best.score) {
        second = best.score;
        best = { key: `${KEY_NAMES[root]} ${mode}`, score, conf: 0 };
      } else if (score > second) {
        second = score;
      }
    }
  }
  const conf = Math.max(0, Math.min(1, (best.score - Math.max(0, second)) * 4 + Math.max(0, best.score) * 0.6));
  return { musicalKey: best.key, confidence: conf };
}

export async function analyzeAudioFile(file: File, targetSampleRate = 44100): Promise<AnalysisResult> {
  const OAC: typeof OfflineAudioContext =
    window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!OAC) {
    throw new Error("Ce navigateur ne supporte pas le décodage audio hors-ligne.");
  }

  const raw = await file.arrayBuffer();
  // On décode directement à la fréquence du contexte de lecture : le tampon
  // pourra être réutilisé tel quel par le deck sans second décodage.
  const srTarget = Math.max(8000, Math.min(96000, Math.round(targetSampleRate || 44100)));
  let audioBuf: AudioBuffer | null = null;
  try {
    const ctx = new OAC(2, 1, srTarget);
    audioBuf = await ctx.decodeAudioData(raw);
  } catch {
    try {
      const ctx2 = new OAC(2, 1, 44100);
      audioBuf = await ctx2.decodeAudioData(raw.slice(0));
    } catch {
      throw new Error('Format audio non pris en charge ou fichier corrompu.');
    }
  }
  if (!audioBuf || audioBuf.length === 0) {
    throw new Error('Fichier audio vide ou illisible.');
  }

  // Mixage mono + décimation vers 22,05 kHz par moyenne de blocs (anti-aliasing simple).
  const srcSr = audioBuf.sampleRate;
  const len = audioBuf.length;
  const ratio = srcSr / ANALYSIS_SR;
  const monoLen = Math.max(1, Math.floor(len / ratio));
  const mono = new Float32Array(monoLen);
  const ch0 = audioBuf.getChannelData(0);
  const ch1 = audioBuf.numberOfChannels > 1 ? audioBuf.getChannelData(1) : null;
  if (ratio > 1.05) {
    if (ch1) {
      for (let o = 0; o < monoLen; o++) {
        const s0 = Math.floor(o * ratio);
        let s1 = Math.min(len, Math.floor((o + 1) * ratio));
        if (s1 <= s0) s1 = Math.min(len, s0 + 1);
        let sum = 0;
        for (let j = s0; j < s1; j++) sum += ch0[j] + ch1[j];
        mono[o] = sum / (2 * (s1 - s0));
      }
    } else {
      for (let o = 0; o < monoLen; o++) {
        const s0 = Math.floor(o * ratio);
        let s1 = Math.min(len, Math.floor((o + 1) * ratio));
        if (s1 <= s0) s1 = Math.min(len, s0 + 1);
        let sum = 0;
        for (let j = s0; j < s1; j++) sum += ch0[j];
        mono[o] = sum / (s1 - s0);
      }
    }
  } else if (ch1) {
    const n = Math.min(len, monoLen);
    for (let i = 0; i < n; i++) mono[i] = (ch0[i] + ch1[i]) * 0.5;
  } else {
    mono.set(ch0.subarray(0, Math.min(len, monoLen)));
  }
  await yieldToUI();

  const peaks = computePeaks(mono, PEAK_COUNT);
  const bpmRes = await detectBpm(mono, ANALYSIS_SR);
  const keyRes = await detectKey(mono, ANALYSIS_SR);

  return {
    duration: audioBuf.duration,
    peaks,
    peakCount: PEAK_COUNT,
    bpm: bpmRes.bpm,
    bpmConfidence: bpmRes.confidence,
    firstBeat: bpmRes.firstBeat,
    musicalKey: keyRes.musicalKey,
    keyConfidence: keyRes.confidence,
    audioBuffer: audioBuf,
  };
}
