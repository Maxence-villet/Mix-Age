import { useRef } from 'react';
import { DECK_COLORS, clamp, frac } from '../types';
import { useAppStore } from '../state/store';
import { getEngine } from '../audio/engine';
import { useRaf } from '../hooks';
import { formatBpmValue } from '../utils/format';

function NudgeButton({ deckId, dir }: { deckId: 'A' | 'B'; dir: -1 | 1 }) {
  const pitchBend = useAppStore((s) => s.pitchBend);
  const color = DECK_COLORS[deckId];
  return (
    <button
      type="button"
      className="btn small nudge-btn"
      style={{ ['--nudge-color' as string]: color }}
      onPointerDown={(e) => {
        e.preventDefault();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        pitchBend(deckId, dir, true);
      }}
      onPointerUp={() => pitchBend(deckId, dir, false)}
      onPointerCancel={() => pitchBend(deckId, dir, false)}
      onLostPointerCapture={() => pitchBend(deckId, dir, false)}
      title={`Pitch bend temporaire ${dir < 0 ? '−' : '+'} 4 % sur le deck ${deckId} (maintenir)`}
    >
      {dir < 0 ? '◀' : '▶'} {deckId}
    </button>
  );
}

/**
 * Comparaison des tempos, indicateur de décalage rythmique (phase) et nudge manuel.
 */
export function BeatSyncPanel() {
  const decks = useAppStore((s) => s.decks);
  const tracks = useAppStore((s) => s.tracks);
  const tA = tracks.find((t) => t.id === decks.A.trackId) ?? null;
  const tB = tracks.find((t) => t.id === decks.B.trackId) ?? null;
  const bpmA = decks.A.effectiveBpm;
  const bpmB = decks.B.effectiveBpm;

  const needleRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLDivElement | null>(null);
  const lastRef = useRef(0);

  useRaf((now) => {
    if (now - lastRef.current < 50) return;
    lastRef.current = now;
    const needle = needleRef.current;
    const txt = textRef.current;
    if (!needle || !txt) return;
    const s = useAppStore.getState();
    const dA = s.decks.A;
    const dB = s.decks.B;
    const trA = s.tracks.find((t) => t.id === dA.trackId) ?? null;
    const trB = s.tracks.find((t) => t.id === dB.trackId) ?? null;
    if (!trA || !trB || trA.bpm <= 0 || trB.bpm <= 0 || !dA.trackId || !dB.trackId) {
      needle.style.left = '50%';
      needle.dataset.state = 'idle';
      txt.dataset.state = 'idle';
      txt.textContent = 'CHARGEZ DEUX MORCEAUX AVEC BPM POUR COMPARER';
      return;
    }
    let posA = 0;
    let posB = 0;
    try {
      const e = getEngine();
      if (e.isInitialized()) {
        posA = e.deck('A').getPosition();
        posB = e.deck('B').getPosition();
      }
    } catch {
      /* ignore */
    }
    const phaseA = frac((posA - trA.firstBeat) / (60 / trA.bpm));
    const phaseB = frac((posB - trB.firstBeat) / (60 / trB.bpm));
    let diff = phaseA - phaseB;
    if (diff > 0.5) diff -= 1;
    if (diff < -0.5) diff += 1;
    const clamped = clamp(diff * 2, -1, 1);
    needle.style.left = `${(50 + clamped * 47).toFixed(1)}%`;
    const abs = Math.abs(diff);
    const state = abs < 0.035 ? 'good' : abs < 0.12 ? 'warn' : 'bad';
    needle.dataset.state = state;
    txt.dataset.state = state;
    txt.textContent =
      state === 'good'
        ? `EN PHASE · écart ${Math.round(abs * 100)} % du temps`
        : `DÉCALAGE ${diff > 0 ? '+' : ''}${diff.toFixed(2)} TEMPS (A ${diff > 0 ? 'en avance' : 'en retard'})`;
  });

  const delta = bpmA != null && bpmB != null ? bpmA - bpmB : null;

  return (
    <div className="beat-sync-panel">
      <div className="section-label">BEATMATCH / SYNC</div>
      <div className="bs-bpms">
        <div className="bs-bpm bs-a">
          <span className="bs-deck" style={{ color: DECK_COLORS.A }}>
            A
          </span>
          <span className="bs-value">{formatBpmValue(bpmA)}</span>
          <span className="bs-sync-led" data-on={decks.A.sync ? '1' : '0'}>
            SYNC
          </span>
        </div>
        <div className="bs-delta">
          {delta == null ? '—' : `${delta >= 0 ? '+' : ''}${delta.toFixed(2)}`}
          <span>Δ BPM</span>
        </div>
        <div className="bs-bpm bs-b">
          <span className="bs-deck" style={{ color: DECK_COLORS.B }}>
            B
          </span>
          <span className="bs-value">{formatBpmValue(bpmB)}</span>
          <span className="bs-sync-led" data-on={decks.B.sync ? '1' : '0'}>
            SYNC
          </span>
        </div>
      </div>
      <div className="phase-meter">
        <div className="phase-track">
          <div className="phase-center" />
          <div className="phase-needle" ref={needleRef} data-state="idle" />
        </div>
        <div className="phase-text" ref={textRef} data-state="idle">
          CHARGEZ DEUX MORCEAUX AVEC BPM POUR COMPARER
        </div>
      </div>
      <div className="nudge-grid">
        <div className="nudge-row">
          <span className="nudge-label" style={{ color: DECK_COLORS.A }}>
            DECK A
          </span>
          <NudgeButton deckId="A" dir={-1} />
          <NudgeButton deckId="A" dir={1} />
        </div>
        <div className="nudge-row">
          <span className="nudge-label" style={{ color: DECK_COLORS.B }}>
            DECK B
          </span>
          <NudgeButton deckId="B" dir={-1} />
          <NudgeButton deckId="B" dir={1} />
        </div>
      </div>
      <p className="bs-hint">
        Calez à l'oreille : pitch fader pour le tempo, jog en mode CDJ ou NUDGE pour la phase. SYNC aligne tempo + phase
        automatiquement.
      </p>
    </div>
  );
}
