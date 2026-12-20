import { memo, useRef } from 'react';
import { useAppStore } from '../state/store';
import { getEngine } from '../audio/engine';
import { useRaf } from '../hooks';
import { LevelMeter } from './LevelMeter';
import { Fader } from './Fader';

/**
 * Sortie master : VU-mètre stéréo, LED de clipping, volume master, mute.
 * En mode compact (barre supérieure) : uniquement VU horizontal + dB + clip + mute.
 */
export const MasterOutput = memo(function MasterOutput({ compact = false }: { compact?: boolean }) {
  const volume = useAppStore((s) => s.master.volume);
  const muted = useAppStore((s) => s.master.muted);
  const setMasterVolume = useAppStore((s) => s.setMasterVolume);
  const toggleMasterMute = useAppStore((s) => s.toggleMasterMute);
  const dbRef = useRef<HTMLSpanElement | null>(null);
  const clipRef = useRef<HTMLSpanElement | null>(null);
  const clipUntilRef = useRef(0);
  const lastRef = useRef(0);

  useRaf((now) => {
    if (now - lastRef.current < 55) return;
    lastRef.current = now;
    const lv = getEngine().getMasterLevels();
    const peak = Math.max(lv.peakL, lv.peakR);
    const db = peak > 0.00001 ? 20 * Math.log10(peak) : -100;
    if (dbRef.current) {
      dbRef.current.textContent = db <= -59 ? '-∞ dB' : `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;
    }
    if (lv.clip) clipUntilRef.current = now + 900;
    if (clipRef.current) {
      clipRef.current.classList.toggle('on', now < clipUntilRef.current);
    }
  });

  if (compact) {
    return (
      <div className="master-output compact" data-guide="master-top">
        <LevelMeter getLevels={() => getEngine().getMasterLevels()} orientation="horizontal" width={104} height={14} segments={18} />
        <span className="master-db" ref={dbRef}>
          -∞ dB
        </span>
        <span className="clip-led" ref={clipRef} title="Écrêtage / saturation (clipping)" />
        <button
          type="button"
          className={`chip tiny ${muted ? 'danger active' : ''}`}
          onClick={toggleMasterMute}
          title="Couper le son master (MUTE)"
        >
          MUTE
        </button>
      </div>
    );
  }

  return (
    <div className="master-output" data-guide="master">
      <div className="section-label">MASTER</div>
      <div className="master-body">
        <div className="master-meter-wrap">
          <LevelMeter getLevels={() => getEngine().getMasterLevels()} orientation="vertical" width={28} height={142} segments={26} />
          <div className="master-meter-labels">
            <span>L</span>
            <span>R</span>
          </div>
        </div>
        <div className="master-fader-wrap">
          <Fader
            value={volume}
            onChange={setMasterVolume}
            color="#39ff88"
            defaultValue={0.8}
            ariaLabel="Volume master"
            className="master-fader"
          />
          <div className="channel-vol-label">{Math.round(volume * 100)}%</div>
        </div>
      </div>
      <div className="master-readouts">
        <span className="master-db" ref={dbRef}>
          -∞ dB
        </span>
        <span className="clip-wrap">
          <span className="clip-led" ref={clipRef} />
          <span className="clip-label">CLIP</span>
        </span>
      </div>
      <button
        type="button"
        className={`btn mute-btn ${muted ? 'active danger' : ''}`}
        onClick={toggleMasterMute}
        title="Couper le son master"
      >
        {muted ? 'MUET' : 'MUTE'}
      </button>
    </div>
  );
});
