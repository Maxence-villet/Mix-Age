/**
 * Tests DSP des AudioWorklets (exécutés dans Node avec un harnais minimal).
 * Lancement : bun tests/worklets.test.mjs
 */
import fs from 'node:fs';
import vm from 'node:vm';

const WORKLET_DIR = new URL('../public/worklets/', import.meta.url);

function instantiate(file, sampleRate) {
  const messages = [];
  class BaseProcessor {
    constructor() {
      this.port = {
        postMessage: (m) => messages.push(m),
        onmessage: null,
      };
    }
  }
  let registered = null;
  const sandbox = {
    sampleRate,
    AudioWorkletProcessor: BaseProcessor,
    registerProcessor: (name, cls) => {
      registered = cls;
    },
    console,
  };
  vm.createContext(sandbox);
  const code = fs.readFileSync(new URL(file, WORKLET_DIR), 'utf8');
  vm.runInContext(code, sandbox, { filename: file });
  if (!registered) throw new Error(`Aucun processeur enregistré dans ${file}`);
  const proc = new registered();
  return {
    proc,
    messages,
    send: (m) => {
      if (proc.port.onmessage) proc.port.onmessage({ data: m });
    },
  };
}

const QUANTUM = 128;
function render(proc, frames) {
  const outL = new Float32Array(frames);
  const outR = new Float32Array(frames);
  let done = 0;
  while (done < frames) {
    const n = Math.min(QUANTUM, frames - done);
    const blockL = new Float32Array(QUANTUM);
    const blockR = new Float32Array(QUANTUM);
    const out = [blockL, blockR];
    proc.process([], [out]);
    for (let i = 0; i < n; i++) {
      outL[done + i] = blockL[i];
      outR[done + i] = blockR[i];
    }
    done += n;
  }
  return { outL, outR };
}

function renderWithInput(proc, inL, inR) {
  const frames = inL.length;
  const outL = new Float32Array(frames);
  const outR = new Float32Array(frames);
  let done = 0;
  while (done < frames) {
    const n = Math.min(QUANTUM, frames - done);
    const bL = new Float32Array(QUANTUM);
    const bR = new Float32Array(QUANTUM);
    for (let i = 0; i < n; i++) {
      bL[i] = inL[done + i];
      bR[i] = inR ? inR[done + i] : inL[done + i];
    }
    const out = [new Float32Array(QUANTUM), new Float32Array(QUANTUM)];
    proc.process([[bL, bR]], [out]);
    for (let i = 0; i < n; i++) {
      outL[done + i] = out[0][i];
      outR[done + i] = out[1][i];
    }
    done += n;
  }
  return { outL, outR };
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

function rms(arr, from = 0, to = arr.length) {
  let s = 0;
  for (let i = from; i < to; i++) s += arr[i] * arr[i];
  return Math.sqrt(s / Math.max(1, to - from));
}

function estimateFreqHz(arr, sr, from = 0, to = arr.length) {
  // Autocorrélation normalisée sur la plage demandée
  const seg = arr.subarray(from, to);
  const n = seg.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += seg[i];
  mean /= n;
  const z = new Float32Array(n);
  for (let i = 0; i < n; i++) z[i] = seg[i] - mean;
  let e0 = 0;
  for (let i = 0; i < n; i++) e0 += z[i] * z[i];
  if (e0 <= 1e-9) return 0;
  const minLag = Math.floor(sr / 2000);
  const maxLag = Math.floor(sr / 60);
  let bestLag = -1;
  let bestVal = 0;
  const acf = new Float32Array(maxLag + 2);
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0;
    const cnt = n - lag;
    for (let i = 0; i < cnt; i++) s += z[i] * z[i + lag];
    acf[lag] = s / (cnt * (e0 / n));
  }
  // Premier pic local significatif (évite les sous-harmoniques)
  for (let lag = minLag + 1; lag < maxLag; lag++) {
    if (acf[lag] > 0.5 && acf[lag] >= acf[lag - 1] && acf[lag] >= acf[lag + 1]) {
      if (bestLag < 0 || acf[lag] > bestVal) {
        bestLag = lag;
        bestVal = acf[lag];
        break;
      }
    }
  }
  if (bestLag < 0) return 0;
  const a = acf[bestLag - 1];
  const b = acf[bestLag];
  const c = acf[bestLag + 1];
  const den = a - 2 * b + c;
  const delta = den !== 0 ? (0.5 * (a - c)) / den : 0;
  return sr / (bestLag + Math.max(-0.5, Math.min(0.5, delta)));
}

const SR = 48000;

console.log('\n=== deck-source-processor ===');
{
  const { proc, messages, send } = instantiate('deck-source-processor.js', SR);
  const len = SR * 5;
  const L = new Float32Array(len);
  const R = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const v = Math.sin((2 * Math.PI * 440 * i) / SR) * 0.5;
    L[i] = v;
    R[i] = v;
  }
  send({ type: 'load', left: L, right: R, length: len });
  check('load : accusé de réception', messages.some((m) => m.type === 'loaded' && Math.abs(m.duration - 5) < 1e-6));
  send({ type: 'setBaseRate', value: 1 });
  send({ type: 'setBend', value: 1 });
  send({ type: 'play' });
  const o1 = render(proc, SR); // 1 s
  const steady = o1.outL.subarray(SR * 0.3, SR * 0.9);
  const f1 = estimateFreqHz(steady, SR);
  const expectedIdx = Math.floor(SR * 0.5);
  const inAt = L[expectedIdx - Math.floor(SR * 0.3)]; // approx
  check('lecture directe : signal présent', rms(steady) > 0.2, `rms=${rms(steady).toFixed(3)}`);
  check('lecture directe : fréquence 440 Hz', Math.abs(f1 - 440) < 6, `f=${f1.toFixed(1)} Hz`);
  const posMsg = messages.filter((m) => m.type === 'pos').pop();
  check('position avance à vitesse 1', posMsg && Math.abs(posMsg.pos - 1) < 0.08, `pos=${posMsg?.pos?.toFixed(3)}`);

  // Master tempo OFF, rate 1.3 → hauteur 572 Hz
  send({ type: 'setBaseRate', value: 1.3 });
  const o2 = render(proc, SR);
  const f2 = estimateFreqHz(o2.outL.subarray(SR * 0.3, SR * 0.9), SR);
  check('pitch sans master tempo : 440×1.3 ≈ 572 Hz', Math.abs(f2 - 572) < 10, `f=${f2.toFixed(1)} Hz`);

  // Master tempo ON, rate 1.3 → hauteur conservée ~440 Hz
  send({ type: 'setMasterTempo', value: true });
  render(proc, SR * 0.2); // stabilisation WSOLA
  const o3 = render(proc, SR);
  const steady3 = o3.outL.subarray(SR * 0.2, SR * 0.8);
  const f3 = estimateFreqHz(steady3, SR);
  check('master tempo (WSOLA) : hauteur conservée ~440 Hz', Math.abs(f3 - 440) < 14, `f=${f3.toFixed(1)} Hz rms=${rms(steady3).toFixed(3)}`);
  check('master tempo : niveau stable', rms(steady3) > 0.2 && rms(steady3) < 0.8, `rms=${rms(steady3).toFixed(3)}`);
  const posBefore = messages.filter((m) => m.type === 'pos').pop().pos;
  check('master tempo : avance à 1.3×', posBefore > 2.5, `pos=${posBefore.toFixed(2)}`);

  // Retour vitesse 1, test boucle
  send({ type: 'setMasterTempo', value: false });
  send({ type: 'setBaseRate', value: 1 });
  send({ type: 'setLoop', active: true, start: 1, end: 1.5 });
  render(proc, SR * 0.2);
  // on est peut-être en dehors : le worklet a dû seeker dans la boucle
  let outOfLoop = false;
  let maxJump = 0;
  let prev = null;
  for (let k = 0; k < 40; k++) {
    const o = render(proc, 128 * 20);
    const p = messages.filter((m) => m.type === 'pos').pop();
    if (p && (p.pos < 0.98 || p.pos > 1.53)) outOfLoop = true;
    for (let i = 0; i < o.outL.length; i++) {
      if (prev !== null) {
        const j = Math.abs(o.outL[i] - prev);
        if (j > maxJump) maxJump = j;
      }
      prev = o.outL[i];
    }
  }
  check('boucle : la position reste dans [start, end]', !outOfLoop);
  check('boucle : pas de saut brutal (fondu de bouclage)', maxJump < 0.35, `maxJump=${maxJump.toFixed(3)}`);
  send({ type: 'clearLoop' });

  // Scratch : toucher = arrêt du plateau ; mouvement arrière = position recule
  send({ type: 'pause' });
  render(proc, QUANTUM * 4);
  send({ type: 'seek', pos: 2.0 });
  render(proc, QUANTUM * 4);
  send({ type: 'setJog', active: true, rate: 0 });
  const oHold = render(proc, SR * 0.05);
  check('jog vinyl à l’arrêt (rate 0) : silence', rms(oHold.outL) < 0.01, `rms=${rms(oHold.outL).toFixed(4)}`);
  send({ type: 'setJog', active: true, rate: -1 });
  const oBack = render(proc, SR * 0.2);
  const posBack = messages.filter((m) => m.type === 'pos').pop().pos;
  check('scratch arrière : son présent', rms(oBack.outL) > 0.1, `rms=${rms(oBack.outL).toFixed(3)}`);
  check('scratch arrière : position recule', posBack < 2.0, `pos=${posBack.toFixed(3)}`);
  send({ type: 'setJog', active: false, rate: 0 });
  render(proc, SR * 0.05);
  check('aucune valeur NaN', ![...render(proc, QUANTUM).outL].some((v) => Number.isNaN(v)));
}

console.log('\n=== auto-tune-processor ===');
{
  const { proc, messages, send } = instantiate('auto-tune-processor.js', SR);
  const cfg = { enabled: true, key: 9, scale: 'major', strength: 1, speed: 1 }; // La majeur
  send({ type: 'config', ...cfg });
  const total = SR * 3;
  const inL = new Float32Array(total);
  const inR = new Float32Array(total);
  // Signal désaccordé : 430 Hz (≈ A4 - 40 cents) doit être ramené vers 440 Hz (A4)
  for (let i = 0; i < total; i++) {
    const v = Math.sin((2 * Math.PI * 430 * i) / SR) * 0.45;
    inL[i] = v;
    inR[i] = v;
  }
  const out = renderWithInput(proc, inL, inR);
  const seg = out.outL.subarray(SR * 1.2, SR * 2.8);
  const fOut = estimateFreqHz(seg, SR);
  const pitchMsg = messages.filter((m) => m.type === 'pitch').pop();
  check('détection de hauteur : f0 ≈ 430 Hz', pitchMsg && Math.abs(pitchMsg.f0 - 430) < 6, `f0=${pitchMsg?.f0?.toFixed(1)} Hz conf=${pitchMsg?.confidence?.toFixed(2)}`);
  check('correction : sortie ramenée vers 440 Hz', Math.abs(fOut - 440) < 8, `fout=${fOut.toFixed(1)} Hz (entrée 430)`);
  check('correction effective (> 5 Hz)', Math.abs(fOut - 430) > 5, `décalage=${(fOut - 430).toFixed(1)} Hz`);
  check('sortie stable (rms)', rms(seg) > 0.1, `rms=${rms(seg).toFixed(3)}`);

  // Force = 0 → pas de correction
  send({ type: 'config', ...cfg, strength: 0 });
  const out2 = renderWithInput(proc, inL.subarray(0, SR * 2), inR.subarray(0, SR * 2));
  const fOut2 = estimateFreqHz(out2.outL.subarray(SR * 0.8, SR * 1.8), SR);
  check('force 0 % : aucune correction (~430 Hz)', Math.abs(fOut2 - 430) < 6, `fout=${fOut2.toFixed(1)} Hz`);

  // Désactivé → transparence (après le fondu de 8 ms)
  send({ type: 'config', ...cfg, enabled: false });
  const half = SR / 2;
  const o3 = renderWithInput(proc, inL.subarray(0, half), inR.subarray(0, half));
  let maxDiff = 0;
  for (let i = Math.floor(SR * 0.1); i < half; i++) maxDiff = Math.max(maxDiff, Math.abs(o3.outL[i] - inL[i]));
  check('désactivé : sortie = entrée', maxDiff < 1e-4, `maxDiff=${maxDiff.toExponential(2)}`);
}

console.log('\n=== fx-processor ===');
{
  const { proc, send } = instantiate('fx-processor.js', SR);
  const total = SR * 2;
  const inL = new Float32Array(total);
  const inR = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    inL[i] = Math.sin((2 * Math.PI * 330 * i) / SR) * 0.5;
    inR[i] = inL[i];
  }

  // OFF = transparence
  const oOff = renderWithInput(proc, inL.subarray(0, 4096), inR.subarray(0, 4096));
  let diffOff = 0;
  for (let i = 0; i < 4096; i++) diffOff = Math.max(diffOff, Math.abs(oOff.outL[i] - inL[i]));
  check('mode off : transparence', diffOff < 1e-6);

  // Beat repeat : capture 0.1 s puis boucle
  send({ type: 'config', mode: 'repeat', sliceSec: 0.1 });
  const rep = renderWithInput(proc, inL, inR);
  check('beat repeat : signal continu', rms(rep.outL, SR, SR * 2) > 0.2, `rms=${rms(rep.outL, SR, SR * 2).toFixed(3)}`);
  // après capture, la sortie doit boucler périodiquement (même contenu à ~0.1 s d'intervalle)
  const a = SR;
  let corr = 0;
  let ea = 0;
  let eb = 0;
  for (let i = 0; i < 2000; i++) {
    const x = rep.outL[a + i];
    const y = rep.outL[a + 4800 + i];
    corr += x * y;
    ea += x * x;
    eb += y * y;
  }
  const c = ea * eb > 0 ? corr / Math.sqrt(ea * eb) : 0;
  check('beat repeat : contenu répété (corrélation)', c > 0.85, `corr=${c.toFixed(3)}`);
  send({ type: 'config', mode: 'off' });
  const oOff2 = renderWithInput(proc, inL.subarray(0, 2048), inR.subarray(0, 2048));
  check('beat repeat off : retour transparence', Math.abs(oOff2.outL[1000] - inL[1000]) < 1e-6);

  // Trans : gate rythmique
  send({ type: 'config', mode: 'trans', stepSec: 0.25, depth: 0.9 });
  const tr = renderWithInput(proc, inL.subarray(0, SR), inR.subarray(0, SR));
  // compte la proportion d'échantillons presque nuls
  let zeros = 0;
  for (let i = SR * 0.2; i < SR; i++) if (Math.abs(tr.outL[i]) < 0.03) zeros++;
  const frac = zeros / (SR * 0.8);
  check('trans : gate actif (zones coupées)', frac > 0.25 && frac < 0.95, `fraction coupée=${frac.toFixed(2)}`);
  check('trans : pas de NaN', ![...tr.outL].some((v) => Number.isNaN(v)));

  // Noise
  send({ type: 'config', mode: 'noise', color: 0.6 });
  const nz = renderWithInput(proc, new Float32Array(8192), new Float32Array(8192));
  check('noise : bruit généré', rms(nz.outL) > 0.02, `rms=${rms(nz.outL).toFixed(3)}`);
  check('noise : pas de NaN', ![...nz.outL].some((v) => Number.isNaN(v)));
  send({ type: 'config', mode: 'off' });

  // --- Paramètres étendus (p2..p4) ---
  // Repeat gate = 0.5 : la seconde moitié de chaque tranche est coupée
  send({ type: 'config', mode: 'off' });
  send({ type: 'config', mode: 'repeat', sliceSec: 0.1, decay: 1, tone: 1, gate: 0.5 });
  const repGate = renderWithInput(proc, inL, inR);
  let gatedZeros = 0;
  const gFrom = SR * 0.3;
  const gTo = SR * 1.4;
  for (let i = gFrom; i < gTo; i++) if (Math.abs(repGate.outL[i]) < 0.03) gatedZeros++;
  const gFrac = gatedZeros / (gTo - gFrom);
  check('repeat gate 50 % : une partie de la tranche est coupée', gFrac > 0.3 && gFrac < 0.75, `fraction=${gFrac.toFixed(2)}`);
  // Repeat decay = 0.5 : le niveau décroît à chaque répétition
  send({ type: 'config', mode: 'off' });
  send({ type: 'config', mode: 'repeat', sliceSec: 0.1, decay: 0.5, tone: 1, gate: 1 });
  const repDecay = renderWithInput(proc, inL.subarray(0, SR * 2), inR.subarray(0, SR * 2));
  const rEarly = rms(repDecay.outL, SR * 0.25, SR * 0.45);
  const rLate = rms(repDecay.outL, SR * 0.85, SR * 1.05);
  check('repeat décroissance : niveau qui diminue', rLate < rEarly * 0.75, `${rEarly.toFixed(3)} → ${rLate.toFixed(3)}`);
  // Repeat tonalité 0 : un signal aigu est fortement atténué
  const highL = new Float32Array(SR * 2);
  const highR = new Float32Array(SR * 2);
  for (let i = 0; i < highL.length; i++) highL[i] = highR[i] = Math.sin((2 * Math.PI * 2000 * i) / SR) * 0.5;
  send({ type: 'config', mode: 'off' });
  send({ type: 'config', mode: 'repeat', sliceSec: 0.1, decay: 1, tone: 0, gate: 1 });
  const repTone = renderWithInput(proc, highL, highR);
  const rTone = rms(repTone.outL, SR * 0.5, SR * 1.5);
  check('repeat tonalité 0 : aigus atténués', rTone < 0.16, `rms=${rTone.toFixed(3)} (entrée 0.354)`);
  send({ type: 'config', mode: 'off' });

  // Trans : lissage très long (200 ms) → le gate ne se ferme plus complètement
  send({ type: 'config', mode: 'trans', stepSec: 0.25, depth: 0.9, tone: 1, smoothMs: 200 });
  const trSmooth = renderWithInput(proc, inL.subarray(0, SR), inR.subarray(0, SR));
  let zerosSmooth = 0;
  for (let i = SR * 0.2; i < SR; i++) if (Math.abs(trSmooth.outL[i]) < 0.03) zerosSmooth++;
  const fracSmooth = zerosSmooth / (SR * 0.8);
  check('trans lissage 200 ms : gate adouci (moins de coupure nette)', fracSmooth < 0.3 && ![...trSmooth.outL].some((v) => Number.isNaN(v)), `fraction=${fracSmooth.toFixed(2)} (vs 0.85 sans lissage)`);
  send({ type: 'config', mode: 'off' });

  // Noise : largeur 0 = mono, largeur 1 = stéréo décorrélé ; sweep + lowcut stables
  send({ type: 'config', mode: 'off' });
  send({ type: 'config', mode: 'noise', color: 0.5, sweep: 0, width: 0, lowcut: 0 });
  const nzMono = renderWithInput(proc, new Float32Array(4096), new Float32Array(4096));
  let maxLrDiff = 0;
  for (let i = 0; i < 4096; i++) maxLrDiff = Math.max(maxLrDiff, Math.abs(nzMono.outL[i] - nzMono.outR[i]));
  check('noise largeur 0 : canaux identiques (mono)', maxLrDiff < 1e-6, `diff=${maxLrDiff.toExponential(1)}`);
  send({ type: 'config', mode: 'off' });
  send({ type: 'config', mode: 'noise', color: 0.5, sweep: 1, width: 1, lowcut: 1 });
  const nzStereo = renderWithInput(proc, new Float32Array(8192), new Float32Array(8192));
  let diffSum = 0;
  for (let i = 0; i < 8192; i++) diffSum += Math.abs(nzStereo.outL[i] - nzStereo.outR[i]);
  check('noise largeur 1 + balayage + coupe-bas : stéréo et sans NaN', diffSum / 8192 > 0.005 && rms(nzStereo.outL) > 0.005 && ![...nzStereo.outL].some((v) => Number.isNaN(v)), `meanDiff=${(diffSum / 8192).toFixed(4)} rms=${rms(nzStereo.outL).toFixed(3)}`);
  send({ type: 'config', mode: 'off' });
}

console.log(`\nRésultat : ${passed} test(s) réussi(s), ${failed} échec(s).`);
if (failed > 0) process.exit(1);
