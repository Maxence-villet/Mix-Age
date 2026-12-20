/**
 * Cache mémoire borné des tampons audio décodés.
 *
 * L'import décode une fois le fichier (à la fréquence du contexte audio) pour
 * l'analyse ; si le morceau est chargé ensuite sur un deck, on réutilise ce
 * tampon au lieu de décoder une seconde fois. Le tampon est consommé (retiré du
 * cache) au chargement pour ne jamais dupliquer inutilement la mémoire.
 *
 * Budget volontairement modeste sur mobile (RAM plus contrainte).
 */

interface CacheEntry {
  buffer: AudioBuffer;
  seconds: number;
}

function isHandheld(): boolean {
  try {
    const coarse = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const touch = typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0;
    return coarse && touch;
  } catch {
    return false;
  }
}

const MAX_ENTRIES = isHandheld() ? 2 : 4;
const MAX_SECONDS = isHandheld() ? 280 : 900;

const cache = new Map<string, CacheEntry>();
let totalSeconds = 0;

export function putDecoded(key: string, buffer: AudioBuffer): void {
  if (!key || !buffer || buffer.length === 0) return;
  const seconds = buffer.duration;
  // Un morceau plus long que le budget complet n'est pas mis en cache.
  if (seconds > MAX_SECONDS) return;
  removeDecoded(key);
  cache.set(key, { buffer, seconds });
  totalSeconds += seconds;
  while (cache.size > MAX_ENTRIES || totalSeconds > MAX_SECONDS) {
    const first = cache.keys().next().value as string | undefined;
    if (first === undefined) break;
    removeDecoded(first);
  }
}

export function peekDecoded(key: string, sampleRate: number): AudioBuffer | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Math.abs(entry.buffer.sampleRate - sampleRate) > 1) return null;
  return entry.buffer;
}

/** Récupère le tampon décodé et le retire du cache (il sera transféré au deck). */
export function takeDecoded(key: string, sampleRate: number): AudioBuffer | null {
  const buffer = peekDecoded(key, sampleRate);
  if (buffer) removeDecoded(key);
  return buffer;
}

export function removeDecoded(key: string): void {
  const entry = cache.get(key);
  if (!entry) return;
  cache.delete(key);
  totalSeconds = Math.max(0, totalSeconds - entry.seconds);
}

export function clearDecoded(): void {
  cache.clear();
  totalSeconds = 0;
}
