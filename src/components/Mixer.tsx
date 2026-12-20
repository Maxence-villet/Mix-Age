import { memo } from 'react';
import { useAppStore } from '../state/store';
import { MasterOutput } from './MasterOutput';
import { Crossfader } from './Crossfader';
import { BeatSyncPanel } from './BeatSyncPanel';
import { Knob } from './Knob';
import { Fader } from './Fader';
import { DECK_COLORS } from '../types';
import type { DeckId } from '../types';

const MiniChannel = memo(function MiniChannel({ id }: { id: DeckId }) {
  const volume = useAppStore((s) => s.decks[id].volume);
  const cueOn = useAppStore((s) => s.decks[id].cueOn);
  const setDeckVolume = useAppStore((s) => s.setDeckVolume);
  const toggleCue = useAppStore((s) => s.toggleCue);
  return (
    <div className="mixer-mini-channel" style={{ ['--deck-accent' as string]: DECK_COLORS[id] }}>
      <span className="mmc-label" style={{ color: DECK_COLORS[id] }}>
        {id}
      </span>
      <Fader
        value={volume}
        onChange={(v) => setDeckVolume(id, v)}
        color={DECK_COLORS[id]}
        defaultValue={0.85}
        className="mmc-fader"
        ariaLabel={`Volume deck ${id}`}
      />
      <button
        type="button"
        className={`cue-btn small ${cueOn ? 'active' : ''}`}
        onClick={() => toggleCue(id)}
        title={`Pré-écoute PFL deck ${id}`}
      >
        CUE
      </button>
    </div>
  );
});

export const Mixer = memo(function Mixer() {
  const cueMix = useAppStore((s) => s.master.cueMix);
  const cueVolume = useAppStore((s) => s.master.cueVolume);
  const splitCue = useAppStore((s) => s.master.splitCue);
  const setCueMix = useAppStore((s) => s.setCueMix);
  const setCueVolume = useAppStore((s) => s.setCueVolume);
  const toggleSplitCue = useAppStore((s) => s.toggleSplitCue);
  const masterTogglePlay = useAppStore((s) => s.masterTogglePlay);
  const anyPlaying = useAppStore((s) => s.decks.A.playing || s.decks.B.playing);
  const setCrossfader = useAppStore((s) => s.setCrossfader);

  return (
    <section className="mixer panel" data-guide="mixer">
      <div className="mixer-head">
        <span className="mixer-title">MIXER</span>
        <span className="mixer-sub">TABLE DE MIXAGE CENTRALE</span>
      </div>

      <BeatSyncPanel />
      <Crossfader />

      <div className="mixer-grid">
        <div className="mixer-block master-block">
          <MasterOutput />
        </div>
        <div className="mixer-block cue-block" data-guide="cue">
          <div className="section-label">CASQUE / PRÉ-ÉCOUTE</div>
          <div className="cue-knobs">
            <Knob
              value={cueMix}
              min={0}
              max={1}
              defaultValue={0}
              onChange={setCueMix}
              label="CUE / MASTER"
              format={(v) => (v < 0.02 ? 'CUE' : v > 0.98 ? 'MASTER' : `${Math.round((1 - v) * 100)}/${Math.round(v * 100)}`)}
              size={46}
              color="#3df5ff"
              title="Mix casque : CUE (pré-écoute) ↔ MASTER"
            />
            <Knob
              value={cueVolume}
              min={0}
              max={1}
              defaultValue={0.7}
              onChange={setCueVolume}
              label="VOL. CASQUE"
              format={(v) => `${Math.round(v * 100)}%`}
              size={46}
              color="#3df5ff"
              title="Volume du bus casque"
            />
          </div>
          <button
            type="button"
            className={`btn split-btn ${splitCue ? 'active' : ''}`}
            onClick={toggleSplitCue}
            title="Split cue : casque à gauche, master à droite, sur une seule sortie stéréo"
          >
            SPLIT CUE {splitCue ? 'ON' : 'OFF'}
          </button>
          <p className="cue-note">
            Le navigateur ne permet pas de router le casque vers une seconde sortie physique de façon fiable : le bus
            casque est donc renvoyé dans la sortie principale (ou séparé en stéréo avec SPLIT CUE : CUE à gauche, MASTER
            à droite).
          </p>
        </div>
      </div>

      <div className="mixer-channel-row">
        <MiniChannel id="A" />
        <MiniChannel id="B" />
        <div className="mmc-cross-note">
          <span>VOL. VOIES</span>
          <button type="button" className="chip tiny" onClick={() => setCrossfader(0.5)} title="Recentrer le crossfader">
            CENTRER XF
          </button>
        </div>
      </div>

      <div className="mixer-global">
        <button
          type="button"
          className={`btn master-play ${anyPlaying ? 'active' : ''}`}
          onClick={masterTogglePlay}
          title="Lancer ou mettre en pause les deux decks"
        >
          {anyPlaying ? '❚❚ MASTER PAUSE' : '▶ MASTER PLAY'}
        </button>
      </div>
    </section>
  );
});
