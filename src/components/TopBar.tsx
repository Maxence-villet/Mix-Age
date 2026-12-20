import { useRef } from 'react';
import { useAppStore } from '../state/store';
import { MasterOutput } from './MasterOutput';

const ACCEPT = 'audio/*,video/mp4,.mp3,.wav,.aac,.m4a,.ogg,.oga,.opus,.flac,.webm,.aiff,.aif';

export function TopBar({ guideOpen, onToggleGuide }: { guideOpen: boolean; onToggleGuide: () => void }) {
  const initAudio = useAppStore((s) => s.initAudio);
  const audioReady = useAppStore((s) => s.ui.audioReady);
  const engineError = useAppStore((s) => s.ui.engineError);
  const fullscreen = useAppStore((s) => s.ui.fullscreen);
  const toggleFullscreen = useAppStore((s) => s.toggleFullscreen);
  const masterTogglePlay = useAppStore((s) => s.masterTogglePlay);
  const anyPlaying = useAppStore((s) => s.decks.A.playing || s.decks.B.playing);
  const panic = useAppStore((s) => s.panic);
  const resetTable = useAppStore((s) => s.resetTable);
  const importFiles = useAppStore((s) => s.importFiles);
  const inputRef = useRef<HTMLInputElement | null>(null);

  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark">
          MIX<span>AGE</span>
        </div>
        <div className="brand-sub">VIRTUAL DJ CONSOLE</div>
      </div>

      <div className="topbar-master">
        <MasterOutput compact />
      </div>

      <div className="topbar-actions">
        <input
          ref={inputRef}
          type="file"
          className="visually-hidden"
          accept={ACCEPT}
          multiple
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) void importFiles(Array.from(e.target.files));
            e.currentTarget.value = '';
          }}
        />
        <button
          type="button"
          className={`btn top-btn guide-top${guideOpen ? ' active' : ''}`}
          onClick={onToggleGuide}
          title="Didacticiel / Guides : ouvrir le didacticiel interactif (optionnel)"
          aria-expanded={guideOpen}
          aria-controls="tutorial-panel"
          data-guide="guide-open"
        >
          <span className="guide-btn-long">DIDACTICIEL</span>
          <span className="guide-btn-short">GUIDE</span>
        </button>
        <button type="button" className="btn top-btn import-top" onClick={() => inputRef.current?.click()} title="Importer des morceaux">
          ＋ IMPORTER
        </button>
        <button
          type="button"
          className={`btn top-btn master-play-top ${anyPlaying ? 'active' : ''}`}
          onClick={masterTogglePlay}
          title="Master Play / Pause : lance ou met en pause les deux decks"
        >
          {anyPlaying ? '❚❚' : '▶'}
        </button>
        <button
          type="button"
          className={`btn top-btn ${fullscreen ? 'active' : ''}`}
          onClick={() => void toggleFullscreen()}
          title="Mode plein écran"
        >
          ⛶
        </button>
        <button type="button" className="btn top-btn" onClick={resetTable} title="Réinitialiser toute la table (réglages, decks, effets)">
          RESET
        </button>
        <button type="button" className="btn top-btn panic" onClick={panic} title="PANIC / STOP ALL : arrête immédiatement les decks et tous les effets">
          PANIC
        </button>
        <button
          type="button"
          className={`audio-status ${audioReady ? 'on' : ''} ${engineError ? 'err' : ''}`}
          onClick={() => void initAudio()}
          title={engineError ?? (audioReady ? 'Contexte audio actif' : "Cliquer pour activer l'audio")}
        >
          <span className="status-dot" />
          {audioReady ? 'AUDIO ON' : 'AUDIO OFF'}
        </button>
      </div>
    </header>
  );
}
