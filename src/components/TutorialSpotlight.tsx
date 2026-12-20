import { useEffect, useState } from 'react';

interface HoleRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface SpotlightState {
  rects: HoleRect[];
  vw: number;
  vh: number;
}

/**
 * Voile sombre non bloquant avec découpe autour des contrôles de l'étape courante.
 * `pointer-events: none` : l'utilisateur peut continuer à manipuler toutes les platines.
 */
export function TutorialSpotlight({ targets, active }: { targets: string[]; active: boolean }) {
  const [state, setState] = useState<SpotlightState>({ rects: [], vw: 0, vh: 0 });

  useEffect(() => {
    if (!active) {
      setState({ rects: [], vw: 0, vh: 0 });
      return;
    }
    let raf = 0;
    let lastAt = 0;
    let lastKey = '';

    const compute = (force = false) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const rects: HoleRect[] = [];
      for (const key of targets) {
        const els = document.querySelectorAll<HTMLElement>(`[data-guide="${key}"]`);
        els.forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) return;
          if (r.bottom <= 0 || r.right <= 0 || r.top >= vh || r.left >= vw) return;
          const pad = 4;
          const left = Math.max(0, r.left - pad);
          const top = Math.max(0, r.top - pad);
          const right = Math.min(vw, r.right + pad);
          const bottom = Math.min(vh, r.bottom + pad);
          if (right - left > 2 && bottom - top > 2) {
            rects.push({ left, top, width: right - left, height: bottom - top });
          }
        });
      }
      const key = `${vw}x${vh}|${rects
        .map((r) => `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`)
        .join(';')}`;
      if (force || key !== lastKey) {
        lastKey = key;
        setState({ rects, vw, vh });
      }
    };

    const loop = (now: number) => {
      if (now - lastAt > 50) {
        lastAt = now;
        compute();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const onLayout = () => compute(true);
    window.addEventListener('resize', onLayout);
    window.addEventListener('scroll', onLayout, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onLayout);
      window.removeEventListener('scroll', onLayout, true);
    };
  }, [active, targets]);

  if (!active || state.rects.length === 0 || state.vw === 0) return null;
  const maskId = 'tutorial-spotlight-mask';

  return (
    <div className="tutorial-overlay" aria-hidden="true">
      <svg
        className="tutorial-overlay-svg"
        width={state.vw}
        height={state.vh}
        viewBox={`0 0 ${state.vw} ${state.vh}`}
      >
        <defs>
          <mask
            id={maskId}
            maskUnits="userSpaceOnUse"
            x={0}
            y={0}
            width={state.vw}
            height={state.vh}
          >
            <rect x={0} y={0} width={state.vw} height={state.vh} fill="#ffffff" />
            {state.rects.map((r, i) => (
              <rect key={i} x={r.left} y={r.top} width={r.width} height={r.height} rx={4} ry={4} fill="#000000" />
            ))}
          </mask>
        </defs>
        <rect
          x={0}
          y={0}
          width={state.vw}
          height={state.vh}
          fill="rgba(4, 5, 7, 0.68)"
          mask={`url(#${maskId})`}
        />
      </svg>
      {state.rects.map((r, i) => (
        <div
          key={i}
          className="tutorial-spot"
          style={{ left: r.left, top: r.top, width: r.width, height: r.height }}
        />
      ))}
    </div>
  );
}
