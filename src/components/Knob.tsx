import { useEffect, useId, useRef } from 'react';
import { clamp } from '../types';

export interface KnobProps {
  value: number;
  min: number;
  max: number;
  defaultValue?: number;
  onChange: (value: number) => void;
  label?: string;
  unit?: string;
  format?: (value: number) => string;
  valueText?: string;
  size?: number;
  log?: boolean;
  bipolar?: boolean;
  color?: string;
  disabled?: boolean;
  title?: string;
}

function polar(cx: number, cy: number, r: number, deg: number): { x: number; y: number } {
  const rad = ((deg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function arcPath(cx: number, cy: number, r: number, a0: number, a1: number): string {
  if (Math.abs(a1 - a0) < 0.5) return '';
  const start = polar(cx, cy, r, a0);
  const end = polar(cx, cy, r, a1);
  const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
  const sweep = a1 >= a0 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${large} ${sweep} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

const TICKS = Array.from({ length: 11 }, (_, i) => -135 + i * 27);

/**
 * Potentiomètre rotatif tactile : cap radial-gradient mat, graduations externes,
 * marqueur clair, arc discret bleu électrique. Glisser verticalement (ou molette),
 * double-clic = valeur par défaut.
 */
export function Knob({
  value,
  min,
  max,
  defaultValue,
  onChange,
  label,
  unit,
  format,
  valueText,
  size = 42,
  log = false,
  bipolar = false,
  disabled = false,
  title,
}: KnobProps) {
  const lo = log ? Math.max(1e-9, min) : min;
  const toNorm = (v: number): number => {
    if (log) return clamp(Math.log(Math.max(v, lo) / lo) / Math.log(max / lo), 0, 1);
    return clamp((v - min) / (max - min), 0, 1);
  };
  const fromNorm = (n: number): number => {
    if (log) return lo * Math.pow(max / lo, clamp(n, 0, 1));
    return min + clamp(n, 0, 1) * (max - min);
  };

  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const gradId = `knob-grad-${uid}`;

  const norm = toNorm(value);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ id: number; startY: number; startX: number; startNorm: number } | null>(null);
  const normRef = useRef(norm);
  normRef.current = norm;
  const cbRef = useRef(onChange);
  cbRef.current = onChange;
  const fromRef = useRef(fromNorm);
  fromRef.current = fromNorm;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (disabledRef.current) return;
      e.preventDefault();
      const step = e.shiftKey ? 0.005 : 0.02;
      const dir = e.deltaY > 0 ? -1 : 1;
      const n = clamp(normRef.current + dir * step, 0, 1);
      normRef.current = n;
      cbRef.current(fromRef.current(n));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const applyNorm = (n: number) => {
    const c = clamp(n, 0, 1);
    normRef.current = c;
    cbRef.current(fromRef.current(c));
  };

  const reset = () => {
    if (disabled) return;
    const def = defaultValue ?? (bipolar ? 0 : (min + max) / 2);
    applyNorm(toNorm(def));
  };

  const angle = -135 + norm * 270;
  const startAngle = bipolar ? 0 : -135;
  const arc = arcPath(50, 50, 40, startAngle, angle);
  const display = valueText ?? (format ? format(value) : `${value.toFixed(2)}${unit ? ` ${unit}` : ''}`);
  const capRotate = `rotate(${angle.toFixed(2)} 50 50)`;

  return (
    <div
      ref={rootRef}
      className={`knob-control${disabled ? ' disabled' : ''}`}
      title={title ?? label}
      style={{ width: size + 12 }}
    >
      {label && <div className="knob-label">{label}</div>}
      <div
        className="knob-dial"
        style={{ width: size, height: size }}
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onPointerDown={(e) => {
          if (disabled) return;
          e.preventDefault();
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
          dragRef.current = {
            id: e.pointerId,
            startY: e.clientY,
            startX: e.clientX,
            startNorm: normRef.current,
          };
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d || d.id !== e.pointerId) return;
          const range = e.shiftKey ? 520 : 180;
          // vertical (principal) + léger horizontal pour le confort au doigt
          const delta = -(e.clientY - d.startY) / range + (e.clientX - d.startX) / (range * 4);
          applyNorm(d.startNorm + delta);
        }}
        onPointerUp={(e) => {
          const d = dragRef.current;
          if (d && d.id === e.pointerId) dragRef.current = null;
        }}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
        onDoubleClick={reset}
      >
        <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
          <defs>
            <radialGradient id={gradId} cx="36%" cy="30%" r="78%">
              <stop offset="0%" stopColor="#3b3f47" />
              <stop offset="52%" stopColor="#23262b" />
              <stop offset="100%" stopColor="#131417" />
            </radialGradient>
          </defs>

          {/* Graduations externes */}
          {TICKS.map((deg, i) => {
            const major = i % 2 === 0;
            const a = polar(50, 50, major ? 45 : 47, deg);
            const b = polar(50, 50, 49, deg);
            return (
              <line
                key={deg}
                x1={a.x.toFixed(2)}
                y1={a.y.toFixed(2)}
                x2={b.x.toFixed(2)}
                y2={b.y.toFixed(2)}
                stroke={major ? '#4a4f58' : '#343840'}
                strokeWidth={major ? 1.7 : 1.1}
                strokeLinecap="round"
              />
            );
          })}

          {/* Piste + arc de valeur */}
          <path d={arcPath(50, 50, 40, -135, 135)} stroke="#24262b" strokeWidth="2.4" fill="none" strokeLinecap="round" />
          {arc && <path d={arc} stroke="var(--accent)" strokeWidth="2.4" fill="none" strokeLinecap="round" />}

          {bipolar && <line x1="50" y1="7" x2="50" y2="12" stroke="#6c717b" strokeWidth="1.8" strokeLinecap="round" />}

          {/* Cap mat radial-gradient */}
          <circle cx="50" cy="50" r="29" fill={`url(#${gradId})`} stroke="#2b2e34" strokeWidth="1.2" />
          <circle cx="50" cy="50" r="21.5" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />

          {/* Marqueur */}
          <g transform={capRotate}>
            <line x1="50" y1="22.5" x2="50" y2="34" stroke="#dde1e8" strokeWidth="3" strokeLinecap="round" />
          </g>

          {/* Croix centrale (reset double-clic) */}
          <line x1="46.5" y1="50" x2="53.5" y2="50" stroke="#70757f" strokeWidth="1.4" strokeLinecap="round" />
          <line x1="50" y1="46.5" x2="50" y2="53.5" stroke="#70757f" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </div>
      <div className="knob-value">{display}</div>
    </div>
  );
}
