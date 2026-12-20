import { useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { FX_BY_TYPE, PAD_BANKS } from '../fx/fxDefs';
import type { PadBankItem } from '../fx/fxDefs';
import type { DeckId, FxParamDef } from '../types';
import { clamp } from '../types';
import { useAppStore } from '../state/store';
import { Knob } from './Knob';
import { Fader } from './Fader';
import { formatHz } from '../utils/format';

type KnobKey = 'intensity' | 'level' | 'p1' | 'p2' | 'p3' | 'p4';
const KNOB_KEYS: KnobKey[] = ['intensity', 'level', 'p1', 'p2', 'p3', 'p4'];

function snapToOption(options: FxParamDef['options'], v: number): number {
  if (!options || options.length === 0) return v;
  let best = options[0].value;
  let bestDist = Math.abs(v - best);
  for (const o of options) {
    const d = Math.abs(v - o.value);
    if (d < bestDist) {
      best = o.value;
      bestDist = d;
    }
  }
  return best;
}

function formatFxParam(v: number, def: FxParamDef): string {
  if (def.options) {
    const snapped = snapToOption(def.options, v);
    const opt = def.options.find((o) => Math.abs(o.value - snapped) < 1e-4);
    if (opt) return opt.label;
  }
  if (def.unit === 'Hz') return formatHz(v);
  if (def.unit === 'ms') return `${Math.round(v)} ms`;
  if (def.unit === 's') return v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`;
  if (def.unit === 'Q') return `Q ${v.toFixed(1)}`;
  if (def.unit === 'temps') return `${v} t.`;
  if (def.min >= 0 && def.max <= 1) return `${Math.round(v * 100)}%`;
  return v.toFixed(2);
}

interface KnobSpec {
  key: KnobKey;
  label: string;
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  log?: boolean;
  options?: FxParamDef['options'];
  format: (v: number) => string;
  hint: string;
}

function buildKnobSpecs(
  deckId: DeckId,
  fxSelected: keyof typeof FX_BY_TYPE,
  cur: { intensity: number; level: number; params: Record<string, number> },
): KnobSpec[] {
  const def = FX_BY_TYPE[fxSelected];
  const specs: KnobSpec[] = [
    {
      key: 'intensity',
      label: 'INTENSITÉ',
      value: cur.intensity,
      min: 0,
      max: 1,
      defaultValue: def.defaultIntensity,
      format: (v) => `${Math.round(v * 100)}%`,
      hint: `Dosage de ${def.label} sur le deck ${deckId} (dry/wet)`,
    },
    {
      key: 'level',
      label: 'NIVEAU',
      value: cur.level,
      min: 0,
      max: 1,
      defaultValue: def.defaultLevel,
      format: (v) => `${Math.round(v * 100)}%`,
      hint: `Niveau de sortie de l'effet sur le deck ${deckId}`,
    },
  ];
  for (const p of def.params.slice(0, 4)) {
    const key = p.key as KnobKey;
    specs.push({
      key,
      label: p.label,
      value: cur.params[p.key] ?? p.default,
      min: p.min,
      max: p.max,
      defaultValue: p.default,
      log: p.log,
      options: p.options,
      format: (v) => formatFxParam(v, p),
      hint: `${p.label} — ${def.label} (deck ${deckId})`,
    });
  }
  return specs;
}

function specToNorm(spec: KnobSpec, v: number): number {
  if (spec.log) {
    const lo = Math.max(1e-9, spec.min);
    return clamp(Math.log(Math.max(v, lo) / lo) / Math.log(spec.max / lo), 0, 1);
  }
  return clamp((v - spec.min) / (spec.max - spec.min), 0, 1);
}

function normToSpecValue(spec: KnobSpec, n: number): number {
  if (spec.log) {
    const lo = Math.max(1e-9, spec.min);
    return lo * Math.pow(spec.max / lo, clamp(n, 0, 1));
  }
  const v = spec.min + clamp(n, 0, 1) * (spec.max - spec.min);
  return spec.options ? snapToOption(spec.options, v) : v;
}

function useFxUpdater() {
  const updateDeckFx = useAppStore((s) => s.updateDeckFx);
  return (deckId: DeckId, key: KnobKey, v: number): void => {
    if (key === 'intensity') updateDeckFx(deckId, { intensity: v });
    else if (key === 'level') updateDeckFx(deckId, { level: v });
    else updateDeckFx(deckId, { params: { [key]: v } });
  };
}

/**
 * Un panneau d'effet bordé (deck A ou B) : 6 knobs réels
 * (INTENSITÉ, NIVEAU, P1..P4) + indicateur ON/OFF rectangulaire bleu.
 */
function FxPanel({ deckId }: { deckId: DeckId }) {
  const fxSelected = useAppStore((s) => s.fxSelected);
  const st = useAppStore((s) => s.decks[deckId].fx[s.fxSelected]);
  const setFxEnabledForDeck = useAppStore((s) => s.setFxEnabledForDeck);
  const fxFaderKey = useAppStore((s) => s.fxFaderKey);
  const setFxFaderKey = useAppStore((s) => s.setFxFaderKey);
  const update = useFxUpdater();

  const def = FX_BY_TYPE[fxSelected];
  const specs = buildKnobSpecs(deckId, fxSelected, st);

  return (
    <div className={`fx-panel fx-panel-${deckId}`} data-deck={deckId} data-guide={`fx-panel-${deckId}`}>
      <div className="fx-panel-head">
        <span className="fx-panel-deck">{deckId}</span>
        <span className="fx-panel-name" title={`${def.label} — ${def.description}`}>
          {def.label}
        </span>
        <button
          type="button"
          className={`fx-toggle ${st.enabled ? 'on' : ''}`}
          aria-pressed={st.enabled}
          onClick={() => setFxEnabledForDeck(deckId, fxSelected, !st.enabled)}
          title={`Activer / désactiver ${def.label} sur le deck ${deckId}`}
        >
          <span className="fx-toggle-ind" />
          <span className="fx-toggle-text">{st.enabled ? 'ON' : 'OFF'}</span>
        </button>
      </div>

      <div className="fx-knobs">
        {specs.map((spec) => (
          <div
            key={spec.key}
            className={`fx-knob-cell ${fxFaderKey === spec.key ? 'sel' : ''}`}
            onPointerDown={() => setFxFaderKey(spec.key)}
          >
            <Knob
              value={spec.value}
              min={spec.min}
              max={spec.max}
              defaultValue={spec.defaultValue}
              log={spec.log}
              onChange={(v) => update(deckId, spec.key, spec.options ? snapToOption(spec.options, v) : v)}
              label={spec.label}
              format={spec.format}
              size={42}
              title={spec.hint}
            />
            {spec.options && (
              <button
                type="button"
                className="fx-opt-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  const opts = spec.options!;
                  const idx = opts.findIndex((o) => Math.abs(o.value - spec.value) < 1e-4);
                  const next = opts[(idx + 1) % opts.length];
                  update(deckId, spec.key, next.value);
                }}
                title={`Option suivante (${spec.options.map((o) => o.label).join(' / ')})`}
              >
                {spec.format(spec.value)} ▾
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Deux faders horizontaux (DECK A / DECK B) liés au paramètre sélectionné
 * (cliquer un knob dans un panneau choisit le paramètre contrôlé).
 */
function FxFaderRow() {
  const fxSelected = useAppStore((s) => s.fxSelected);
  const fxFaderKey = useAppStore((s) => s.fxFaderKey);
  const fxA = useAppStore((s) => s.decks.A.fx[s.fxSelected]);
  const fxB = useAppStore((s) => s.decks.B.fx[s.fxSelected]);
  const setFxFaderKey = useAppStore((s) => s.setFxFaderKey);
  const updateDeckFx = useAppStore((s) => s.updateDeckFx);
  const def = FX_BY_TYPE[fxSelected];

  const key = (KNOB_KEYS as string[]).includes(fxFaderKey) ? (fxFaderKey as KnobKey) : 'intensity';
  const refSpec = buildKnobSpecs('A', fxSelected, fxA).find((s) => s.key === key)!;
  const knobIndex = key === 'intensity' ? 0 : key === 'level' ? 1 : 2 + def.params.findIndex((p) => p.key === key);

  return (
    <div className="fx-fader-row">
      <div
        className="fx-fader-title"
        title="Cliquez un knob d'un panneau pour choisir le paramètre piloté par ces faders"
        onClick={() => setFxFaderKey(KNOB_KEYS[(Math.max(0, knobIndex) + 1) % KNOB_KEYS.length])}
      >
        <span>FADERS · DECK A / B</span>
        <b>{refSpec.label}</b>
      </div>
      {(['A', 'B'] as DeckId[]).map((deckId) => {
        const spec = buildKnobSpecs(deckId, fxSelected, deckId === 'A' ? fxA : fxB).find((s) => s.key === key)!;
        const norm = specToNorm(spec, spec.value);
        return (
          <div className="fx-fader-cell" key={deckId}>
            <span className="fx-fader-deck">{deckId}</span>
            <Fader
              value={norm}
              onChange={(n) => {
                const v = normToSpecValue(spec, n);
                if (key === 'intensity') updateDeckFx(deckId, { intensity: v });
                else if (key === 'level') updateDeckFx(deckId, { level: v });
                else updateDeckFx(deckId, { params: { [key]: v } });
              }}
              orientation="horizontal"
              defaultValue={specToNorm(spec, spec.defaultValue)}
              className="fx-fader"
              thumbWidth={22}
              ariaLabel={`${spec.label} — deck ${deckId}`}
            />
            <span className="fx-fader-val">{spec.format(spec.value)}</span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Pad déclencheur (grille 2×6) :
 *  - FX : appui court = verrouiller / arrêter, appui long = maintenir (momentané) ;
 *  - LOOP : active / désactive l'auto-loop du deck sur la longueur indiquée.
 */
function FxPad({ deckId, item }: { deckId: DeckId; item: PadBankItem }) {
  const selectFx = useAppStore((s) => s.selectFx);
  const setFxEnabledForDeck = useAppStore((s) => s.setFxEnabledForDeck);
  const toggleAutoLoop = useAppStore((s) => s.toggleAutoLoop);
  const hasTrack = useAppStore((s) => !!s.decks[deckId].trackId);
  const fxOn = useAppStore((s) => (item.kind === 'fx' && item.type ? s.decks[deckId].fx[item.type].enabled : false));
  const loopOn = useAppStore(
    (s) => item.kind === 'loop' && s.decks[deckId].loop?.active === true && s.decks[deckId].loop?.beats === item.beats,
  );
  const active = item.kind === 'fx' ? fxOn : loopOn;
  const press = useRef({ pressed: false, wasOn: false, held: false, timer: 0 });

  const clearTimer = () => {
    if (press.current.timer) {
      window.clearTimeout(press.current.timer);
      press.current.timer = 0;
    }
  };

  const down = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (item.kind === 'loop') {
      toggleAutoLoop(deckId, item.beats!);
      return;
    }
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const type = item.type!;
    clearTimer();
    selectFx(type);
    const current = useAppStore.getState().decks[deckId].fx[type].enabled;
    press.current = { pressed: true, wasOn: current, held: false, timer: 0 };
    if (!current) setFxEnabledForDeck(deckId, type, true);
    press.current.timer = window.setTimeout(() => {
      press.current.timer = 0;
      press.current.held = true;
    }, 420);
  };

  const release = () => {
    if (item.kind !== 'fx') return;
    if (!press.current.pressed) return;
    const { wasOn, held } = press.current;
    clearTimer();
    press.current.pressed = false;
    press.current.held = false;
    if (held) {
      if (!wasOn) setFxEnabledForDeck(deckId, item.type!, false);
    } else if (wasOn) {
      setFxEnabledForDeck(deckId, item.type!, false);
    }
  };

  return (
    <button
      type="button"
      className={`fx-pad ${item.kind === 'loop' ? 'loop' : 'fx'} ${active ? 'on' : ''}`}
      aria-pressed={active}
      data-guide={`fx-pad-${deckId}-${item.kind === 'fx' ? item.type : `loop-${item.beats}`}`}
      disabled={item.kind === 'loop' && !hasTrack}
      onPointerDown={down}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        if (item.kind === 'fx') {
          selectFx(item.type!);
          setFxEnabledForDeck(deckId, item.type!, !active);
        } else {
          toggleAutoLoop(deckId, item.beats!);
        }
      }}
      title={
        item.kind === 'fx'
          ? `${item.name} sur le deck ${deckId} — appui court : verrouiller / arrêter · appui long : maintenir`
          : `${item.name} sur le deck ${deckId} — activer / désactiver la boucle`
      }
    >
      <span className="fx-ind" />
      <span className="fx-pad-name">{item.name}</span>
      <span className="fx-pad-note">{item.note}</span>
    </button>
  );
}

/**
 * Interface FX en trois zones (design plugin / drum kit minimaliste) :
 *  1. deux panneaux bordés de 6 knobs (deck A / deck B) + faders liés,
 *  2. sélecteur de banque « < 0 > »,
 *  3. grille 2×6 de pads déclencheurs (rangée A / rangée B).
 */
export function FXSection() {
  const padBank = useAppStore((s) => s.padBank);
  const setPadBank = useAppStore((s) => s.setPadBank);
  const fxSelected = useAppStore((s) => s.fxSelected);
  const bank = PAD_BANKS[((padBank % PAD_BANKS.length) + PAD_BANKS.length) % PAD_BANKS.length];

  return (
    <section className="fx-section" data-fx={fxSelected} data-bank={bank.id} data-guide="fx">
      <div className="fx-zone fx-zone-panels">
        <FxPanel deckId="A" />
        <FxPanel deckId="B" />
      </div>

      <FxFaderRow />

      <div className="fx-bank-bar" role="group" aria-label="Banque de pads" data-guide="fx-bank">
        <button
          type="button"
          className="fx-bank-btn prev"
          onClick={() => setPadBank(bank.id - 1)}
          aria-label="Banque précédente"
          title="Banque précédente"
        >
          {'<'}
        </button>
        <div className="fx-bank-id">
          <span className="fx-bank-num">{bank.id}</span>
          <span className="fx-bank-name">{bank.name}</span>
        </div>
        <button
          type="button"
          className="fx-bank-btn next"
          onClick={() => setPadBank(bank.id + 1)}
          aria-label="Banque suivante"
          title="Banque suivante"
        >
          {'>'}
        </button>
      </div>

      <div className="fx-pads" aria-label={`Pads ${bank.name}`} data-guide="fx-pads">
        {(['A', 'B'] as DeckId[]).map((deckId) => (
          <div className="fx-pad-row" key={deckId} data-deck={deckId}>
            <span className="fx-pad-rowlabel" aria-hidden="true">
              {deckId}
            </span>
            {bank.pads.map((item) => (
              <FxPad key={`${deckId}-${bank.id}-${item.name}`} deckId={deckId} item={item} />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
