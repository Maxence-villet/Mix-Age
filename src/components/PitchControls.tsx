import { memo, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { DECK_COLORS, PITCH_RANGES } from '../types';
import type { DeckId } from '../types';
import { useAppStore } from '../state/store';
import { Fader } from './Fader';
import { formatPitchPercent } from '../utils/format';

export const PitchControls = memo(function PitchControls({ deckId }: { deckId: DeckId }) {
  const pitchPos = useAppStore((s) => s.decks[deckId].pitchPos);
  const pitchRange = useAppStore((s) => s.decks[deckId].pitchRange);
  const masterTempo = useAppStore((s) => s.decks[deckId].masterTempo);
  const track = useAppStore((s) => s.tracks.find((t) => t.id === s.decks[deckId].trackId) ?? null);
  const setPitchPos = useAppStore((s) => s.setPitchPos);
  const setPitchRange = useAppStore((s) => s.setPitchRange);
  const toggleMasterTempo = useAppStore((s) => s.toggleMasterTempo);
  const pitchBend = useAppStore((s) => s.pitchBend);
  const setDeckBpm = useAppStore((s) => s.setDeckBpm);

  const accent = DECK_COLORS[deckId];
  const pitchPercent = pitchPos * pitchRange;

  const [editingBpm, setEditingBpm] = useState(false);
  const [bpmInput, setBpmInput] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (editingBpm) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editingBpm]);

  const startEdit = () => {
    if (!track) return;
    setBpmInput(track.bpm > 0 ? track.bpm.toFixed(2) : '');
    setEditingBpm(true);
  };
  const commit = () => {
    const v = parseFloat(bpmInput.replace(',', '.'));
    if (isFinite(v) && v > 0) setDeckBpm(deckId, v);
    setEditingBpm(false);
  };

  const bendDown = (dir: -1 | 1) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    pitchBend(deckId, dir, true);
  };
  const bendUp = (dir: -1 | 1) => () => pitchBend(deckId, dir, false);

  return (
    <div className="pitch-panel" data-guide={`pitch-${deckId}`}>
      <div className="pitch-main">
        <div className="pitch-fader-wrap">
          <div className="section-label">PITCH</div>
          <Fader
            value={(pitchPos + 1) / 2}
            onChange={(n) => setPitchPos(deckId, n * 2 - 1)}
            bipolar
            defaultValue={0.5}
            color={accent}
            ariaLabel={`Pitch deck ${deckId}`}
            className="pitch-fader"
            thumbWidth={26}
          />
          <div className="pitch-percent" style={{ color: pitchPercent === 0 ? 'var(--text)' : accent }}>
            {formatPitchPercent(pitchPercent)}
          </div>
        </div>

        <div className="pitch-side">
          <div className="pitch-ranges">
            {PITCH_RANGES.map((r) => (
              <button
                key={r}
                type="button"
                className={`chip range-chip ${pitchRange === r ? 'active' : ''}`}
                onClick={() => setPitchRange(deckId, r)}
                title={`Plage de réglage ±${r} %`}
              >
                {r === 100 ? '±100' : `±${r}`}
              </button>
            ))}
          </div>

          <button
            type="button"
            className={`btn mt-btn ${masterTempo ? 'active' : ''}`}
            onClick={() => toggleMasterTempo(deckId)}
            data-guide={`master-tempo-${deckId}`}
            title="MASTER TEMPO : modifie la vitesse sans modifier la hauteur (WSOLA). Désactivé, le pitch change avec la vitesse."
          >
            MASTER TEMPO
          </button>

          <div className="bend-row">
            <button
              type="button"
              className="btn bend-btn"
              onPointerDown={bendDown(-1)}
              onPointerUp={bendUp(-1)}
              onPointerCancel={bendUp(-1)}
              onLostPointerCapture={bendUp(-1)}
              title="Pitch bend − (maintenir)"
            >
              − BEND
            </button>
            <button
              type="button"
              className="btn bend-btn"
              onPointerDown={bendDown(1)}
              onPointerUp={bendUp(1)}
              onPointerCancel={bendUp(1)}
              onLostPointerCapture={bendUp(1)}
              title="Pitch bend + (maintenir)"
            >
              BEND +
            </button>
          </div>
        </div>
      </div>

      <div className="bpm-edit-row" data-guide={`bpm-${deckId}`}>
        <span className="bpm-edit-label">BPM ORIG.</span>
        {editingBpm ? (
          <input
            ref={inputRef}
            className="bpm-input"
            type="number"
            step="0.01"
            inputMode="decimal"
            value={bpmInput}
            onChange={(e) => setBpmInput(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit();
              if (e.key === 'Escape') setEditingBpm(false);
            }}
          />
        ) : (
          <button
            type="button"
            className="bpm-edit-value"
            onClick={startEdit}
            disabled={!track}
            title="Cliquer pour saisir le BPM manuellement"
          >
            {track && track.bpm > 0 ? track.bpm.toFixed(2) : '—'}
          </button>
        )}
        <button
          type="button"
          className="chip tiny"
          onClick={() => track && track.bpm > 0 && setDeckBpm(deckId, track.bpm / 2)}
          disabled={!track || track.bpm <= 0}
          title="Diviser le BPM par 2 (correction demi-tempo)"
        >
          ÷2
        </button>
        <button
          type="button"
          className="chip tiny"
          onClick={() => track && track.bpm > 0 && setDeckBpm(deckId, track.bpm * 2)}
          disabled={!track || track.bpm <= 0}
          title="Multiplier le BPM par 2 (correction double-tempo)"
        >
          ×2
        </button>
      </div>
    </div>
  );
});
