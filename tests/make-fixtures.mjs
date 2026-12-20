/**
 * Génère des fichiers WAV de test (pistes rythmées + tonalité pour l'Auto-Tune).
 * Lancement : bun tests/make-fixtures.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
fs.mkdirSync(DIR, { recursive: true });

const SR = 44100;

function writeWav(filePath, left, right) {
  const n = left.length;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 4, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(2, 22); // stéréo
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 4, 40);
  let off = 44;
  for (let i = 0; i < n; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    buf.writeInt16LE(Math.round(l * 32767), off);
    buf.writeInt16LE(Math.round(r * 32767), off + 2);
    off += 4;
  }
  fs.writeFileSync(filePath, buf);
}

function makeBeatTrack({ duration, bpm, melodyNotes, tone = null }) {
  const n = Math.floor(duration * SR);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const beatDur = 60 / bpm;
  const beatCount = Math.floor(duration / beatDur);
  let seed = 12345;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const addKick = (t0, amp = 0.85) => {
    const s0 = Math.floor(t0 * SR);
    for (let i = 0; i < SR * 0.22 && s0 + i < n; i++) {
      const t = i / SR;
      const env = Math.exp(-t * 22);
      const freq = 55 + 120 * Math.exp(-t * 45);
      const v = Math.sin(2 * Math.PI * freq * t) * env * amp;
      const click = (rnd() * 2 - 1) * Math.exp(-t * 600) * 0.25 * amp;
      L[s0 + i] += v + click;
      R[s0 + i] += v + click;
    }
  };
  const addHat = (t0, amp = 0.18) => {
    const s0 = Math.floor(t0 * SR);
    let prev = 0;
    for (let i = 0; i < SR * 0.06 && s0 + i < n; i++) {
      const t = i / SR;
      const noise = rnd() * 2 - 1;
      const hp = noise - prev;
      prev = noise;
      const v = hp * Math.exp(-t * 90) * amp;
      L[s0 + i] += v;
      R[s0 + i] += v;
    }
  };
  const addNote = (t0, dur, freq, amp) => {
    const s0 = Math.floor(t0 * SR);
    const len = Math.floor(dur * SR);
    for (let i = 0; i < len && s0 + i < n; i++) {
      const t = i / SR;
      const env = Math.min(1, t / 0.015) * Math.exp(-t * 2.2);
      const v = (Math.sin(2 * Math.PI * freq * t) + 0.35 * Math.sin(4 * Math.PI * freq * t)) * env * amp;
      L[s0 + i] += v * 0.7;
      R[s0 + i] += v * 0.7;
    }
  };

  for (let b = 0; b < beatCount; b++) {
    addKick(b * beatDur, b % 4 === 0 ? 0.95 : 0.78);
    addHat(b * beatDur + beatDur / 2, 0.16);
    if (b % 4 === 1 || b % 4 === 3) addKick(b * beatDur + beatDur / 2, 0.35);
  }
  // Mélodie / accords simples (A mineur : A, C, E, G)
  const barDur = beatDur * 4;
  const bars = Math.ceil(duration / barDur);
  for (let bar = 0; bar < bars; bar++) {
    const t0 = bar * barDur;
    melodyNotes.forEach((freq, idx) => {
      addNote(t0 + idx * beatDur, beatDur * 0.9, freq, 0.13);
    });
  }
  if (tone) {
    for (let i = 0; i < n; i++) {
      const v = Math.sin((2 * Math.PI * tone * i) / SR) * 0.34;
      L[i] += v;
      R[i] += v;
    }
  }
  // Normalisation douce
  let max = 0;
  for (let i = 0; i < n; i++) max = Math.max(max, Math.abs(L[i]), Math.abs(R[i]));
  if (max > 0.98) {
    const g = 0.98 / max;
    for (let i = 0; i < n; i++) {
      L[i] *= g;
      R[i] *= g;
    }
  }
  return { L, R };
}

// A4 = 440, C4 = 261.63, E4 = 329.63, G4 = 392, A3 = 220
const a = makeBeatTrack({ duration: 16, bpm: 128, melodyNotes: [220, 261.63, 329.63, 261.63] });
writeWav(path.join(DIR, 'track-a-128bpm.wav'), a.L, a.R);

const b = makeBeatTrack({ duration: 14, bpm: 132, melodyNotes: [196, 246.94, 293.66, 246.94] });
writeWav(path.join(DIR, 'track-b-132bpm.wav'), b.L, b.R);

const c = makeBeatTrack({ duration: 24, bpm: 125, melodyNotes: [], tone: 430 });
writeWav(path.join(DIR, 'track-c-autotune.wav'), c.L, c.R);

console.log('Fixtures générées dans', DIR);
