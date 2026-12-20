import { useRef } from 'react';
import { DECK_COLORS, NOTE_NAMES, clamp, midiToNoteName } from '../types';
import type { DeckId } from '../types';
import { useAppStore } from '../state/store';
import { getEngine } from '../audio/engine';
import { useRaf } from '../hooks';
import { Knob } from './Knob';
import type { AutoTuneInfo } from '../audio/DeckController';

function AutoTuneDeck({ deckId }: { deckId: DeckId }) {
  const at = useAppStore((s) => s.decks[deckId].autoTune);
  const hasTrack = useAppStore((s) => !!s.decks[deckId].trackId);
  const trackKey = useAppStore((s) => {
    const t = s.tracks.find((x) => x.id === s.decks[deckId].trackId);
    return t?.musicalKey ?? null;
  });
  const setAutoTune = useAppStore((s) => s.setAutoTune);
  const accent = DECK_COLORS[deckId];
  const applyTrackKey = () => {
    if (!trackKey || trackKey === '—') return;
    const [note, mode] = trackKey.split(' ');
    const idx = NOTE_NAMES.indexOf(note);
    if (idx >= 0) setAutoTune(deckId, { key: idx, scale: mode === 'min' ? 'minor' : 'major' });
  };

  const noteRef = useRef<HTMLSpanElement | null>(null);
  const subRef = useRef<HTMLSpanElement | null>(null);
  const targetRef = useRef<HTMLSpanElement | null>(null);
  const corrRef = useRef<HTMLSpanElement | null>(null);
  const needleRef = useRef<HTMLDivElement | null>(null);
  const lastRef = useRef(0);
  const lastIdleRef = useRef('');

  useRaf((now) => {
    if (now - lastRef.current < 90) return;
    lastRef.current = now;
    let info: AutoTuneInfo = {
      f0: 0,
      midi: 0,
      targetMidi: null,
      confidence: 0,
      cents: 0,
      ratio: 1,
      enabled: false,
    };
    try {
      const e = getEngine();
      if (e.isInitialized()) info = e.deck(deckId).getAutoTuneInfo();
    } catch {
      /* ignore */
    }
    const noteEl = noteRef.current;
    const subEl = subRef.current;
    const targetEl = targetRef.current;
    const corrEl = corrRef.current;
    const needle = needleRef.current;
    if (!noteEl || !subEl || !targetEl || !corrEl || !needle) return;

    if (!info.enabled || info.confidence < 0.5 || info.f0 <= 0) {
      const idle = info.enabled ? 'search' : 'off';
      if (lastIdleRef.current !== idle) {
        lastIdleRef.current = idle;
        noteEl.textContent = '—';
        targetEl.textContent = '—';
        subEl.textContent = info.enabled ? 'recherche de hauteur…' : 'inactif';
        corrEl.textContent = '—';
        needle.style.left = '50%';
        needle.dataset.state = 'idle';
      }
      return;
    }
    lastIdleRef.current = '';
    const nearest = Math.round(info.midi);
    const devCents = (info.midi - nearest) * 100;
    noteEl.textContent = midiToNoteName(nearest);
    subEl.textContent = `${info.f0.toFixed(1)} Hz · écart ${devCents >= 0 ? '+' : ''}${devCents.toFixed(0)} ¢`;
    targetEl.textContent = info.targetMidi != null ? midiToNoteName(info.targetMidi) : '—';
    corrEl.textContent = `correction ${info.cents >= 0 ? '+' : ''}${info.cents.toFixed(0)} ¢`;
    needle.style.left = `${(50 + clamp(devCents, -50, 50)).toFixed(1)}%`;
    needle.dataset.state = 'live';
  });

  return (
    <div className="autotune-deck" style={{ ['--deck-accent' as string]: accent }}>
      <div className="at-head">
        <span className="deck-mini-badge">DECK {deckId}</span>
        <button
          type="button"
          className={`btn at-toggle ${at.enabled ? 'active' : ''}`}
          onClick={() => setAutoTune(deckId, { enabled: !at.enabled })}
          disabled={!hasTrack}
          title="Activer / désactiver la correction de hauteur sur ce deck"
        >
          <span className="fx-power-led" />
          AUTO-TUNE {at.enabled ? 'ON' : 'OFF'}
        </button>
      </div>

      <div className="at-controls">
        <div className="at-selects">
          <label className="at-field">
            <span className="knob-label">TONALITÉ CIBLE</span>
            <select
              value={at.key}
              onChange={(e) => setAutoTune(deckId, { key: Number(e.target.value) })}
              title="Tonalité de la gamme cible"
            >
              {NOTE_NAMES.map((n, i) => (
                <option key={n} value={i}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <div className="at-field">
            <span className="knob-label">GAMME</span>
            <div className="param-option-btns">
              <button
                type="button"
                className={`chip tiny ${at.scale === 'major' ? 'active' : ''}`}
                onClick={() => setAutoTune(deckId, { scale: 'major' })}
              >
                MAJEURE
              </button>
              <button
                type="button"
                className={`chip tiny ${at.scale === 'minor' ? 'active' : ''}`}
                onClick={() => setAutoTune(deckId, { scale: 'minor' })}
              >
                MINEURE
              </button>
            </div>
          </div>
          {trackKey && trackKey !== '—' && (
            <button
              type="button"
              className="chip tiny at-trackkey"
              onClick={applyTrackKey}
              title={`Appliquer la tonalité détectée du morceau : ${trackKey}`}
            >
              ♪ {trackKey}
            </button>
          )}
        </div>
        <div className="at-knobs">
          <Knob
            value={at.strength}
            min={0}
            max={1}
            defaultValue={0.8}
            onChange={(v) => setAutoTune(deckId, { strength: v })}
            label="FORCE"
            format={(v) => `${Math.round(v * 100)}%`}
            size={46}
            color={accent}
            title="Force de la correction vers la note cible (0 = aucun effet, 100 % = note quantifiée)"
          />
          <Knob
            value={at.speed}
            min={0}
            max={1}
            defaultValue={0.5}
            onChange={(v) => setAutoTune(deckId, { speed: v })}
            label="VITESSE"
            format={(v) => `${Math.round(v * 100)}%`}
            size={46}
            color={accent}
            title="Vitesse de correction (temps de lissage du pitch : lent = naturel, rapide = effet robotique)"
          />
        </div>
      </div>

      <div className="at-display">
        <div className="at-readout">
          <span className="at-readout-label">DÉTECTÉ</span>
          <span className="at-note" ref={noteRef}>
            —
          </span>
          <span className="at-sub" ref={subRef}>
            inactif
          </span>
        </div>
        <div className="at-meter-wrap">
          <div className="at-meter-track">
            <div className="at-meter-center" />
            <div className="at-meter-needle" ref={needleRef} data-state="idle" />
          </div>
          <div className="at-meter-scale">
            <span>−50 ¢</span>
            <span>0</span>
            <span>+50 ¢</span>
          </div>
        </div>
        <div className="at-readout right">
          <span className="at-readout-label">CIBLE</span>
          <span className="at-target" ref={targetRef}>
            —
          </span>
          <span className="at-sub" ref={corrRef}>
            —
          </span>
        </div>
      </div>

      {!hasTrack && (
        <div className="at-note-hint">Chargez un morceau sur le deck {deckId} pour activer l'Auto-Tune.</div>
      )}
    </div>
  );
}

export function AutoTunePanel() {
  return (
    <section className="autotune-panel" data-guide="autotune">
      <div className="autotune-intro">
        <div className="section-label">AUTO-TUNE · CORRECTION DE HAUTEUR EN TEMPS RÉEL</div>
        <p>
          Détection de la fréquence fondamentale (algorithme YIN sur signal décimé) puis pitch-shifting granulaire à deux
          têtes dans un AudioWorklet : la voix est ramenée sur la note la plus proche de la gamme choisie, sans changer la
          durée ni le tempo. Ce n'est donc pas un simple filtre ni un « master tempo ».
        </p>
      </div>
      <div className="autotune-decks">
        <AutoTuneDeck deckId="A" />
        <AutoTuneDeck deckId="B" />
      </div>
    </section>
  );
}
