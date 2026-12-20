import { useRef, useState } from 'react';
import { useAppStore } from '../state/store';

const ACCEPT = 'audio/*,video/mp4,.mp3,.wav,.aac,.m4a,.ogg,.oga,.opus,.flac,.webm,.aiff,.aif';

export function TrackLoader() {
  const importFiles = useAppStore((s) => s.importFiles);
  const tracks = useAppStore((s) => s.tracks);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handleFiles = (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    void importFiles(arr);
  };

  const analyzing = tracks.filter((t) => t.status === 'analyzing').length;

  return (
    <div
      className={`track-loader ${dragging ? 'dragging' : ''}`}
      data-guide="loader"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) handleFiles(e.dataTransfer.files);
      }}
    >
      <input
        ref={inputRef}
        type="file"
        className="visually-hidden"
        accept={ACCEPT}
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) handleFiles(e.target.files);
          e.currentTarget.value = '';
        }}
      />
      <div className="loader-text">
        <div className="loader-title">IMPORTEZ VOS MORCEAUX</div>
        <div className="loader-sub">
          MP3 · WAV · AAC · M4A · OGG · FLAC — sélection multiple depuis le téléphone ou l'ordinateur
        </div>
      </div>
      <button type="button" className="btn import-btn" onClick={() => inputRef.current?.click()} data-guide="import">
        ＋ IMPORTER DES MORCEAUX
      </button>
      {analyzing > 0 && (
        <div className="loader-analyzing">
          Analyse en cours : {analyzing} morceau{analyzing > 1 ? 'x' : ''}… (BPM, tonalité, waveform)
        </div>
      )}
      <div className="loader-note">
        Glisser-déposer accepté. Tout est stocké uniquement en mémoire : au rechargement de la page, la table repart à
        zéro (aucun morceau, aucun réglage, aucun historique conservé).
      </div>
    </div>
  );
}
