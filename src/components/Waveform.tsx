import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { DECK_COLORS, HOT_CUE_COLORS, clamp } from '../types';
import type { DeckId } from '../types';
import { useAppStore } from '../state/store';
import { getEngine } from '../audio/engine';
import { formatTime } from '../utils/format';
import { useElementSize, useRaf } from '../hooks';

const ZOOM_LEVELS = [1, 2, 4, 8, 16];

/**
 * Waveform interactive : rendu canvas (pics calculés à l'import), progression,
 * grille de beats, zone de boucle, point CUE, hot cues, zoom et navigation tactile.
 */
export function Waveform({ deckId }: { deckId: DeckId }) {
  const deck = useAppStore((s) => s.decks[deckId]);
  const track = useAppStore((s) => s.tracks.find((t) => t.id === s.decks[deckId].trackId) ?? null);
  const seekDeck = useAppStore((s) => s.seekDeck);
  const [zoom, setZoom] = useState(1);
  const [dragTime, setDragTime] = useState<number | null>(null);
  const dragTimeRef = useRef<number | null>(null);
  const [wrapRef, size] = useElementSize<HTMLDivElement>();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewRef = useRef({ start: 0, dur: 1, w: 1 });
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startTime: number;
    viewStart: number;
    moved: boolean;
  } | null>(null);
  const lastDrawRef = useRef(0);
  const accent = DECK_COLORS[deckId];

  useEffect(() => {
    setZoom(1);
    setDragTime(null);
    dragTimeRef.current = null;
    dragRef.current = null;
  }, [track?.id]);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(size.width * dpr));
    const h = Math.max(1, Math.round(size.height * dpr));
    if (cv.width !== w) cv.width = w;
    if (cv.height !== h) cv.height = h;
  }, [size.width, size.height]);

  useRaf((now) => {
    if (now - lastDrawRef.current < 28) return;
    lastDrawRef.current = now;
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const w = size.width;
    const h = size.height;
    if (w < 10 || h < 10) return;
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Fond
    ctx.fillStyle = '#0e0f12';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    ctx.fillRect(0, h / 2 - 0.5, w, 1);

    if (!track || !track.peaks || !track.peaks.length) {
      viewRef.current = { start: 0, dur: 1, w };
      return;
    }
    const duration = Math.max(0.05, track.duration);
    let ctl = null;
    try {
      const engine = getEngine();
      if (engine.isInitialized()) ctl = engine.deck(deckId);
    } catch {
      ctl = null;
    }
    const pos = ctl ? ctl.getPosition() : 0;
    const viewDur = duration / zoom;
    const dragging = dragRef.current;
    let viewStart = 0;
    if (zoom > 1) {
      if (dragging) {
        viewStart = clamp(dragging.viewStart, 0, Math.max(0, duration - viewDur));
      } else {
        viewStart = clamp(pos - viewDur * 0.4, 0, Math.max(0, duration - viewDur));
      }
    }
    viewRef.current = { start: viewStart, dur: viewDur, w };

    const peaks = track.peaks;
    const peakN = peaks.length;
    const bucketDur = duration / peakN;
    const pxPerBucket = (bucketDur / viewDur) * w;

    // --- Waveform (barres symétriques) ---
    const barStep = 3;
    const barW = 2;
    const mid = h / 2;
    const maxAmp = h * 0.42;
    for (let x = 0; x < w; x += barStep) {
      const tMid = viewStart + ((x + barW / 2) / w) * viewDur;
      if (tMid < 0 || tMid > duration) continue;
      let p = 0;
      if (pxPerBucket > 8) {
        // zoom élevé : interpolation douce entre buckets
        const bf = (tMid / duration) * peakN - 0.5;
        const i = Math.floor(bf);
        const f = bf - i;
        const a = peaks[clamp(i, 0, peakN - 1)];
        const b = peaks[clamp(i + 1, 0, peakN - 1)];
        p = a * (1 - f) + b * f;
      } else {
        const t0 = viewStart + (x / w) * viewDur;
        const t1 = viewStart + ((x + barW) / w) * viewDur;
        let i0 = Math.floor((t0 / duration) * peakN);
        let i1 = Math.ceil((t1 / duration) * peakN);
        if (i1 <= i0) i1 = i0 + 1;
        i0 = clamp(i0, 0, peakN - 1);
        i1 = clamp(i1, 1, peakN);
        for (let k = i0; k < i1; k++) {
          const v = peaks[k];
          if (v > p) p = v;
        }
      }
      const amp = Math.pow(p, 0.82) * maxAmp;
      if (amp < 0.4) continue;
      const played = tMid <= pos;
      ctx.globalAlpha = played ? 0.95 : 0.3;
      ctx.fillStyle = accent;
      ctx.fillRect(x, mid - amp, barW, Math.max(1, amp * 2));
    }
    ctx.globalAlpha = 1;

    // --- Grille rythmique ---
    if (track.bpm > 48) {
      const bd = 60 / track.bpm;
      const spacing = (bd / viewDur) * w;
      const startBeat = Math.floor((viewStart - track.firstBeat) / bd) - 1;
      const endBeat = Math.ceil((viewStart + viewDur - track.firstBeat) / bd) + 1;
      const maxLines = 4000;
      const count = Math.min(maxLines, endBeat - startBeat);
      if (spacing >= 7) {
        ctx.fillStyle = 'rgba(255,255,255,0.075)';
        for (let k = startBeat; k <= startBeat + count; k++) {
          const t = track.firstBeat + k * bd;
          if (t < viewStart || t > viewStart + viewDur) continue;
          const x = ((t - viewStart) / viewDur) * w;
          ctx.fillRect(x - 0.5, 0, 1, h);
        }
      }
      if (spacing * 4 >= 5) {
        ctx.fillStyle = 'rgba(255,255,255,0.2)';
        for (let k = startBeat; k <= startBeat + count; k++) {
          if (((k % 4) + 4) % 4 !== 0) continue;
          const t = track.firstBeat + k * bd;
          if (t < viewStart || t > viewStart + viewDur) continue;
          const x = ((t - viewStart) / viewDur) * w;
          ctx.fillRect(x - 0.75, 0, 1.5, h);
        }
      }
    }

    // --- Zone de boucle ---
    if (deck.loop?.active) {
      const x0 = ((deck.loop.start - viewStart) / viewDur) * w;
      const x1 = ((deck.loop.end - viewStart) / viewDur) * w;
      const cx0 = Math.max(0, x0);
      const cx1 = Math.min(w, x1);
      if (cx1 > cx0) {
        ctx.fillStyle = 'rgba(47,123,255,0.10)';
        ctx.fillRect(cx0, 0, cx1 - cx0, h);
        ctx.fillStyle = 'rgba(47,123,255,0.9)';
        ctx.fillRect(cx0, 0, cx1 - cx0, 2.5);
        if (x0 >= 0 && x0 <= w) ctx.fillRect(x0 - 1, 0, 2, h);
        if (x1 >= 0 && x1 <= w) ctx.fillRect(x1 - 1, 0, 2, h);
      }
    }
    if (deck.loopIn != null) {
      const x = ((deck.loopIn - viewStart) / viewDur) * w;
      if (x >= 0 && x <= w) {
        ctx.fillStyle = '#aab0ba';
        ctx.fillRect(x - 1, 0, 2, h);
      }
    }

    // --- Hot cues ---
    deck.hotCues.forEach((t, idx) => {
      if (t == null) return;
      const x = ((t - viewStart) / viewDur) * w;
      if (x < -20 || x > w + 20) return;
      ctx.fillStyle = HOT_CUE_COLORS[idx];
      ctx.fillRect(x - 1, 0, 2, h);
      const fw = 14;
      const fh = 13;
      const fx = clamp(x - fw / 2, 0, Math.max(0, w - fw));
      ctx.beginPath();
      ctx.roundRect(fx, 2, fw, fh, 3);
      ctx.fill();
      ctx.fillStyle = '#0b0c0e';
      ctx.font = 'bold 9px ui-monospace, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1), fx + fw / 2, 2 + fh / 2 + 0.5);
    });

    // --- Point CUE ---
    const cueX = ((deck.cuePoint - viewStart) / viewDur) * w;
    if (cueX >= 0 && cueX <= w) {
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cueX - 1, h * 0.25, 2, h * 0.75);
      ctx.beginPath();
      ctx.moveTo(cueX - 5, h);
      ctx.lineTo(cueX + 5, h);
      ctx.lineTo(cueX, h - 7);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // --- Tête de lecture ---
    const px = ((pos - viewStart) / viewDur) * w;
    if (px >= -2 && px <= w + 2) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(px - 1, 0, 2, h);
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(px - 6, 0);
      ctx.lineTo(px + 6, 0);
      ctx.lineTo(px, 9);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(px - 1, 0, 2, h);
    }

    // --- Curseur de glissement ---
    const dt = dragTimeRef.current;
    if (dt != null) {
      const dx = ((dt - viewStart) / viewDur) * w;
      if (dx >= 0 && dx <= w) {
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.fillRect(dx - 1, 0, 2, h);
        ctx.beginPath();
        ctx.moveTo(dx - 5, 0);
        ctx.lineTo(dx + 5, 0);
        ctx.lineTo(dx, 8);
        ctx.closePath();
        ctx.fill();
      }
    }
  }, true);

  const timeFromEvent = (clientX: number): number => {
    const el = wrapRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const v = viewRef.current;
    const x = clamp(clientX - rect.left, 0, rect.width);
    return v.start + (x / Math.max(1, rect.width)) * v.dur;
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!track || !track.peaks || !track.peaks.length) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const v = viewRef.current;
    const t = timeFromEvent(e.clientX);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startTime: t,
      viewStart: v.start,
      moved: false,
    };
    dragTimeRef.current = t;
    setDragTime(t);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    if (Math.abs(e.clientX - d.startX) > 4) d.moved = true;
    const t = timeFromEvent(e.clientX);
    dragTimeRef.current = t;
    setDragTime(t);
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    const t = dragTimeRef.current ?? d.startTime;
    dragTimeRef.current = null;
    setDragTime(null);
    seekDeck(deckId, t);
  };

  const onPointerCancel = () => {
    dragRef.current = null;
    dragTimeRef.current = null;
    setDragTime(null);
  };

  const zoomIndex = ZOOM_LEVELS.indexOf(zoom);
  const setZoomStep = (dir: 1 | -1) => {
    const next = ZOOM_LEVELS[clamp(zoomIndex + dir, 0, ZOOM_LEVELS.length - 1)];
    setZoom(next);
  };

  return (
    <div className="wave-wrap" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        className="wave-canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      />
      {!track && (
        <div className="wave-empty">
          {deck.loading ? 'CHARGEMENT DU MORCEAU…' : 'AUCUN MORCEAU — CHARGEZ-EN UN DEPUIS LA FILE'}
        </div>
      )}
      {track && deck.loading && <div className="wave-loading">DÉCODAGE…</div>}
      {track && (
        <div className="wave-zoom">
          <button type="button" className="wave-zoom-btn" onClick={() => setZoomStep(-1)} disabled={zoomIndex <= 0} aria-label="Dézoomer">
            −
          </button>
          <span className="wave-zoom-label">×{zoom}</span>
          <button type="button" className="wave-zoom-btn" onClick={() => setZoomStep(1)} disabled={zoomIndex >= ZOOM_LEVELS.length - 1} aria-label="Zoomer">
            +
          </button>
        </div>
      )}
      {dragTime != null && <div className="wave-tooltip">{formatTime(dragTime)}</div>}
    </div>
  );
}
