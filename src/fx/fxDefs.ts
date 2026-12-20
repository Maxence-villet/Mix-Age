import type { FxDef, FxState, FxType } from '../types';

const beatOptions = (list: Array<[number, string]>) => list.map(([value, label]) => ({ value, label }));

/**
 * Chaque effet expose exactement 4 paramètres réels (p1..p4) en plus de
 * l'intensité et du niveau : les deux panneaux à 6 knobs affichent donc
 * toujours 6 contrôles actifs (INTENSITÉ, NIVEAU, P1, P2, P3, P4).
 */
export const FX_DEFS: FxDef[] = [
  {
    type: 'echo',
    label: 'ECHO',
    short: 'ECHO',
    category: 'time',
    description: 'Écho à retard synchronisé au tempo.',
    params: [
      {
        key: 'p1',
        label: 'TEMPS',
        min: 0.25,
        max: 2,
        default: 1,
        unit: 'temps',
        options: beatOptions([
          [0.25, '1/4'],
          [0.5, '1/2'],
          [0.75, '3/4'],
          [1, '1'],
          [1.5, '1.5'],
          [2, '2'],
        ]),
      },
      { key: 'p2', label: 'RÉSONANCE', min: 0, max: 0.85, default: 0.45 },
      { key: 'p3', label: 'TONALITÉ', min: 0.05, max: 1, default: 0.7 },
      { key: 'p4', label: 'MODULATION', min: 0, max: 1, default: 0 },
    ],
    defaultIntensity: 0.55,
    defaultLevel: 0.8,
  },
  {
    type: 'delay',
    label: 'DELAY',
    short: 'DELAY',
    category: 'time',
    description: 'Ligne de retard libre avec réinjection.',
    params: [
      { key: 'p1', label: 'TEMPS', min: 0.04, max: 1.2, default: 0.34, unit: 's', log: true },
      { key: 'p2', label: 'RÉSONANCE', min: 0, max: 0.85, default: 0.4 },
      { key: 'p3', label: 'TONALITÉ', min: 0.05, max: 1, default: 0.65 },
      { key: 'p4', label: 'MODULATION', min: 0, max: 1, default: 0 },
    ],
    defaultIntensity: 0.55,
    defaultLevel: 0.8,
  },
  {
    type: 'reverb',
    label: 'REVERB',
    short: 'REVERB',
    category: 'time',
    description: 'Réverbération à convolution (réponse impulsionnelle générée).',
    params: [
      { key: 'p1', label: 'DÉCROISSANCE', min: 0.4, max: 6, default: 2.2, unit: 's', log: true },
      { key: 'p2', label: 'TONALITÉ', min: 0.05, max: 1, default: 0.6 },
      { key: 'p3', label: 'PRÉ-DÉLAI', min: 0, max: 150, default: 0, unit: 'ms' },
      { key: 'p4', label: 'COUPE-BAS', min: 20, max: 1000, default: 20, unit: 'Hz', log: true },
    ],
    defaultIntensity: 0.6,
    defaultLevel: 0.7,
  },
  {
    type: 'flanger',
    label: 'FLANGER',
    short: 'FLANGER',
    category: 'mod',
    description: 'Ligne à retard modulée avec réinjection.',
    params: [
      { key: 'p1', label: 'VITESSE', min: 0.05, max: 2, default: 0.35, unit: 'Hz', log: true },
      { key: 'p2', label: 'PROFONDEUR', min: 0, max: 1, default: 0.6 },
      { key: 'p3', label: 'RÉSONANCE', min: 0, max: 0.8, default: 0.5 },
      { key: 'p4', label: 'TONALITÉ', min: 0, max: 1, default: 1 },
    ],
    defaultIntensity: 0.7,
    defaultLevel: 0.8,
  },
  {
    type: 'phaser',
    label: 'PHASER',
    short: 'PHASER',
    category: 'mod',
    description: 'Filtres passe-tout modulés en cascade.',
    params: [
      { key: 'p1', label: 'VITESSE', min: 0.05, max: 2, default: 0.4, unit: 'Hz', log: true },
      { key: 'p2', label: 'PROFONDEUR', min: 0, max: 1, default: 0.6 },
      { key: 'p3', label: 'RÉSONANCE', min: 0, max: 0.8, default: 0.5 },
      { key: 'p4', label: 'CENTRE', min: 300, max: 1800, default: 900, unit: 'Hz' },
    ],
    defaultIntensity: 0.7,
    defaultLevel: 0.8,
  },
  {
    type: 'chorus',
    label: 'CHORUS',
    short: 'CHORUS',
    category: 'mod',
    description: 'Double ligne à retard stéréo modulée.',
    params: [
      { key: 'p1', label: 'VITESSE', min: 0.05, max: 2, default: 0.6, unit: 'Hz', log: true },
      { key: 'p2', label: 'PROFONDEUR', min: 0, max: 1, default: 0.5 },
      { key: 'p3', label: 'DÉLAI', min: 8, max: 30, default: 16, unit: 'ms' },
      { key: 'p4', label: 'TONALITÉ', min: 0, max: 1, default: 1 },
    ],
    defaultIntensity: 0.7,
    defaultLevel: 0.7,
  },
  {
    type: 'beatRepeat',
    label: 'BEAT REPEAT',
    short: 'B.REP',
    category: 'beat',
    description: 'Capture un fragment et le répète en boucle sans coupure.',
    params: [
      {
        key: 'p1',
        label: 'DURÉE',
        min: 0.125,
        max: 2,
        default: 0.25,
        unit: 'temps',
        options: beatOptions([
          [0.125, '1/8'],
          [0.25, '1/4'],
          [0.5, '1/2'],
          [1, '1'],
          [2, '2'],
        ]),
      },
      { key: 'p2', label: 'DÉCROISSANCE', min: 0.3, max: 1, default: 1 },
      { key: 'p3', label: 'TONALITÉ', min: 0, max: 1, default: 1 },
      { key: 'p4', label: 'GATE', min: 0.1, max: 1, default: 1 },
    ],
    defaultIntensity: 1,
    defaultLevel: 1,
  },
  {
    type: 'roll',
    label: 'ROLL',
    short: 'ROLL',
    category: 'beat',
    description: 'Roll : boucle le fragment en cours pendant que la lecture continue dessous.',
    params: [
      {
        key: 'p1',
        label: 'DURÉE',
        min: 0.5,
        max: 8,
        default: 1,
        unit: 'temps',
        options: beatOptions([
          [0.5, '1/2'],
          [1, '1'],
          [2, '2'],
          [4, '4'],
          [8, '8'],
        ]),
      },
      { key: 'p2', label: 'DÉCROISSANCE', min: 0.3, max: 1, default: 1 },
      { key: 'p3', label: 'TONALITÉ', min: 0, max: 1, default: 1 },
      { key: 'p4', label: 'GATE', min: 0.1, max: 1, default: 1 },
    ],
    defaultIntensity: 1,
    defaultLevel: 1,
  },
  {
    type: 'loopRoll',
    label: 'LOOP ROLL',
    short: 'L.ROLL',
    category: 'beat',
    description: 'Loop Roll : boucles très courtes (1/16 à 2 temps).',
    params: [
      {
        key: 'p1',
        label: 'DURÉE',
        min: 0.0625,
        max: 2,
        default: 0.25,
        unit: 'temps',
        options: beatOptions([
          [0.0625, '1/16'],
          [0.125, '1/8'],
          [0.25, '1/4'],
          [0.5, '1/2'],
          [1, '1'],
          [2, '2'],
        ]),
      },
      { key: 'p2', label: 'DÉCROISSANCE', min: 0.3, max: 1, default: 1 },
      { key: 'p3', label: 'TONALITÉ', min: 0, max: 1, default: 1 },
      { key: 'p4', label: 'GATE', min: 0.1, max: 1, default: 1 },
    ],
    defaultIntensity: 1,
    defaultLevel: 1,
  },
  {
    type: 'trans',
    label: 'TRANS',
    short: 'TRANS',
    category: 'beat',
    description: 'Gate rythmique synchronisé au tempo.',
    params: [
      {
        key: 'p1',
        label: 'RYTHME',
        min: 0.25,
        max: 1,
        default: 0.5,
        unit: 'temps',
        options: beatOptions([
          [0.25, '1/16'],
          [0.5, '1/8'],
          [1, '1/4'],
        ]),
      },
      { key: 'p2', label: 'PROFONDEUR', min: 0, max: 1, default: 0.75 },
      { key: 'p3', label: 'TONALITÉ', min: 0, max: 1, default: 1 },
      { key: 'p4', label: 'LISSAGE', min: 0.2, max: 20, default: 1.2, unit: 'ms' },
    ],
    defaultIntensity: 1,
    defaultLevel: 1,
  },
  {
    type: 'noise',
    label: 'NOISE',
    short: 'NOISE',
    category: 'color',
    description: 'Bruit blanc filtré (sweep / riser).',
    params: [
      { key: 'p1', label: 'COULEUR', min: 0, max: 1, default: 0.5 },
      { key: 'p2', label: 'BALAYAGE', min: 0, max: 1, default: 0 },
      { key: 'p3', label: 'LARGEUR', min: 0, max: 1, default: 1 },
      { key: 'p4', label: 'COUPE-BAS', min: 0, max: 1, default: 0 },
    ],
    defaultIntensity: 0.6,
    defaultLevel: 0.6,
  },
  {
    type: 'hp',
    label: 'HIGH-PASS',
    short: 'HPF',
    category: 'filter',
    description: 'Filtre passe-haut résonant.',
    params: [
      { key: 'p1', label: 'FRÉQUENCE', min: 200, max: 8000, default: 900, unit: 'Hz', log: true },
      { key: 'p2', label: 'RÉSONANCE', min: 0.5, max: 12, default: 1.2, unit: 'Q' },
      { key: 'p3', label: 'PENTE', min: 0, max: 1, default: 0 },
      { key: 'p4', label: 'MODULATION', min: 0, max: 1, default: 0 },
    ],
    defaultIntensity: 1,
    defaultLevel: 1,
  },
  {
    type: 'lp',
    label: 'LOW-PASS',
    short: 'LPF',
    category: 'filter',
    description: 'Filtre passe-bas résonant.',
    params: [
      { key: 'p1', label: 'FRÉQUENCE', min: 400, max: 16000, default: 5000, unit: 'Hz', log: true },
      { key: 'p2', label: 'RÉSONANCE', min: 0.5, max: 12, default: 1.2, unit: 'Q' },
      { key: 'p3', label: 'PENTE', min: 0, max: 1, default: 0 },
      { key: 'p4', label: 'MODULATION', min: 0, max: 1, default: 0 },
    ],
    defaultIntensity: 1,
    defaultLevel: 1,
  },
];

export const FX_TYPES: FxType[] = FX_DEFS.map((d) => d.type);

export const FX_BY_TYPE: Record<FxType, FxDef> = FX_DEFS.reduce(
  (acc, def) => {
    acc[def.type] = def;
    return acc;
  },
  {} as Record<FxType, FxDef>,
);

export const FX_CATEGORY_LABEL: Record<string, string> = {
  time: 'TEMPS',
  mod: 'MODULATION',
  beat: 'RYTHME',
  filter: 'FILTRE',
  color: 'BRUIT',
};

export interface PadBankItem {
  kind: 'fx' | 'loop';
  type?: FxType;
  beats?: number;
  name: string;
  note: string;
}

export interface PadBank {
  id: number;
  name: string;
  pads: PadBankItem[];
}

const TOP_NOTES = ['C1', 'C#1', 'D1', 'D#1', 'E1', 'F1'];
const BOTTOM_NOTES = ['C2', 'C#2', 'D2', 'D#2', 'E2', 'F2'];

/** 3 banques de 6 pads (2 rangées × 6 colonnes : rangée A = deck A, rangée B = deck B). */
export const PAD_BANKS: PadBank[] = [
  {
    id: 0,
    name: 'TIME / MOD',
    pads: [
      { kind: 'fx', type: 'echo', name: 'ECHO', note: '' },
      { kind: 'fx', type: 'delay', name: 'DELAY', note: '' },
      { kind: 'fx', type: 'reverb', name: 'REVERB', note: '' },
      { kind: 'fx', type: 'flanger', name: 'FLANGER', note: '' },
      { kind: 'fx', type: 'phaser', name: 'PHASER', note: '' },
      { kind: 'fx', type: 'chorus', name: 'CHORUS', note: '' },
    ],
  },
  {
    id: 1,
    name: 'BEAT / TEXTURE',
    pads: [
      { kind: 'fx', type: 'beatRepeat', name: 'BEAT REP.', note: '' },
      { kind: 'fx', type: 'roll', name: 'ROLL', note: '' },
      { kind: 'fx', type: 'loopRoll', name: 'LOOP ROLL', note: '' },
      { kind: 'fx', type: 'trans', name: 'TRANS', note: '' },
      { kind: 'fx', type: 'noise', name: 'NOISE', note: '' },
      { kind: 'fx', type: 'hp', name: 'HIGH-PASS', note: '' },
    ],
  },
  {
    id: 2,
    name: 'FILTER / LOOPS',
    pads: [
      { kind: 'fx', type: 'lp', name: 'LOW-PASS', note: '' },
      { kind: 'loop', beats: 0.5, name: 'LOOP 1/2', note: '' },
      { kind: 'loop', beats: 1, name: 'LOOP 1', note: '' },
      { kind: 'loop', beats: 2, name: 'LOOP 2', note: '' },
      { kind: 'loop', beats: 4, name: 'LOOP 4', note: '' },
      { kind: 'loop', beats: 8, name: 'LOOP 8', note: '' },
    ],
  },
].map((bank) => ({
  ...bank,
  pads: bank.pads.map((p, i) => ({ ...p, note: i < 6 ? TOP_NOTES[i] : BOTTOM_NOTES[i - 6] })),
})) as PadBank[];

export function createFxState(type: FxType): FxState {
  const def = FX_BY_TYPE[type];
  const params: Record<string, number> = {};
  for (const p of def.params) params[p.key] = p.default;
  return {
    enabled: false,
    intensity: def.defaultIntensity,
    level: def.defaultLevel,
    params,
  };
}

export function createDeckFxState(): Record<FxType, FxState> {
  const out = {} as Record<FxType, FxState>;
  for (const def of FX_DEFS) out[def.type] = createFxState(def.type);
  return out;
}

export function toMidiNumber(note: string): number {
  const m = /^([A-G]#?)(-?\d+)$/.exec(note);
  if (!m) return 60;
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return names.indexOf(m[1]) + (Number(m[2]) + 1) * 12;
}
