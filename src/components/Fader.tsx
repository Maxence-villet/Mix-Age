import { useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { clamp } from '../types';

export interface FaderProps {
  value: number; // normalisé 0..1
  onChange: (value: number) => void;
  orientation?: 'vertical' | 'horizontal';
  bipolar?: boolean;
  defaultValue?: number;
  color?: string;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
  thumbWidth?: number;
}

/**
 * Fader tactile (vertical ou horizontal) avec saut direct + glisser, molette et double-clic de remise à zéro.
 */
export function Fader({
  value,
  onChange,
  orientation = 'vertical',
  bipolar = false,
  defaultValue,
  className = '',
  ariaLabel,
  disabled = false,
  thumbWidth = 26,
}: FaderProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ id: number } | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const cbRef = useRef(onChange);
  cbRef.current = onChange;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const computeFromEvent = (clientX: number, clientY: number): number => {
    const el = rootRef.current;
    if (!el) return valueRef.current;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return valueRef.current;
    if (orientation === 'vertical') {
      return clamp(1 - (clientY - r.top) / r.height, 0, 1);
    }
    return clamp((clientX - r.left) / r.width, 0, 1);
  };

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (disabledRef.current) return;
      e.preventDefault();
      const step = e.shiftKey ? 0.005 : 0.02;
      const dir = e.deltaY > 0 ? -1 : 1;
      cbRef.current(clamp(valueRef.current + dir * step, 0, 1));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const handleDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    dragRef.current = { id: e.pointerId };
    cbRef.current(computeFromEvent(e.clientX, e.clientY));
  };

  const handleMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || dragRef.current.id !== e.pointerId) return;
    cbRef.current(computeFromEvent(e.clientX, e.clientY));
  };

  const handleUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current && dragRef.current.id === e.pointerId) dragRef.current = null;
  };

  const pct = `${(clamp(value, 0, 1) * 100).toFixed(2)}%`;
  const accent = 'var(--accent)';
  const trackEl = (() => {
    if (orientation === 'vertical') {
      return (
        <>
          <div className="fader-rail" />
          <div className="fader-fill" style={{ height: `calc(${thumbWidth}px / 2 + (100% - ${thumbWidth}px) * ${pct})` }} />
          {bipolar && <div className="fader-center-mark" />}
          <div
            className="fader-thumb"
            style={{
              bottom: `calc(${thumbWidth}px / 2 + (100% - ${thumbWidth}px) * ${pct} - ${thumbWidth / 2}px)`,
            }}
          >
            <span className="fader-thumb-grip" />
          </div>
        </>
      );
    }
    return (
      <>
        <div className="fader-rail" />
        <div className="fader-fill" style={{ width: `calc(${thumbWidth}px / 2 + (100% - ${thumbWidth}px) * ${pct})` }} />
        {bipolar && <div className="fader-center-mark fader-center-mark-h" />}
        <div
          className="fader-thumb fader-thumb-h"
          style={{
            left: `calc(${thumbWidth}px / 2 + (100% - ${thumbWidth}px) * ${pct} - ${thumbWidth / 2}px)`,
          }}
        >
          <span className="fader-thumb-grip" />
        </div>
      </>
    );
  })();

  return (
    <div
      ref={rootRef}
      className={`fader fader-${orientation} ${bipolar ? 'bipolar' : ''} ${disabled ? 'disabled' : ''} ${className}`}
      role="slider"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={1}
      aria-valuenow={value}
      onPointerDown={handleDown}
      onPointerMove={handleMove}
      onPointerUp={handleUp}
      onPointerCancel={handleUp}
      onDoubleClick={() => {
        if (disabled) return;
        const def = defaultValue ?? (bipolar ? 0.5 : 0.5);
        cbRef.current(def);
      }}
      onContextMenu={(e) => e.preventDefault()}
      style={{ ['--fader-accent' as string]: accent }}
    >
      {trackEl}
    </div>
  );
}
