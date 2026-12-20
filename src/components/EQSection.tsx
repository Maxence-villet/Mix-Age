import { memo } from 'react';
import type { DeckId } from '../types';
import { useAppStore } from '../state/store';
import { Knob } from './Knob';
import { formatEqDb, formatFilterValue, formatLinearDb } from '../utils/format';

const BANDS: Array<{ band: 'high' | 'mid' | 'low'; label: string; color: string }> = [
  { band: 'high', label: 'HIGH', color: '#ffd23f' },
  { band: 'mid', label: 'MID', color: '#3df5ff' },
  { band: 'low', label: 'LOW', color: '#ff8a3d' },
];

export const EQSection = memo(function EQSection({ deckId }: { deckId: DeckId }) {
  const eq = useAppStore((s) => s.decks[deckId].eq);
  const kills = useAppStore((s) => s.decks[deckId].kills);
  const filter = useAppStore((s) => s.decks[deckId].filter);
  const gain = useAppStore((s) => s.decks[deckId].gain);
  const setEqBand = useAppStore((s) => s.setEqBand);
  const toggleKill = useAppStore((s) => s.toggleKill);
  const setFilter = useAppStore((s) => s.setFilter);
  const setGain = useAppStore((s) => s.setGain);

  return (
    <div className="eq-section" data-guide={`eq-${deckId}`}>
      <div className="eq-knobs">
        {BANDS.map((b) => (
          <div key={b.band} className="eq-band">
            <Knob
              value={eq[b.band]}
              min={-1}
              max={1}
              defaultValue={0}
              bipolar
              color={b.color}
              onChange={(v) => setEqBand(deckId, b.band, v)}
              label={b.label}
              valueText={kills[b.band] ? 'KILL' : formatEqDb(eq[b.band])}
              size={48}
              title={`${b.label} : −26 dB à +6 dB (bipolar, double-clic = 0 dB)`}
            />
            <button
              type="button"
              className={`kill-btn ${kills[b.band] ? 'active' : ''}`}
              onClick={() => toggleKill(deckId, b.band)}
              data-guide={`kill-${b.band}-${deckId}`}
              title={`KILL ${b.label} : coupe totalement la bande`}
            >
              KILL
            </button>
          </div>
        ))}
      </div>
      <div className="eq-extra">
        <Knob
          value={filter}
          min={-1}
          max={1}
          defaultValue={0}
          bipolar
          color="#b06bff"
          onChange={(v) => setFilter(deckId, v)}
          label="FILTRE"
          format={formatFilterValue}
          size={50}
          title="Filtre : à gauche = passe-bas, à droite = passe-haut, centre = bypass"
        />
        <Knob
          value={gain}
          min={0}
          max={1.5}
          defaultValue={1}
          color="#39ff88"
          onChange={(v) => setGain(deckId, v)}
          label="GAIN"
          format={formatLinearDb}
          size={50}
          title="Gain d'entrée du canal (trim) : 0 à +3.5 dB"
        />
      </div>
    </div>
  );
});
