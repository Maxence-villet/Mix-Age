import type { TrackItem } from '../types';
import type { TutorialPairId } from './types';

export type TutorialRole = 'a' | 'b';

export interface TutorialAsset {
  role: TutorialRole;
  /** Nom de fichier utilisé lors de l'import (et affiché dans la file). */
  name: string;
  /** Chemin relatif à la base de l'application (public/song/...). */
  path: string;
  label: string;
  matches: (filename: string) => boolean;
  /** Durée de référence et repères indicatifs (secondes) pour les presets. */
  refDuration: number;
  markers: number[];
}

export interface TutorialPairDef {
  id: TutorialPairId;
  label: string;
  a: TutorialAsset;
  b: TutorialAsset;
}

const isAuroraName = (name: string): boolean => /aurora/i.test(name) || /409208/.test(name);
const isPirateName = (name: string): boolean => /pirate/i.test(name);
const isKoreanName = (name: string): boolean => /korean/i.test(name);

/**
 * Paires de morceaux utilisées par les didacticiels. Les fichiers de référence
 * sont servis depuis `public/song/` lorsqu'ils sont présents dans le projet ;
 * sinon le guide bascule sur les morceaux importés localement par l'utilisateur.
 */
export const TUTORIAL_PAIRS: Record<TutorialPairId, TutorialPairDef> = {
  sakura: {
    id: 'sakura',
    label: 'Rave Sakura',
    a: {
      role: 'a',
      name: 'mirai_soundworks-rave-sakura-408921.mp3',
      path: 'song/mirai_soundworks-rave-sakura-408921.mp3',
      label: 'Rave Sakura (Standard)',
      matches: (name) => (/rave[-_ ]?sakura/i.test(name) && !isAuroraName(name)) || /408921/.test(name),
      refDuration: 114.52,
      // groove, break, drop final, outro
      markers: [7, 74, 86, 110],
    },
    b: {
      role: 'b',
      name: 'mirai_soundworks-rave-sakura-aurora-mix-409208.mp3',
      path: 'song/mirai_soundworks-rave-sakura-aurora-mix-409208.mp3',
      label: 'Rave Sakura (Aurora Mix)',
      matches: (name) => isAuroraName(name),
      refDuration: 122.07,
      // entrée, montée, break, drop final, outro
      markers: [3, 30, 53, 94, 116],
    },
  },
  pirateKorean: {
    id: 'pirateKorean',
    label: 'Pirate Drop → Korean',
    a: {
      role: 'a',
      name: 'Pirate Drop.mp3',
      path: 'song/Pirate Drop.mp3',
      label: 'Pirate Drop',
      matches: (name) => isPirateName(name),
      refDuration: 208.77,
      // intro, milieu, break/sortie, drop, outro
      markers: [3, 100, 142, 158, 196],
    },
    b: {
      role: 'b',
      name: 'Korean.mp3',
      path: 'song/Korean.mp3',
      label: 'Korean',
      matches: (name) => isKoreanName(name),
      refDuration: 133.2,
      // entrée, montée, break, drop final, outro
      markers: [1, 40, 67, 96, 124],
    },
  },
};

export function getTutorialPair(pairId: TutorialPairId): TutorialPairDef {
  return TUTORIAL_PAIRS[pairId];
}

export function getTutorialAsset(pairId: TutorialPairId, role: TutorialRole): TutorialAsset {
  const pair = TUTORIAL_PAIRS[pairId];
  return role === 'a' ? pair.a : pair.b;
}

export function matchRoleInPair(filename: string, pairId: TutorialPairId): TutorialRole | null {
  const pair = TUTORIAL_PAIRS[pairId];
  if (pair.a.matches(filename)) return 'a';
  if (pair.b.matches(filename)) return 'b';
  return null;
}

export function matchAnyRole(filename: string): { pairId: TutorialPairId; role: TutorialRole } | null {
  for (const pair of Object.values(TUTORIAL_PAIRS)) {
    if (pair.a.matches(filename)) return { pairId: pair.id, role: 'a' };
    if (pair.b.matches(filename)) return { pairId: pair.id, role: 'b' };
  }
  return null;
}

export function roleOfTrack(track: TrackItem | null | undefined): TutorialRole | null {
  if (!track) return null;
  return matchAnyRole(track.name)?.role ?? null;
}

export function findAssetTrack(tracks: TrackItem[], pairId: TutorialPairId, role: TutorialRole): TrackItem | null {
  const asset = getTutorialAsset(pairId, role);
  return tracks.find((t) => asset.matches(t.name) && t.status !== 'error') ?? null;
}

/** URL absolue construite à partir de la base courante (dev, GH Pages, sous-chemin…). */
export function resolveTutorialAssetUrl(relativePath: string): string {
  if (typeof document === 'undefined') return relativePath;
  return new URL(relativePath, document.baseURI).href;
}
