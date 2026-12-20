export type DeckId = 'A' | 'B';
export type JogMode = 'vinyl' | 'cdj';

export type FxCategory = 'time' | 'mod' | 'beat' | 'filter' | 'color';

export type FxType =
  | 'echo'
  | 'delay'
  | 'reverb'
  | 'flanger'
  | 'phaser'
  | 'chorus'
  | 'beatRepeat'
  | 'roll'
  | 'loopRoll'
  | 'trans'
  | 'noise'
  | 'hp'
  | 'lp';

export interface FxParamOption {
  value: number;
  label: string;
}

export interface FxParamDef {
  key: string;
  label: string;
  min: number;
  max: number;
  default: number;
  unit?: string;
  log?: boolean;
  options?: FxParamOption[];
}

export interface FxDef {
  type: FxType;
  label: string;
  short: string;
  category: FxCategory;
  description: string;
  params: FxParamDef[];
  defaultIntensity: number;
  defaultLevel: number;
}

export interface FxState {
  enabled: boolean;
  intensity: number; // dosage de l'effet 0..1
  level: number; // niveau de sortie de l'effet 0..1
  params: Record<string, number>;
}

export interface AutoTuneState {
  enabled: boolean;
  key: number; // 0 = C … 11 = B
  scale: 'major' | 'minor';
  strength: number; // force de correction 0..1
  speed: number; // vitesse de correction 0..1
}

export interface DeckLoopState {
  active: boolean;
  start: number;
  end: number;
  beats: number | null; // longueur en temps (beats) si auto-loop
}

export interface EqState {
  high: number;
  mid: number;
  low: number;
}

export interface KillState {
  high: boolean;
  mid: boolean;
  low: boolean;
}

export interface DeckState {
  trackId: string | null;
  loading: boolean;
  playing: boolean;
  rate: number;
  pitchPos: number; // -1..1
  pitchRange: 6 | 10 | 16 | 100;
  masterTempo: boolean;
  sync: boolean;
  quantize: boolean;
  jogMode: JogMode;
  cuePoint: number;
  loop: DeckLoopState | null;
  lastLoop: { start: number; end: number } | null;
  loopIn: number | null;
  hotCues: (number | null)[];
  eq: EqState;
  kills: KillState;
  filter: number; // -1 = LP, +1 = HP
  gain: number; // 0..1.5
  volume: number; // 0..1 (fader)
  cueOn: boolean;
  fx: Record<FxType, FxState>;
  autoTune: AutoTuneState;
  effectiveBpm: number | null;
}

export interface MasterState {
  volume: number; // 0..1
  crossfader: number; // 0 = A, 0.5 = centre, 1 = B
  curve: number; // 0 = fondu doux, 1 = cut scratch
  cueMix: number; // 0 = CUE, 1 = MASTER
  cueVolume: number; // 0..1
  splitCue: boolean;
  muted: boolean;
}

export interface TrackItem {
  id: string;
  name: string;
  file: File;
  size: number;
  type: string;
  duration: number;
  status: 'analyzing' | 'ready' | 'error';
  error?: string;
  peaks: Float32Array | null;
  peakCount: number;
  bpm: number; // BPM de référence (détecté ou saisi manuellement)
  detectedBpm: number;
  bpmConfidence: number;
  firstBeat: number; // décalage du premier temps (secondes)
  musicalKey: string;
  keyConfidence: number;
}

export interface ToastItem {
  id: number;
  kind: 'info' | 'error' | 'success';
  message: string;
}

export type MobileTab = 'A' | 'B' | 'MIX' | 'QUEUE' | 'FX';
export type DockTab = 'queue' | 'fx' | 'autotune' | 'help';

export const HOT_CUE_COLORS = [
  '#2f7bff',
  '#4f8cff',
  '#6f9eff',
  '#8fb0ff',
  '#a9c2ff',
  '#5c7cff',
  '#7d95ff',
  '#9fb2ff',
];

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// Accent unique : bleu électrique (les deux decks partagent le même accent)
export const ACCENT = '#2f7bff';

export const DECK_COLORS: Record<DeckId, string> = { A: ACCENT, B: ACCENT };

export const PITCH_RANGES: Array<6 | 10 | 16 | 100> = [6, 10, 16, 100];

export const MIN_PITCH_RANGE_ORDER: Array<6 | 10 | 16 | 100> = [6, 10, 16, 100];

export function midiToNoteName(midi: number): string {
  const n = Math.round(midi);
  const name = NOTE_NAMES[((n % 12) + 12) % 12];
  const octave = Math.floor(n / 12) - 1;
  return `${name}${octave}`;
}

export function keyName(index: number, scale: 'major' | 'minor'): string {
  return `${NOTE_NAMES[((index % 12) + 12) % 12]} ${scale === 'major' ? 'maj' : 'min'}`;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function frac(v: number): number {
  return v - Math.floor(v);
}
