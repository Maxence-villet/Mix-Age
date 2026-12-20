import { memo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { DECK_COLORS, HOT_CUE_COLORS, frac } from '../types';
import type { DeckId, JogMode } from '../types';
import { useAppStore } from '../state/store';
import { getEngine } from '../audio/engine';
import { useRaf } from '../hooks';

const CIRC = 2 * Math.PI * 42;

interface TouchState {
  active: boolean;
  pointerId: number;
  lastAngle: number;
  accum: number;
  velocity: number;
  lastTime: number;
  playing: boolean;
  mode: JogMode;
  raf: number;
}

function polar(r: number, deg: number): { x: number; y: number } {
  const rad = (deg * Math.PI) / 180;
  return { x: 50 + r * Math.sin(rad), y: 50 - r * Math.cos(rad) };
}

/**
 * Grand jog wheel circulaire : rotation au doigt/souris.
 *  - Mode VINYL : toucher arrête le plateau (comme une platine vinyle), glisser scratche.
 *  - Mode CDJ : en lecture = pitch bend ; à l'arrêt = recherche dans le morceau.
 */
export const JogWheel = memo(function JogWheel({ deckId }: { deckId: DeckId }) {
  const track = useAppStore((s) => s.tracks.find((t) => t.id === s.decks[deckId].trackId) ?? null);
  const jogMode = useAppStore((s) => s.decks[deckId].jogMode);
  const playing = useAppStore((s) => s.decks[deckId].playing);
  const loading = useAppStore((s) => s.decks[deckId].loading);
  const loop = useAppStore((s) => s.decks[deckId].loop);
  const hotCues = useAppStore((s) => s.decks[deckId].hotCues);
  const cuePoint = useAppStore((s) => s.decks[deckId].cuePoint);
  const setJogMode = useAppStore((s) => s.setJogMode);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const platterRef = useRef<HTMLDivElement | null>(null);
  const progressRef = useRef<SVGCircleElement | null>(null);
  const lastRafRef = useRef(0);
  const lastRotRef = useRef(-1e9);
  const lastProgRef = useRef(-1);
  const touchRef = useRef<TouchState | null>(null);
  const [touched, setTouched] = useState(false);
  const accent = DECK_COLORS[deckId];
  const duration = track?.duration ?? 0;

  // Rotation visuelle du plateau + anneau de progression (throttlé ~30 i/s, écritures seulement si changement)
  useRaf((now) => {
    if (now - lastRafRef.current < 32) return;
    lastRafRef.current = now;
    let pos = 0;
    try {
      const engine = getEngine();
      if (engine.isInitialized()) {
        const ctl = engine.deck(deckId);
        if (ctl.isLoaded()) pos = ctl.getPosition();
      }
    } catch {
      pos = 0;
    }
    if (platterRef.current) {
      // ~0.6 tour/s à vitesse nominale (comme un vinyle 33 tours)
      const deg = Math.round(pos * 216 * 10) / 10;
      if (deg !== lastRotRef.current) {
        lastRotRef.current = deg;
        platterRef.current.style.transform = `rotate(${deg.toFixed(1)}deg)`;
      }
    }
    if (progressRef.current) {
      const fracPos = duration > 0 ? Math.max(0, Math.min(1, pos / duration)) : 0;
      if (Math.abs(fracPos - lastProgRef.current) > 0.00005) {
        lastProgRef.current = fracPos;
        progressRef.current.style.strokeDashoffset = String(CIRC * (1 - fracPos));
      }
    }
  }, !!track);

  const handleDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!track || loading) return;
    e.preventDefault();
    const el = e.currentTarget;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    let engine;
    try {
      engine = getEngine();
      if (!engine.isInitialized()) return;
    } catch {
      return;
    }
    const st = useAppStore.getState().decks[deckId];
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const angle = Math.atan2(e.clientY - cy, e.clientX - cx);
    engine.deck(deckId).jogStart(st.jogMode, st.playing);

    const state: TouchState = {
      active: true,
      pointerId: e.pointerId,
      lastAngle: angle,
      accum: 0,
      velocity: 0,
      lastTime: performance.now(),
      playing: st.playing,
      mode: st.jogMode,
      raf: 0,
    };
    touchRef.current = state;
    setTouched(true);

    const loop = () => {
      const s = touchRef.current;
      if (!s || !s.active) return;
      const now = performance.now();
      const dt = Math.max(0.008, (now - s.lastTime) / 1000);
      s.lastTime = now;
      const revPerSec = s.accum / (2 * Math.PI) / dt;
      s.accum = 0;
      s.velocity = s.velocity * 0.45 + revPerSec * 0.55;
      if (Math.abs(s.velocity) < 0.003) s.velocity = 0;
      try {
        engine!.deck(deckId).jogMove(s.mode, s.velocity, s.playing);
      } catch {
        /* ignore */
      }
      s.raf = requestAnimationFrame(loop);
    };
    state.raf = requestAnimationFrame(loop);
  };

  const handleMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = touchRef.current;
    if (!s || !s.active || s.pointerId !== e.pointerId) return;
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const angle = Math.atan2(e.clientY - cy, e.clientX - cx);
    let delta = angle - s.lastAngle;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    s.lastAngle = angle;
    s.accum += delta;
  };

  const handleUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = touchRef.current;
    if (!s || !s.active || s.pointerId !== e.pointerId) return;
    s.active = false;
    cancelAnimationFrame(s.raf);
    touchRef.current = null;
    setTouched(false);
    try {
      const engine = getEngine();
      if (engine.isInitialized()) engine.deck(deckId).jogEnd(s.mode, s.playing);
    } catch {
      /* ignore */
    }
  };

  const ticks = [];
  for (let i = 0; i < 40; i++) {
    const deg = i * 9;
    const long = i % 5 === 0;
    const a = polar(long ? 45 : 46.6, deg);
    const b = polar(48.6, deg);
    ticks.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, key: i });
  }

  const cueFrac = duration > 0 ? frac(cuePoint / duration) : 0;
  const cuePos = polar(42, cueFrac * 360);

  return (
    <div className="jog-column">
      <div
        ref={rootRef}
        className={`jog ${touched ? 'touched' : ''} ${playing ? 'playing' : ''} ${jogMode} ${
          !track ? 'empty' : ''
        }`}
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        onContextMenu={(e) => e.preventDefault()}
        style={{ ['--deck-accent' as string]: accent }}
      >
        <div className="jog-platter" ref={platterRef}>
          <div className="jog-platter-ring" />
          <div className="jog-notch" />
        </div>
        <svg className="jog-svg" viewBox="0 0 100 100" aria-hidden="true">
          <circle className="jog-bezel" cx="50" cy="50" r="49" />
          {ticks.map((t) => (
            <line key={t.key} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} className="jog-tick" />
          ))}
          <circle className="jog-progress-track" cx="50" cy="50" r="42" />
          <circle
            ref={progressRef}
            className="jog-progress-ring"
            cx="50"
            cy="50"
            r="42"
            stroke={accent}
            strokeDasharray={CIRC}
            strokeDashoffset={CIRC}
            transform="rotate(-90 50 50)"
          />
          {duration > 0 && loop?.active && (
            <>
              <circle
                cx={polar(42, frac(loop.start / duration) * 360).x}
                cy={polar(42, frac(loop.start / duration) * 360).y}
                r="1.7"
                fill="#2f7bff"
              />
              <circle
                cx={polar(42, frac(loop.end / duration) * 360).x}
                cy={polar(42, frac(loop.end / duration) * 360).y}
                r="1.7"
                fill="#2f7bff"
              />
            </>
          )}
          {duration > 0 &&
            hotCues.map((t, idx) =>
              t == null ? null : (
                <circle
                  key={idx}
                  cx={polar(42, frac(t / duration) * 360).x}
                  cy={polar(42, frac(t / duration) * 360).y}
                  r="1.8"
                  fill={HOT_CUE_COLORS[idx]}
                  stroke="#0b0c0e"
                  strokeWidth="0.5"
                />
              ),
            )}
          {duration > 0 && <circle cx={cuePos.x} cy={cuePos.y} r="2.1" fill="#ffffff" />}
        </svg>
        <div className="jog-center">
          <div className="jog-center-mode">{jogMode === 'vinyl' ? 'VINYL' : 'CDJ'}</div>
          <div className="jog-center-state">{touched ? 'SCRATCH' : playing ? 'PLAY' : 'PAUSE'}</div>
          <div className="jog-center-hint">
            {!track
              ? 'NO TRACK'
              : jogMode === 'vinyl'
                ? 'Glisser = scratch'
                : playing
                  ? 'Glisser = bend'
                  : 'Glisser = recherche'}
          </div>
        </div>
      </div>
      <div className="jog-modes">
        <button
          type="button"
          className={`chip ${jogMode === 'vinyl' ? 'active' : ''}`}
          onClick={() => setJogMode(deckId, 'vinyl')}
          title="Mode Vinyl : toucher le plateau arrête/scratch le morceau"
        >
          VINYL
        </button>
        <button
          type="button"
          className={`chip ${jogMode === 'cdj' ? 'active' : ''}`}
          onClick={() => setJogMode(deckId, 'cdj')}
          title="Mode CDJ : pitch bend en lecture, recherche à l'arrêt"
        >
          CDJ
        </button>
      </div>
    </div>
  );
});
