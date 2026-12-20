import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useAppStore } from '../state/store';
import { getEngine } from '../audio/engine';
import { formatBytes, formatDuration } from '../utils/format';
import { useRaf } from '../hooks';
import type { DeckState, TrackItem } from '../types';

interface StatusInfo {
  label: string;
  cls: 'queued' | 'analyzing' | 'error' | 'playing' | 'paused' | 'ended' | 'loading';
}

function getTrackStatus(track: TrackItem, decks: Record<'A' | 'B', Pick<DeckState, 'trackId' | 'loading' | 'playing'>>): StatusInfo {
  if (track.status === 'analyzing') return { label: 'Analyse…', cls: 'analyzing' };
  if (track.status === 'error') return { label: 'Erreur', cls: 'error' };
  const onA = decks.A.trackId === track.id;
  const onB = decks.B.trackId === track.id;
  if (onA || onB) {
    const id = onA ? 'A' : 'B';
    const d = decks[id];
    if (d.loading) return { label: `Chargement… (${id})`, cls: 'loading' };
    if (d.playing) return { label: `En lecture · ${id}`, cls: 'playing' };
    let pos = 0;
    try {
      const e = getEngine();
      if (e.isInitialized()) {
        const c = e.deck(id);
        if (c.isLoaded()) pos = c.getPosition();
      }
    } catch {
      /* ignore */
    }
    if (track.duration > 0 && pos >= track.duration - 0.25) {
      return { label: `Terminé · ${id}`, cls: 'ended' };
    }
    return { label: `En pause · ${id}`, cls: 'paused' };
  }
  return { label: 'En attente', cls: 'queued' };
}

/**
 * File d'attente : import, statut, durée, prévisualisation, chargement sur A/B,
 * suppression et réorganisation par glisser-déposer (tactile + souris).
 */
export function TrackQueue() {
  const tracks = useAppStore((s) => s.tracks);
  const aTrackId = useAppStore((s) => s.decks.A.trackId);
  const bTrackId = useAppStore((s) => s.decks.B.trackId);
  const aLoading = useAppStore((s) => s.decks.A.loading);
  const bLoading = useAppStore((s) => s.decks.B.loading);
  const aPlaying = useAppStore((s) => s.decks.A.playing);
  const bPlaying = useAppStore((s) => s.decks.B.playing);
  const decks = {
    A: { trackId: aTrackId, loading: aLoading, playing: aPlaying },
    B: { trackId: bTrackId, loading: bLoading, playing: bPlaying },
  } satisfies Record<'A' | 'B', Pick<DeckState, 'trackId' | 'loading' | 'playing'>>;
  const loadOnDeck = useAppStore((s) => s.loadOnDeck);
  const removeTrack = useAppStore((s) => s.removeTrack);
  const clearQueue = useAppStore((s) => s.clearQueue);
  const moveTrack = useAppStore((s) => s.moveTrack);
  const pushToast = useAppStore((s) => s.pushToast);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const previewFillRef = useRef<HTMLDivElement | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const dragRef = useRef<{ pointerId: number; index: number } | null>(null);
  const [, setTick] = useState(0);

  // Rafraîchit les statuts (terminé / en lecture) uniquement quand la file n'est pas vide
  useEffect(() => {
    if (tracks.length === 0) return;
    const id = window.setInterval(() => setTick((n) => n + 1), 500);
    return () => window.clearInterval(id);
  }, [tracks.length]);

  const stopPreview = (): void => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      try {
        audio.load();
      } catch {
        /* ignore */
      }
    }
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    setPreviewId(null);
    setPreviewPlaying(false);
  };

  useEffect(() => {
    return () => {
      // Libération de l'URL et arrêt de l'aperçu au démontage (sans setState)
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.removeAttribute('src');
      }
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
    };
  }, []);

  const previewTrack = previewId ? tracks.find((t) => t.id === previewId) ?? null : null;

  const togglePreview = (track: TrackItem) => {
    const audio = audioRef.current;
    if (!audio || track.status !== 'ready') return;
    if (previewId === track.id) {
      if (audio.paused) {
        audio.play().catch(() => pushToast('error', "Impossible de lire l'aperçu de ce fichier."));
      } else {
        audio.pause();
      }
      return;
    }
    stopPreview();
    const url = URL.createObjectURL(track.file);
    urlRef.current = url;
    audio.src = url;
    audio.currentTime = 0;
    audio.volume = 0.8;
    setPreviewId(track.id);
    audio
      .play()
      .then(() => setPreviewPlaying(true))
      .catch(() => {
        pushToast('error', "Lecture d'aperçu impossible pour ce fichier.");
        stopPreview();
      });
  };

  useRaf(() => {
    const fill = previewFillRef.current;
    const audio = audioRef.current;
    if (!fill || !audio) return;
    const dur = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : previewTrack?.duration ?? 0;
    const pct = dur > 0 ? Math.max(0, Math.min(100, (audio.currentTime / dur) * 100)) : 0;
    fill.style.width = `${pct.toFixed(1)}%`;
  }, !!previewId);

  // --- Glisser-déposer tactile / souris ---
  const startDrag = (idx: number) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    dragRef.current = { pointerId: e.pointerId, index: idx };
    setDragIndex(idx);
  };

  const moveDrag = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const row = el ? (el.closest('[data-track-index]') as HTMLElement | null) : null;
    if (!row) return;
    const target = Number(row.dataset.trackIndex);
    if (!Number.isInteger(target)) return;
    if (target !== d.index) {
      moveTrack(d.index, target);
      d.index = target;
      setDragIndex(target);
    }
  };

  const endDrag = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setDragIndex(null);
  };

  return (
    <div className="track-queue" data-guide="queue">
      <audio
        ref={audioRef}
        hidden
        onPlay={() => setPreviewPlaying(true)}
        onPause={() => setPreviewPlaying(false)}
        onEnded={() => stopPreview()}
      />

      <div className="queue-head">
        <div className="section-label">
          FILE D'ATTENTE {tracks.length > 0 ? `· ${tracks.length} MORCEAU${tracks.length > 1 ? 'X' : ''}` : ''}
        </div>
        {tracks.length > 0 && (
          <button
            type="button"
            className="chip tiny danger"
            onClick={() => {
              stopPreview();
              clearQueue();
            }}
            title="Vider la file et décharger les decks"
          >
            VIDER LA FILE
          </button>
        )}
      </div>

      {previewTrack && (
        <div className="preview-bar">
          <span className="preview-tag">APERÇU</span>
          <span className="preview-name" title={previewTrack.name}>
            {previewTrack.name}
          </span>
          <div className="preview-progress">
            <div className="preview-progress-fill" ref={previewFillRef} />
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => togglePreview(previewTrack)}
            title={previewPlaying ? 'Pause aperçu' : 'Lire aperçu'}
          >
            {previewPlaying ? '❚❚' : '▶'}
          </button>
          <button type="button" className="icon-btn" onClick={stopPreview} title="Fermer l'aperçu">
            ✕
          </button>
        </div>
      )}

      {tracks.length === 0 ? (
        <div className="queue-empty">
          <div className="queue-empty-icon">♪</div>
          <div>Aucun morceau dans la file.</div>
          <div className="queue-empty-sub">
            Importez un ou plusieurs fichiers audio ci-dessus, puis chargez-les sur les decks A et B.
          </div>
        </div>
      ) : (
        <div className={`queue-list ${dragIndex !== null ? 'sorting' : ''}`}>
          {tracks.map((tr, idx) => {
            const st = getTrackStatus(tr, decks);
            const isDragging = dragIndex === idx;
            const isPreviewing = previewId === tr.id;
            return (
              <div
                key={tr.id}
                className={`queue-row ${isDragging ? 'dragging' : ''} ${isPreviewing ? 'previewing' : ''}`}
                data-track-index={idx}
              >
                <button
                  type="button"
                  className="drag-handle"
                  onPointerDown={startDrag(idx)}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  title="Glisser pour réorganiser la file"
                >
                  ⋮⋮
                </button>
                <div className="queue-index">{String(idx + 1).padStart(2, '0')}</div>
                <div className="queue-info">
                  <div className="queue-name" title={tr.name}>
                    {tr.name}
                  </div>
                  <div className="queue-meta">
                    <span className="queue-duration">{tr.status === 'ready' ? formatDuration(tr.duration) : '--:--'}</span>
                    {tr.status === 'ready' && (
                      <span className="queue-bpm">{tr.bpm > 0 ? `${tr.bpm.toFixed(2)} BPM` : 'BPM ?'}</span>
                    )}
                    {tr.status === 'ready' && tr.musicalKey !== '—' && (
                      <span className="queue-key">{tr.musicalKey}</span>
                    )}
                    <span className="queue-size">{formatBytes(tr.size)}</span>
                    {tr.status === 'error' && <span className="queue-error">{tr.error ?? 'Illisible'}</span>}
                  </div>
                </div>
                <span className={`queue-status st-${st.cls}`}>
                  <span className="status-dot" />
                  {st.label}
                </span>
                <div className="queue-actions">
                  <button
                    type="button"
                    className={`icon-btn preview-btn ${isPreviewing && previewPlaying ? 'active' : ''}`}
                    disabled={tr.status !== 'ready'}
                    onClick={() => togglePreview(tr)}
                    title="Prévisualiser avant de charger"
                  >
                    {isPreviewing && previewPlaying ? '❚❚' : '▶'}
                  </button>
                  <button
                    type="button"
                    className="load-btn load-a"
                    disabled={tr.status !== 'ready'}
                    onClick={() => {
                      if (previewId === tr.id) stopPreview();
                      void loadOnDeck('A', tr.id);
                    }}
                    title="Charger sur le deck A"
                  >
                    A
                  </button>
                  <button
                    type="button"
                    className="load-btn load-b"
                    disabled={tr.status !== 'ready'}
                    onClick={() => {
                      if (previewId === tr.id) stopPreview();
                      void loadOnDeck('B', tr.id);
                    }}
                    title="Charger sur le deck B"
                  >
                    B
                  </button>
                  <button
                    type="button"
                    className="icon-btn remove-btn"
                    onClick={() => {
                      if (previewId === tr.id) stopPreview();
                      removeTrack(tr.id);
                    }}
                    title="Supprimer de la file"
                  >
                    ✕
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
