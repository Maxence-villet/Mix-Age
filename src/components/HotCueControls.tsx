import { memo, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { HOT_CUE_COLORS } from '../types';
import type { DeckId } from '../types';
import { useAppStore } from '../state/store';
import { formatTime } from '../utils/format';

/**
 * 8 hot cues colorés : appui = définir / rappeler, appui long (600 ms) ou clic droit = effacer.
 */
export const HotCueControls = memo(function HotCueControls({ deckId }: { deckId: DeckId }) {
  const hotCues = useAppStore((s) => s.decks[deckId].hotCues);
  const hasTrack = useAppStore((s) => !!s.decks[deckId].trackId);
  const hotCueTap = useAppStore((s) => s.hotCueTap);
  const hotCueClear = useAppStore((s) => s.hotCueClear);
  const hotCueClearAll = useAppStore((s) => s.hotCueClearAll);
  const timersRef = useRef<Record<number, number>>({});
  const longRef = useRef<Record<number, boolean>>({});

  const down = (idx: number) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!hasTrack) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    longRef.current[idx] = false;
    const t = window.setTimeout(() => {
      longRef.current[idx] = true;
      delete timersRef.current[idx];
      if (useAppStore.getState().decks[deckId].hotCues[idx] != null) {
        hotCueClear(deckId, idx);
      }
    }, 600);
    timersRef.current[idx] = t;
  };

  const up = (idx: number) => () => {
    const t = timersRef.current[idx];
    if (t) {
      window.clearTimeout(t);
      delete timersRef.current[idx];
    }
    if (!hasTrack) return;
    if (!longRef.current[idx]) hotCueTap(deckId, idx);
    longRef.current[idx] = false;
  };

  const cancel = (idx: number) => () => {
    const t = timersRef.current[idx];
    if (t) {
      window.clearTimeout(t);
      delete timersRef.current[idx];
    }
    longRef.current[idx] = false;
  };

  const anySet = hotCues.some((v) => v != null);

  return (
    <div className="hotcues" data-guide={`hotcues-${deckId}`}>
      <div className="section-head">
        <span className="section-label">HOT CUES</span>
        <button
          type="button"
          className="chip tiny"
          onClick={() => hotCueClearAll(deckId)}
          disabled={!anySet}
          title="Effacer tous les hot cues"
        >
          EFFACER
        </button>
      </div>
      <div className="hotcue-grid">
        {hotCues.map((t, idx) => (
          <button
            key={idx}
            type="button"
            className={`hotcue ${t != null ? 'set' : ''}`}
            style={{ ['--hc' as string]: HOT_CUE_COLORS[idx] }}
            disabled={!hasTrack}
            onPointerDown={down(idx)}
            onPointerUp={up(idx)}
            onPointerCancel={cancel(idx)}
            onLostPointerCapture={cancel(idx)}
            onContextMenu={(e) => {
              e.preventDefault();
              if (hasTrack) hotCueClear(deckId, idx);
            }}
            title={
              t != null
                ? `Hot cue ${idx + 1} : ${t.toFixed(2)} s — appui long / clic droit pour effacer`
                : `Définir le hot cue ${idx + 1} à la position actuelle`
            }
          >
            <span className="hotcue-num">{idx + 1}</span>
            <span className="hotcue-time">{t != null ? formatTime(t, false) : '—'}</span>
          </button>
        ))}
      </div>
    </div>
  );
});
