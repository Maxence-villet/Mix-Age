import { memo } from 'react';
import { useAppStore } from '../state/store';
import { Fader } from './Fader';
import { Knob } from './Knob';

export const Crossfader = memo(function Crossfader() {
  const crossfader = useAppStore((s) => s.master.crossfader);
  const curve = useAppStore((s) => s.master.curve);
  const setCrossfader = useAppStore((s) => s.setCrossfader);
  const setCrossfaderCurve = useAppStore((s) => s.setCrossfaderCurve);
  const cutCrossfader = useAppStore((s) => s.cutCrossfader);

  return (
    <div className="crossfader-panel" data-guide="crossfader">
      <div className="section-head">
        <span className="section-label">CROSSFADER</span>
        <Knob
          value={curve}
          min={0}
          max={1}
          defaultValue={0.35}
          onChange={setCrossfaderCurve}
          label="COURBE"
          format={(v) => (v < 0.18 ? 'FONDU' : v < 0.68 ? 'LINÉAIRE' : 'CUT')}
          size={40}
          color="#e8ecf5"
          title="Courbe du crossfader : fondu doux (equal-power) → cut scratch"
        />
      </div>
      <div className="crossfader-main">
        <button
          type="button"
          className={`cut-btn cut-a ${crossfader <= 0.01 ? 'active' : ''}`}
          onClick={() => cutCrossfader('A')}
          data-guide="cut-a"
          title="Cut rapide : renvoie tout sur le deck A"
        >
          CUT A
        </button>
        <div className="crossfader-track">
          <span className="xf-label xf-a">A</span>
          <Fader
            value={crossfader}
            onChange={setCrossfader}
            orientation="horizontal"
            defaultValue={0.5}
            color="#a78bfa"
            className="crossfader-fader"
            thumbWidth={36}
            ariaLabel="Crossfader"
          />
          <span className="xf-label xf-b">B</span>
        </div>
        <button
          type="button"
          className={`cut-btn cut-b ${crossfader >= 0.99 ? 'active' : ''}`}
          onClick={() => cutCrossfader('B')}
          data-guide="cut-b"
          title="Cut rapide : renvoie tout sur le deck B"
        >
          CUT B
        </button>
      </div>
      <div className="xf-legend">
        <span>GAUCHE : A SEUL</span>
        <span>CENTRE : A + B</span>
        <span>DROITE : B SEUL</span>
      </div>
    </div>
  );
});
