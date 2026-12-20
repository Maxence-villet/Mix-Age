import type { AppState } from '../state/store';
import type { DeckId, FxType } from '../types';
import {
  demoAlignTempo,
  demoCompareFinal,
  demoFinalFull,
  demoFinalQuick,
  demoFinalThird,
  demoFullDropSwap,
  demoFullIntro,
  demoFullLevels,
  demoFullMarkers,
  demoFullOutro,
  demoFullPrepareSwap,
  demoLevelsAndListen,
  demoLoadPair,
  demoQuickMark,
  demoQuickTransition,
  demoThirdMark,
  demoThirdOutro,
  demoThirdTransition,
} from './actions';
import type { TutorialPath, TutorialPathId, TutorialStep } from './types';

const bothLoaded = (state: AppState): boolean =>
  !!state.decks.A.trackId &&
  !!state.decks.B.trackId &&
  !state.decks.A.loading &&
  !state.decks.B.loading &&
  state.decks.A.trackId !== state.decks.B.trackId;

const deckLoaded = (state: AppState, id: DeckId): boolean =>
  !!state.decks[id].trackId && !state.decks[id].loading;

const tempoAligned = (state: AppState): boolean => {
  const a = state.decks.A;
  const b = state.decks.B;
  if (!a.trackId || !b.trackId) return false;
  const trackA = state.tracks.find((t) => t.id === a.trackId);
  const trackB = state.tracks.find((t) => t.id === b.trackId);
  if (!trackA || !trackB || trackA.bpm <= 0 || trackB.bpm <= 0) return false;
  if (b.sync) return true;
  if (a.effectiveBpm == null || b.effectiveBpm == null) return false;
  return Math.abs(a.effectiveBpm - b.effectiveBpm) <= 0.1;
};

const noFxEnabled = (state: AppState): boolean =>
  (['A', 'B'] as DeckId[]).every((id) =>
    Object.values(state.decks[id].fx).every((fx) => !fx.enabled),
  );

const fxEnabledOn = (state: AppState, id: DeckId, types: FxType[]): boolean =>
  types.some((t) => state.decks[id].fx[t].enabled);

const lowSwappedOn = (state: AppState, id: DeckId): boolean =>
  state.decks[id].kills.low || state.decks[id].eq.low <= -0.1;

const quickSteps: TutorialStep[] = [
  {
    id: 'quick-load',
    title: 'Charger les deux versions',
    instruction:
      "Charge Standard sur le deck A et la version Aurora sur le deck B. La démo charge les fichiers du projet (song/…), ou réutilise tes morceaux déjà importés s'ils sont absents.",
    criterion: 'Deux morceaux prêts sont chargés sur les decks A et B.',
    hint: "Sur mobile, l'onglet FILE permet d'importer plusieurs fichiers ; le bouton « ＋ FICHIERS LOCAUX » du guide fonctionne aussi.",
    targets: ['loader', 'queue'],
    view: { mobileTab: 'QUEUE', dockTab: 'queue' },
    validate: ({ state }) => bothLoaded(state),
    demoLabel: 'CHARGER STANDARD + AURORA',
    demo: async (ctx) => {
      await demoLoadPair(ctx.pairId);
    },
  },
  {
    id: 'quick-levels',
    title: 'Écouter et équilibrer les niveaux',
    instruction:
      'Écoute le Standard puis Aurora depuis le début (CUT A / CUT B ou crossfader). Garde les faders de voie autour de 85 %, le MASTER sous 90 % et vérifie que la LED CLIP reste éteinte.',
    criterion: 'Les deux morceaux ont été écoutés, master audible et sans clipping.',
    hint: 'Pré-écoute : bouton CUE de la voie (PFL) + knob CUE/MASTER vers CUE, ou SPLIT CUE ON (gauche = CUE, droite = MASTER).',
    targets: ['master', 'crossfader', 'cut-a', 'cut-b'],
    view: { mobileTab: 'MIX' },
    validate: ({ state, flags }) =>
      bothLoaded(state) &&
      flags.heardA &&
      flags.heardB &&
      !state.master.muted &&
      state.master.volume > 0.25 &&
      state.master.volume <= 0.9 &&
      state.decks.A.volume > 0.2 &&
      state.decks.B.volume > 0.2,
    demoLabel: 'NORMALISER + ÉCOUTER A / B',
    demo: demoLevelsAndListen,
  },
  {
    id: 'quick-mark',
    title: 'Repérer le point de bascule (0–30 s)',
    instruction:
      "Place le hot cue 1 du deck A sur un temps fort entre 0 et 30 s (repère suggéré : 8 mesures). Le deck B sera aligné sur le même instant pour remplacer Standard par Aurora dans les 30 premières secondes.",
    criterion: 'Hot cue 1 posé sur Standard dans la fenêtre 0–30 s.',
    hint: "QUANT est actif par défaut : le repère se cale sur la grille de temps. Tu peux aussi viser 4 ou 16 mesures selon la phrase musicale.",
    targets: ['waveform-A', 'hotcues-A'],
    view: { mobileTab: 'A' },
    validate: ({ state }) => {
      if (!bothLoaded(state)) return false;
      const cut = state.decks.A.hotCues[0];
      return cut != null && cut > 0.05 && cut <= 30.1;
    },
    demoLabel: 'POSER LE REPÈRE 0–30 S',
    demo: demoQuickMark,
  },
  {
    id: 'quick-tempo',
    title: 'Caler les tempos pour rester dans le temps',
    instruction:
      'Compare les BPM dans BEATMATCH / SYNC. Appuie sur SYNC du deck B (ou règle le PITCH fader jusqu’à Δ BPM = 0,00). MASTER TEMPO est activé pour conserver la hauteur.',
    criterion: 'Tempos alignés : SYNC actif ou Δ BPM ≈ 0.',
    hint: 'Les deux morceaux démarrent à 0 s : tu peux les lancer ensemble, Aurora en silence derrière le crossfader, pour basculer sans décalage.',
    targets: ['beatmatch', 'sync-B'],
    view: { mobileTab: 'MIX' },
    validate: ({ state }) => bothLoaded(state) && tempoAligned(state),
    demoLabel: 'ALIGNER LES TEMPOS (SYNC)',
    demo: demoAlignTempo,
  },
  {
    id: 'quick-transition',
    title: 'Basculer sur Aurora dans les 30 premières secondes',
    instruction:
      'Sur le hot cue 1 (dans les 30 premières secondes), lance Aurora et bascule le CROSSFADER vers B (ou CUT B). Optionnel : active ECHO ou REVERB sur A avant la coupe pour une queue courte.',
    criterion: 'Crossfader à droite (ou CUT B), Aurora lancée, repère posé dans 0–30 s.',
    hint: 'Évite un fondu linéaire long entre deux versions au même thème vocal : coupe ou swap court, avec un FX bref.',
    targets: ['crossfader', 'cut-b'],
    view: { mobileTab: 'MIX' },
    validate: ({ state, flags }) => {
      if (!bothLoaded(state) || state.master.crossfader < 0.85 || !flags.bStarted) return false;
      const cut = state.decks.A.hotCues[0];
      return cut != null && cut > 0.05 && cut <= 30.1;
    },
    demoLabel: 'SIMULER LA COUPE (ECHO + CUT B)',
    demo: demoQuickTransition,
  },
  {
    id: 'quick-review',
    title: 'Écoute comparative avant / après',
    instruction:
      "Reviens brièvement sur A (CUT A) puis sur B (CUT B) pour comparer. Coupe les FX et vérifie qu'Aurora reste calée et que la LED CLIP est éteinte.",
    criterion: 'A et B écoutés, crossfader sur B, FX coupés, master non muet.',
    hint: 'Si tu entends encore Standard ou une queue d’effet, coupe le FX ou baisse le fader de A.',
    targets: ['crossfader', 'cut-a', 'cut-b', 'master'],
    view: { mobileTab: 'MIX' },
    validate: ({ state, flags }) =>
      bothLoaded(state) &&
      flags.heardA &&
      flags.heardB &&
      flags.bStarted &&
      state.master.crossfader >= 0.85 &&
      !state.master.muted &&
      noFxEnabled(state),
    demoLabel: 'FAIRE L’ÉCOUTE COMPARATIVE',
    demo: demoCompareFinal,
  },
];

const fullSteps: TutorialStep[] = [
  {
    id: 'full-markers',
    title: 'Charger et baliser toute la musique',
    instruction:
      "Place Standard sur A et Aurora sur B. Zoome les waveforms et pose tes hot cues aux points clés : intro/groove, break, drop, outro. La démo place les repères suggérés sur les deux decks pour préparer la transformation complète.",
    criterion: 'Deux morceaux chargés et au moins un hot cue posé sur chaque deck.',
    hint: 'Désactive QUANT si tu veux placer un repère libre ; active-le pour caler sur la grille de temps.',
    targets: ['hotcues-A', 'hotcues-B', 'waveform-A', 'waveform-B', 'loader', 'queue'],
    view: { mobileTab: 'A', dockTab: 'queue' },
    validate: ({ state }) =>
      bothLoaded(state) &&
      state.decks.A.hotCues[0] != null &&
      state.decks.B.hotCues[0] != null,
    demoLabel: 'CHARGER + POSER LES REPÈRES',
    demo: demoFullMarkers,
  },
  {
    id: 'full-tempo',
    title: 'Caler les tempos et préserver la tonalité',
    instruction:
      'Vérifie les BPM dans BEATMATCH / SYNC. Active SYNC sur B ou aligne le PITCH ; MASTER TEMPO conserve la hauteur de la voix quand la vitesse change.',
    criterion: 'Tempos alignés : SYNC actif ou Δ BPM ≈ 0.',
    hint: 'Les témoins de phase indiquent EN PHASE ou DÉCALAGE ; les boutons NUDGE corrigent manuellement.',
    targets: ['beatmatch', 'sync-B', 'master-tempo-B'],
    view: { mobileTab: 'MIX' },
    validate: ({ state }) => bothLoaded(state) && tempoAligned(state),
    demoLabel: 'ALIGNER LES TEMPOS + MASTER TEMPO',
    demo: demoAlignTempo,
  },
  {
    id: 'full-intro',
    title: 'Intro et montée : Standard seul',
    instruction:
      'Crossfader à gauche (CUT A), lance Standard depuis 0 s. Vérifie le niveau master et garde Aurora prête sur son repère de break.',
    criterion: 'Standard lancé, crossfader à gauche et master audible.',
    hint: 'Si tu as besoin de temps, une boucle AUTO LOOP 4/8 se relâche avec EXIT.',
    targets: ['play-A', 'crossfader', 'cut-a', 'volume-A'],
    view: { mobileTab: 'A' },
    validate: ({ state, flags }) =>
      bothLoaded(state) &&
      flags.aStarted &&
      state.master.crossfader <= 0.05 &&
      !state.master.muted &&
      state.decks.A.volume > 0.2,
    demoLabel: 'ÉCOUTER L’INTRO (STANDARD SEUL)',
    demo: demoFullIntro,
  },
  {
    id: 'full-prepare',
    title: 'Préparer le point de bascule (EQ + FX)',
    instruction:
      "Place Aurora sur son break (repère 3). Sur Standard, baisse LOW ou active KILL LOW pour préparer un échange de basses, et active ECHO (ou REVERB) pour lisser la sortie.",
    criterion: 'Repères posés sur Aurora + LOW baissé/KILL LOW ou ECHO/REVERB actif sur A.',
    hint: 'Ces réglages se préparent avant le temps fort : pendant le swap, un seul gros son et une seule voix à la fois.',
    targets: ['eq-A', 'kill-low-A', 'fx-strip-A', 'waveform-B'],
    view: { mobileTab: 'A' },
    validate: ({ state }) =>
      bothLoaded(state) &&
      state.decks.B.hotCues[0] != null &&
      (lowSwappedOn(state, 'A') || fxEnabledOn(state, 'A', ['echo', 'reverb'])),
    demoLabel: 'PRÉPARER LOW + ECHO',
    demo: demoFullPrepareSwap,
  },
  {
    id: 'full-drop',
    title: 'Drop swap / echo-out vers Aurora',
    instruction:
      "Sur le break / temps fort choisi (BAR n · temps), lance Aurora et bascule le CROSSFADER vers B (ou CUT B). Laisse l'ECHO de A s'éteindre puis coupe le FX.",
    criterion: 'Crossfader sur B, Aurora lancée et sortie travaillée (FX ou EQ).',
    hint: 'La banque 1 · BEAT / TEXTURE propose BEAT REP., ROLL et LOOP ROLL pour un fill court avant la bascule.',
    targets: ['crossfader', 'cut-b', 'fx-bank'],
    view: { mobileTab: 'MIX' },
    validate: ({ state, flags }) =>
      bothLoaded(state) &&
      state.master.crossfader >= 0.85 &&
      flags.bStarted &&
      (flags.fxTriggered || lowSwappedOn(state, 'A')),
    demoLabel: 'SIMULER LE DROP SWAP',
    demo: demoFullDropSwap,
  },
  {
    id: 'full-levels',
    title: 'Gérer les pics de volume',
    instruction:
      "Compare le niveau et la brillance d'Aurora par rapport à Standard. Baisse le MASTER sous 80 % et ajuste GAIN / VOLUME de la voie B si besoin ; la LED CLIP doit rester éteinte.",
    criterion: 'Master sous 80 %, non muet, Aurora chargée avec GAIN B ≤ 0 dB (≤ 1,0).',
    hint: 'Les deux mixes peuvent avoir des niveaux et des aigus différents : équilibre avec GAIN, VOLUME, HIGH et le FILTRE.',
    targets: ['master', 'channel-B', 'eq-B'],
    view: { mobileTab: 'MIX' },
    validate: ({ state }) =>
      bothLoaded(state) &&
      !state.master.muted &&
      state.master.volume < 0.8 &&
      state.decks.B.gain <= 1.0 &&
      state.decks.B.volume > 0.2,
    demoLabel: 'RÉGLER MASTER + GAIN',
    demo: demoFullLevels,
  },
  {
    id: 'full-outro',
    title: 'Dérouler jusqu’à l’outro d’Aurora',
    instruction:
      "Coupe les FX, mets Standard en pause (ou volume 0) et laisse Aurora se dérouler jusqu'à la fin. Tu peux prolonger l'outro avec AUTO LOOP 8/16, ou finir avec un court REVERB / fondu.",
    criterion: 'Standard arrêté, crossfader sur B, aucun FX actif, master non muet.',
    hint: 'En cas d’urgence, PANIC coupe immédiatement les decks et les effets.',
    targets: ['play-B', 'channel-B', 'loop-B', 'crossfader', 'cut-b'],
    view: { mobileTab: 'B' },
    validate: ({ state, flags }) =>
      bothLoaded(state) &&
      flags.bStarted &&
      !state.decks.A.playing &&
      state.master.crossfader >= 0.85 &&
      !state.master.muted &&
      noFxEnabled(state),
    demoLabel: 'PRÉPARER LA SORTIE PROPRE',
    demo: demoFullOutro,
  },
];

const thirdSteps: TutorialStep[] = [
  {
    id: 'tri-load',
    title: 'Charger Pirate Drop et Korean',
    instruction:
      "Charge Pirate Drop sur le deck A et Korean sur le deck B. La démo charge les fichiers du projet (song/…), ou réutilise tes morceaux déjà importés s'ils sont absents.",
    criterion: 'Deux morceaux prêts sont chargés sur les decks A et B.',
    hint: "Sur mobile, l'onglet FILE permet d'importer plusieurs fichiers ; le bouton « ＋ FICHIERS LOCAUX » du guide fonctionne aussi.",
    targets: ['loader', 'queue'],
    view: { mobileTab: 'QUEUE', dockTab: 'queue' },
    validate: ({ state }) => bothLoaded(state),
    demoLabel: 'CHARGER PIRATE DROP + KOREAN',
    demo: async (ctx) => {
      await demoLoadPair(ctx.pairId);
    },
  },
  {
    id: 'tri-levels',
    title: 'Équilibrer les niveaux et écouter',
    instruction:
      'Écoute Pirate Drop puis Korean depuis le début (CUT A / CUT B ou crossfader). Garde les faders de voie autour de 85 %, le MASTER sous 90 % et vérifie que la LED CLIP reste éteinte.',
    criterion: 'Les deux morceaux ont été écoutés, master audible et sans clipping.',
    hint: 'Pré-écoute : bouton CUE de la voie (PFL) + knob CUE/MASTER vers CUE, ou SPLIT CUE ON (gauche = CUE, droite = MASTER).',
    targets: ['master', 'crossfader', 'cut-a', 'cut-b'],
    view: { mobileTab: 'MIX' },
    validate: ({ state, flags }) =>
      bothLoaded(state) &&
      flags.heardA &&
      flags.heardB &&
      !state.master.muted &&
      state.master.volume > 0.25 &&
      state.master.volume <= 0.9 &&
      state.decks.A.volume > 0.2 &&
      state.decks.B.volume > 0.2,
    demoLabel: 'NORMALISER + ÉCOUTER A / B',
    demo: demoLevelsAndListen,
  },
  {
    id: 'tri-tempo',
    title: 'Caler les tempos et préserver la tonalité',
    instruction:
      'Compare les BPM dans BEATMATCH / SYNC. Appuie sur SYNC de B (ou règle le PITCH fader). Active MASTER TEMPO pour conserver la hauteur quand le tempo change.',
    criterion: 'Tempos alignés : SYNC actif ou Δ BPM ≈ 0.',
    hint: 'Pirate Drop et Korean n’ont pas le même BPM ni la même tonalité : corrige le BPM avec ÷2 / ×2 ou BPM ORIG. si la détection est ambiguë.',
    targets: ['beatmatch', 'sync-B', 'master-tempo-B'],
    view: { mobileTab: 'MIX' },
    validate: ({ state }) => bothLoaded(state) && tempoAligned(state),
    demoLabel: 'ALIGNER LES TEMPOS + MASTER TEMPO',
    demo: demoAlignTempo,
  },
  {
    id: 'tri-mark',
    title: 'Repérer la sortie et l’entrée',
    instruction:
      "Sur Pirate Drop (A), place le hot cue 1 sur la fin du break / le moment de sortie. Sur Korean (B), place le hot cue 1 sur le premier temps de l'entrée. La démo pose les repères suggérés.",
    criterion: 'Hot cue 1 posé sur les deux decks (A et B).',
    hint: 'Repères suggérés : break/sortie de Pirate Drop et début de Korean, calés sur la grille de mesures.',
    targets: ['waveform-A', 'hotcues-A', 'waveform-B', 'hotcues-B'],
    view: { mobileTab: 'A' },
    validate: ({ state }) =>
      bothLoaded(state) &&
      state.decks.A.hotCues[0] != null &&
      state.decks.B.hotCues[0] != null,
    demoLabel: 'POSER LES REPÈRES SUGGÉRÉS',
    demo: demoThirdMark,
  },
  {
    id: 'tri-transition',
    title: 'Fondu propre avec échange de basses',
    instruction:
      "Lance Korean (B) un peu avant la fin de phrase, règle la COURBE du crossfader sur FONDU, baisse progressivement LOW (ou KILL LOW) sur Pirate Drop (A), puis amène le CROSSFADER vers B sur plusieurs mesures (8 à 16 temps). Optionnel : ECHO court sur A pour lisser la sortie.",
    criterion: 'Crossfader sur B, Korean lancée, basses échangées (LOW/KILL) ou FX de sortie utilisé.',
    hint: 'Évite CUT B pour ce morceau : privilégie un fondu progressif (courbe FONDU), un échange de basses et une queue d’écho plutôt qu’une coupe sèche.',
    targets: ['crossfader', 'cut-b', 'eq-A'],
    view: { mobileTab: 'MIX' },
    validate: ({ state, flags }) =>
      bothLoaded(state) &&
      state.master.crossfader >= 0.85 &&
      flags.bStarted &&
      (lowSwappedOn(state, 'A') || flags.fxTriggered),
    demoLabel: 'SIMULER LA TRANSITION PROPRE',
    demo: demoThirdTransition,
  },
  {
    id: 'tri-outro',
    title: 'Vérifier la sortie propre',
    instruction:
      "Coupe les FX, mets Pirate Drop en pause et laisse Korean continuer. Vérifie le niveau master et la LED CLIP, puis termine sur Korean (fondu court ou fin naturelle).",
    criterion: 'Pirate Drop arrêté, crossfader sur B, aucun FX actif, master non muet.',
    hint: 'En cas d’urgence, PANIC coupe immédiatement les decks et les effets.',
    targets: ['master', 'crossfader', 'cut-b', 'channel-B'],
    view: { mobileTab: 'MIX' },
    validate: ({ state, flags }) =>
      bothLoaded(state) &&
      flags.bStarted &&
      !state.decks.A.playing &&
      state.master.crossfader >= 0.85 &&
      !state.master.muted &&
      noFxEnabled(state),
    demoLabel: 'PRÉPARER LA SORTIE PROPRE',
    demo: demoThirdOutro,
  },
];

const SAKURA_WARNING =
  "Les deux versions partagent le même thème vocal et des structures proches : un fondu linéaire long paraîtra vite brouillon. Privilégie un repérage sur temps fort (BAR · temps), une coupe/swap court, l'EQ (LOW/MID) et un FX bref (ECHO/REVERB).";

const THIRD_WARNING =
  "Pirate Drop et Korean n'ont ni le même tempo ni la même tonalité : calibre les BPM (SYNC/PITCH + MASTER TEMPO), privilégie un fondu progressif (courbe FONDU sur 8 à 16 temps) avec échange de basses (LOW/KILL) et une queue d'écho plutôt qu'une coupe sèche, et surveille la LED CLIP.";

export const TUTORIAL_PATHS: TutorialPath[] = [
  {
    id: 'quick',
    pairId: 'sakura',
    label: '30 S',
    sub: '0–30 s · Standard → Aurora',
    durationLabel: '0–30 s',
    warning: SAKURA_WARNING,
    steps: quickSteps,
    finalDemoLabel: 'DÉMO : TRANSFORMATION DES 30 PREMIÈRES SECONDES',
    finalDemo: demoFinalQuick,
  },
  {
    id: 'full',
    pairId: 'sakura',
    label: 'COMPLET',
    sub: 'Toute la musique → Aurora',
    durationLabel: 'Morceau entier',
    warning: SAKURA_WARNING,
    steps: fullSteps,
    finalDemoLabel: 'DÉMO : TRANSFORMATION COMPLÈTE VERS AURORA',
    finalDemo: demoFinalFull,
  },
  {
    id: 'pirateKorean',
    pairId: 'pirateKorean',
    label: 'PIRATE → KOREAN',
    sub: 'Transition propre',
    durationLabel: 'Extrait de transition',
    warning: THIRD_WARNING,
    steps: thirdSteps,
    finalDemoLabel: 'DÉMO : TRANSITION PIRATE DROP → KOREAN',
    finalDemo: demoFinalThird,
  },
];

export function getTutorialPath(id: TutorialPathId): TutorialPath {
  return TUTORIAL_PATHS.find((p) => p.id === id) ?? TUTORIAL_PATHS[0];
}
