import { memo, useRef } from 'react';
import { DECK_COLORS, clamp } from '../types';
import type { DeckId } from '../types';
import { useAppStore } from '../state/store';
import { getEngine } from '../audio/engine';
import { useRaf } from '../hooks';
import { formatBpmValue, formatTime } from '../utils/format';
import { FX_DEFS } from '../fx/fxDefs';
import { Waveform } from './Waveform';
import { JogWheel } from './JogWheel';
import { PitchControls } from './PitchControls';
import { LoopControls } from './LoopControls';
import { HotCueControls } from './HotCueControls';
import { EQSection } from './EQSection';
import { Fader } from './Fader';
import { LevelMeter } from './LevelMeter';

function getDeckPosSafe(deckId: DeckId): { pos: number; dur: number } {
  try {
    const e = getEngine();
    if (e.isInitialized()) {
      const c = e.deck(deckId);
      if (c.isLoaded()) return { pos: c.getPosition(), dur: c.duration };
    }
  } catch {
    /* ignore */
  }
  return { pos: 0, dur: 0 };
}

const DeckTimes = memo(function DeckTimes({ deckId }: { deckId: DeckId }) {
  const track = useAppStore((s) => s.tracks.find((t) => t.id === s.decks[deckId].trackId) ?? null);
  const elRef = useRef<HTMLSpanElement | null>(null);
  const remRef = useRef<HTMLSpanElement | null>(null);
  const totRef = useRef<HTMLSpanElement | null>(null);
  const lastRef = useRef({ pos: -1, dur: -1 });
  useRaf((now) => {
    const frame = Math.floor(now / 50);
    if (elRef.current && elRef.current.dataset.f === String(frame)) return;
    let { pos, dur } = getDeckPosSafe(deckId);
    if (dur <= 0 && track) dur = track.duration;
    if (elRef.current) elRef.current.dataset.f = String(frame);
    if (Math.abs(pos - lastRef.current.pos) < 0.02 && dur === lastRef.current.dur) return;
    lastRef.current = { pos, dur };
    if (elRef.current) elRef.current.textContent = dur > 0 ? formatTime(pos) : '00:00.0';
    if (remRef.current) remRef.current.textContent = dur > 0 ? formatTime(-(dur - pos)) : '-00:00.0';
    if (totRef.current) totRef.current.textContent = dur > 0 ? formatTime(dur) : '00:00.0';
  }, !!track);
  return (
    <div className="deck-times">
      <div className="time-cell">
        <span className="time-label">ÉCOULÉ</span>
        <span className="time-value elapsed" ref={elRef}>
          00:00.0
        </span>
      </div>
      <div className="time-cell">
        <span className="time-label">RESTANT</span>
        <span className="time-value remain" ref={remRef}>
          -00:00.0
        </span>
      </div>
      <div className="time-cell">
        <span className="time-label">TOTAL</span>
        <span className="time-value total" ref={totRef}>
          00:00.0
        </span>
      </div>
    </div>
  );
});

const BeatCounter = memo(function BeatCounter({ deckId }: { deckId: DeckId }) {
  const track = useAppStore((s) => s.tracks.find((t) => t.id === s.decks[deckId].trackId) ?? null);
  const ref = useRef<HTMLDivElement | null>(null);
  const lastRef = useRef(0);
  const textRef = useRef('');
  useRaf((now) => {
    if (now - lastRef.current < 50) return;
    lastRef.current = now;
    const el = ref.current;
    if (!el) return;
    if (!track || track.bpm <= 48) {
      if (textRef.current !== 'BAR — · —') {
        textRef.current = 'BAR — · —';
        el.textContent = 'BAR — · —';
      }
      return;
    }
    const { pos } = getDeckPosSafe(deckId);
    const bd = 60 / track.bpm;
    const beats = Math.max(0, (pos - track.firstBeat) / bd);
    const bar = Math.floor(beats / 4) + 1;
    const beat = Math.floor(beats % 4) + 1;
    const txt = `BAR ${bar} · ${beat}`;
    if (txt !== textRef.current) {
      textRef.current = txt;
      el.textContent = txt;
    }
  }, !!track);
  return (
    <div className="beat-counter" ref={ref}>
      BAR — · —
    </div>
  );
});

const TransportControls = memo(function TransportControls({ deckId }: { deckId: DeckId }) {
  const playing = useAppStore((s) => s.decks[deckId].playing);
  const trackId = useAppStore((s) => s.decks[deckId].trackId);
  const loading = useAppStore((s) => s.decks[deckId].loading);
  const toggleDeckPlay = useAppStore((s) => s.toggleDeckPlay);
  const pauseDeck = useAppStore((s) => s.pauseDeck);
  const cueDown = useAppStore((s) => s.cueDown);
  const cueUp = useAppStore((s) => s.cueUp);
  const returnToCue = useAppStore((s) => s.returnToCue);
  const playFromStart = useAppStore((s) => s.playFromStart);
  const ready = !!trackId && !loading;

  return (
    <div className="transport">
      <div className="transport-main">
        <button
          type="button"
          className={`transport-btn play ${playing ? 'active' : ''}`}
          disabled={!ready}
          onClick={() => toggleDeckPlay(deckId)}
          data-guide={`play-${deckId}`}
          title="Lecture / Pause"
        >
          <span className="transport-icon">{playing ? '❚❚' : '▶'}</span>
          <span className="transport-text">{playing ? 'PAUSE' : 'PLAY'}</span>
        </button>
        <button
          type="button"
          className="transport-btn cue"
          disabled={!ready}
          data-guide={`cue-${deckId}`}
          onPointerDown={(e) => {
            e.preventDefault();
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              /* ignore */
            }
            cueDown(deckId);
          }}
          onPointerUp={() => cueUp(deckId)}
          onPointerCancel={() => cueUp(deckId)}
          onLostPointerCapture={() => cueUp(deckId)}
          onContextMenu={(e) => e.preventDefault()}
          title="CUE : en lecture, retourne au point CUE et met en pause ; à l'arrêt, définit le point CUE et joue tant que le bouton est maintenu"
        >
          CUE
        </button>
      </div>
      <div className="transport-sub">
        <button type="button" className="transport-mini" disabled={!ready} onClick={() => pauseDeck(deckId)} title="Arrêt (pause)">
          ■ STOP
        </button>
        <button type="button" className="transport-mini" disabled={!ready} onClick={() => returnToCue(deckId)} title="Retour au point CUE">
          ↺ CUE
        </button>
        <button type="button" className="transport-mini" disabled={!ready} onClick={() => playFromStart(deckId)} title="Lecture depuis le début du morceau">
          ⏮ DÉBUT
        </button>
      </div>
    </div>
  );
});

const ChannelStrip = memo(function ChannelStrip({ deckId }: { deckId: DeckId }) {
  const volume = useAppStore((s) => s.decks[deckId].volume);
  const cueOn = useAppStore((s) => s.decks[deckId].cueOn);
  const setDeckVolume = useAppStore((s) => s.setDeckVolume);
  const toggleCue = useAppStore((s) => s.toggleCue);
  const accent = DECK_COLORS[deckId];
  return (
    <div className="channel-strip" data-guide={`channel-${deckId}`}>
      <div className="channel-fader-wrap" data-guide={`volume-${deckId}`}>
        <div className="section-label">VOLUME</div>
        <Fader
          value={volume}
          onChange={(v) => setDeckVolume(deckId, v)}
          color={accent}
          defaultValue={0.85}
          ariaLabel={`Volume du deck ${deckId}`}
          className="channel-fader"
        />
        <div className="channel-vol-label">{Math.round(volume * 100)}%</div>
      </div>
      <div className="channel-meter-wrap">
        <LevelMeter getLevels={() => getEngine().getDeckLevels(deckId)} width={20} height={118} />
      </div>
      <button
        type="button"
        className={`cue-btn ${cueOn ? 'active' : ''}`}
        onClick={() => toggleCue(deckId)}
        data-guide={`pfl-${deckId}`}
        title="Pré-écoute PFL : envoie ce deck au bus casque (avant le fader de voie)"
      >
        CUE
      </button>
    </div>
  );
});

const DeckFxStrip = memo(function DeckFxStrip({ deckId }: { deckId: DeckId }) {
  const fx = useAppStore((s) => s.decks[deckId].fx);
  const autoTuneOn = useAppStore((s) => s.decks[deckId].autoTune.enabled);
  const masterTempo = useAppStore((s) => s.decks[deckId].masterTempo);
  const fxSelected = useAppStore((s) => s.fxSelected);
  const selectFx = useAppStore((s) => s.selectFx);
  const activeFx = FX_DEFS.filter((def) => fx[def.type].enabled);
  return (
    <div className="deck-fx-strip" data-guide={`fx-strip-${deckId}`}>
      <span className="deck-fx-label">FX ACTIFS</span>
      {activeFx.length === 0 && !autoTuneOn && !masterTempo && (
        <span className="deck-fx-none">aucun</span>
      )}
      {activeFx.map((def) => (
        <button
          key={def.type}
          type="button"
          className={`fx-badge cat-${def.category} ${fxSelected === def.type ? 'selected' : ''}`}
          onClick={() => selectFx(def.type)}
          title={`${def.label} actif sur le deck ${deckId} — cliquer pour ouvrir ses réglages`}
        >
          {def.short}
        </button>
      ))}
      {autoTuneOn && <span className="fx-badge autotune-badge">AUTO-TUNE</span>}
      {masterTempo && <span className="fx-badge mt-badge">MASTER TEMPO</span>}
    </div>
  );
});

/**
 * Une platine complète : header, waveform, temps, transport, jog, pitch, boucle, hot cues, EQ, fader.
 */
export function Deck({ deckId }: { deckId: DeckId }) {
  const track = useAppStore((s) => s.tracks.find((t) => t.id === s.decks[deckId].trackId) ?? null);
  const loading = useAppStore((s) => s.decks[deckId].loading);
  const playing = useAppStore((s) => s.decks[deckId].playing);
  const sync = useAppStore((s) => s.decks[deckId].sync);
  const effectiveBpm = useAppStore((s) => s.decks[deckId].effectiveBpm);
  const toggleSync = useAppStore((s) => s.toggleSync);
  const accent = DECK_COLORS[deckId];

  return (
    <section
      className={`deck deck-${deckId} ${track ? '' : 'deck-empty'} ${loading ? 'deck-loading' : ''}`}
      style={{ ['--deck-accent' as string]: accent }}
      data-guide={`deck-${deckId}`}
    >
      <header className="deck-head">
        <div className="deck-badge">{deckId}</div>
        <div className="deck-title">
          <div className="deck-track-name" title={track?.name}>
            {track ? track.name : loading ? 'Chargement…' : 'Aucun morceau chargé'}
          </div>
          <div className="deck-track-meta">
            {track ? (
              <>
                <span>{track.musicalKey !== '—' ? `TONALITÉ ${track.musicalKey}` : 'TONALITÉ —'}</span>
                <span>STATUT {playing ? 'EN LECTURE' : 'PRÊT'}</span>
                {track.bpmConfidence > 0 && track.detectedBpm > 0 && (
                  <span>BPM DÉTECTÉ {track.detectedBpm.toFixed(1)}</span>
                )}
              </>
            ) : (
              'Importez des morceaux puis chargez-en un sur ce deck'
            )}
          </div>
        </div>
        <div className="deck-bpm-block">
          <div className="bpm-big">
            {formatBpmValue(effectiveBpm)}
            <span className="bpm-unit">BPM</span>
          </div>
          <BeatCounter deckId={deckId} />
        </div>
        <button
          type="button"
          className={`btn sync-btn ${sync ? 'active' : ''}`}
          onClick={() => toggleSync(deckId)}
          data-guide={`sync-${deckId}`}
          disabled={!track || loading}
          title="SYNC : aligne le tempo et la phase de ce deck sur l'autre deck"
        >
          SYNC
          <span className="sync-led" />
        </button>
      </header>

      <Waveform deckId={deckId} />

      <div className="deck-times-row">
        <DeckTimes deckId={deckId} />
        {track && track.bpm <= 0 && (
          <span className="bpm-warning">BPM non détecté · saisissez-le dans la colonne PITCH</span>
        )}
      </div>

      <div className="deck-main">
        <div className="deck-col deck-col-left">
          <TransportControls deckId={deckId} />
          <LoopControls deckId={deckId} />
          <HotCueControls deckId={deckId} />
        </div>
        <div className="deck-col deck-col-center">
          <JogWheel deckId={deckId} />
        </div>
        <div className="deck-col deck-col-right">
          <PitchControls deckId={deckId} />
        </div>
      </div>

      <div className="deck-mix-row">
        <EQSection deckId={deckId} />
        <ChannelStrip deckId={deckId} />
      </div>

      <DeckFxStrip deckId={deckId} />
    </section>
  );
}
