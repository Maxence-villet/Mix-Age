import { memo } from 'react';
import { clamp } from '../types';
import type { DeckId } from '../types';
import { useAppStore } from '../state/store';
import { Knob } from './Knob';
import { formatBeats } from '../utils/format';

const AUTO_LOOPS = [0.5, 1, 2, 4, 8, 16, 32];

export const LoopControls = memo(function LoopControls({ deckId }: { deckId: DeckId }) {
  const hasTrack = useAppStore((s) => !!s.decks[deckId].trackId);
  const loop = useAppStore((s) => s.decks[deckId].loop);
  const lastLoop = useAppStore((s) => s.decks[deckId].lastLoop);
  const loopIn = useAppStore((s) => s.decks[deckId].loopIn);
  const quantize = useAppStore((s) => s.decks[deckId].quantize);
  const track = useAppStore((s) => s.tracks.find((t) => t.id === s.decks[deckId].trackId) ?? null);
  const toggleAutoLoop = useAppStore((s) => s.toggleAutoLoop);
  const setLoopIn = useAppStore((s) => s.setLoopIn);
  const setLoopOut = useAppStore((s) => s.setLoopOut);
  const reloop = useAppStore((s) => s.reloop);
  const exitLoop = useAppStore((s) => s.exitLoop);
  const loopMove = useAppStore((s) => s.loopMove);
  const loopScale = useAppStore((s) => s.loopScale);
  const setLoopBeats = useAppStore((s) => s.setLoopBeats);
  const toggleQuantize = useAppStore((s) => s.toggleQuantize);

  const active = !!loop?.active;
  const beatDur = track && track.bpm > 0 ? 60 / track.bpm : 0.5;
  const loopLen = loop ? loop.end - loop.start : 0;
  const currentBeats = loop?.beats ?? (active ? clamp(loopLen / beatDur, 0.0625, 32) : 1);

  return (
    <div className="loop-section" data-guide={`loop-${deckId}`}>
      <div className="section-head">
        <span className="section-label">LOOP</span>
        <button
          type="button"
          className={`chip tiny ${quantize ? 'active' : ''}`}
          onClick={() => toggleQuantize(deckId)}
          title="Quantification : cale les boucles et hot cues sur la grille de temps"
        >
          QUANT
        </button>
      </div>

      <div className="loop-beats">
        {AUTO_LOOPS.map((b) => (
          <button
            key={b}
            type="button"
            className={`loop-beat-btn ${active && loop?.beats === b ? 'active' : ''}`}
            disabled={!hasTrack}
            onClick={() => toggleAutoLoop(deckId, b)}
            title={`Auto-loop de ${formatBeats(b)} temps (recliquer pour désactiver)`}
          >
            {formatBeats(b)}
          </button>
        ))}
      </div>

      <div className="loop-manual">
        <button
          type="button"
          className={`btn small ${loopIn != null ? 'active warn' : ''}`}
          onClick={() => setLoopIn(deckId)}
          disabled={!hasTrack}
          title="Placer le point IN à la position actuelle"
        >
          IN
        </button>
        <button
          type="button"
          className="btn small"
          onClick={() => setLoopOut(deckId)}
          disabled={!hasTrack}
          title="Placer le point OUT à la position actuelle et activer la boucle"
        >
          OUT
        </button>
        <button
          type="button"
          className={`btn small ${active ? 'active' : ''}`}
          onClick={() => reloop(deckId)}
          disabled={!lastLoop}
          title="Relancer la dernière boucle"
        >
          RELOOP
        </button>
        <button
          type="button"
          className="btn small danger"
          onClick={() => exitLoop(deckId)}
          disabled={!active}
          title="Sortir de la boucle"
        >
          EXIT
        </button>
      </div>

      <div className="loop-adjust">
        <div className="loop-adjust-btns">
          <button type="button" className="btn small" onClick={() => loopMove(deckId, -1)} disabled={!active} title="Déplacer la boucle vers l'arrière">
            ◀ LOOP
          </button>
          <button type="button" className="btn small" onClick={() => loopScale(deckId, 0.5)} disabled={!active} title="Diviser la longueur par 2">
            ÷2
          </button>
          <button type="button" className="btn small" onClick={() => loopScale(deckId, 2)} disabled={!active} title="Doubler la longueur">
            ×2
          </button>
          <button type="button" className="btn small" onClick={() => loopMove(deckId, 1)} disabled={!active} title="Déplacer la boucle vers l'avant">
            LOOP ▶
          </button>
        </div>
        <div className="loop-knob-row">
          <Knob
            value={currentBeats}
            min={0.0625}
            max={32}
            defaultValue={1}
            log
            onChange={(v) => setLoopBeats(deckId, v)}
            label="LONGUEUR"
            format={(v) => (active ? `${formatBeats(v)} t.` : '—')}
            size={44}
            color="#7dff6b"
            disabled={!active}
            title="Molette / glisser : ajuster la longueur de la boucle (en temps)"
          />
          <div className="loop-info">
            <div className="loop-info-main">
              {active ? `${formatBeats(currentBeats)} TEMPS` : lastLoop ? 'BOUCLE MÉMORISÉE' : 'AUCUNE BOUCLE'}
            </div>
            <div className="loop-info-sub">
              {active && loop
                ? `${loopLen.toFixed(2)} s · ${loop.start.toFixed(2)} → ${loop.end.toFixed(2)} s`
                : 'AUTO LOOP ou IN / OUT'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
