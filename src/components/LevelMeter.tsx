import { useEffect, useRef } from 'react';
import type { DeckLevels } from '../audio/engine';
import { useRaf } from '../hooks';

export interface LevelMeterProps {
  getLevels: () => DeckLevels;
  orientation?: 'vertical' | 'horizontal';
  width?: number;
  height?: number;
  segments?: number;
  className?: string;
}

function dbToNorm(linear: number): number {
  if (linear <= 0.000001) return 0;
  const db = 20 * Math.log10(linear);
  // Plage -54 dB … 0 dB
  return Math.max(0, Math.min(1, (db + 54) / 54));
}

/**
 * VU-mètre LED stéréo (L/R) animé via requestAnimationFrame.
 */
export function LevelMeter({
  getLevels,
  orientation = 'vertical',
  width = 22,
  height = 130,
  segments = 24,
  className = '',
}: LevelMeterProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const smoothRef = useRef({ l: 0, r: 0, peakL: 0, peakR: 0, peakHoldL: 0, peakHoldR: 0 });
  const dimsRef = useRef({ w: width, h: height });
  const lastDrawRef = useRef(0);
  const idleRef = useRef(false);
  dimsRef.current = { w: width, h: height };

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = dimsRef.current.w;
    const h = dimsRef.current.h;
    cv.width = Math.max(1, Math.round(w * dpr));
    cv.height = Math.max(1, Math.round(h * dpr));
  }, [width, height]);

  useRaf((now) => {
    if (now - lastDrawRef.current < 33) return;
    lastDrawRef.current = now;
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = dimsRef.current.w;
    const h = dimsRef.current.h;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const levels = getLevels();
    const sm = smoothRef.current;
    const targetL = dbToNorm(Math.max(levels.rmsL, levels.peakL * 0.5));
    const targetR = dbToNorm(Math.max(levels.rmsR, levels.peakR * 0.5));
    sm.l = targetL > sm.l ? targetL : sm.l * 0.86 + targetL * 0.14;
    sm.r = targetR > sm.r ? targetR : sm.r * 0.86 + targetR * 0.14;
    const pkL = dbToNorm(levels.peakL);
    const pkR = dbToNorm(levels.peakR);
    sm.peakHoldL = pkL > sm.peakHoldL ? pkL : Math.max(0, sm.peakHoldL - 0.012);
    sm.peakHoldR = pkR > sm.peakHoldR ? pkR : Math.max(0, sm.peakHoldR - 0.012);

    // Silence complet et barres retombées : on arrête de redessiner jusqu'au prochain signal.
    const silentNow =
      levels.rmsL < 1e-5 &&
      levels.rmsR < 1e-5 &&
      levels.peakL < 1e-5 &&
      levels.peakR < 1e-5 &&
      sm.l < 0.002 &&
      sm.r < 0.002 &&
      sm.peakHoldL < 0.001 &&
      sm.peakHoldR < 0.001;
    if (silentNow) {
      if (idleRef.current) return;
      idleRef.current = true;
      sm.l = 0;
      sm.r = 0;
      sm.peakHoldL = 0;
      sm.peakHoldR = 0;
      ctx.clearRect(0, 0, w, h);
      return;
    }
    idleRef.current = false;
    ctx.clearRect(0, 0, w, h);

    const gap = 2;
    const isVert = orientation === 'vertical';
    const segCount = segments;

    const drawBar = (x: number, y: number, bw: number, bh: number, val: number, peakHold: number) => {
      const lit = val * segCount;
      const peakIdx = peakHold * segCount;
      if (isVert) {
        const segH = (bh - gap * (segCount - 1)) / segCount;
        for (let i = 0; i < segCount; i++) {
          const sy = y + bh - (i + 1) * segH - i * gap;
          const isPeak = Math.abs(i + 1 - peakIdx) < 0.55 && peakHold > 0.03;
          if (i < lit - 0.15) {
            ctx.globalAlpha = 1;
            ctx.fillStyle = '#2f7bff';
          } else if (isPeak) {
            ctx.globalAlpha = 0.95;
            ctx.fillStyle = '#dfe3ea';
          } else {
            ctx.globalAlpha = 0.12;
            ctx.fillStyle = '#c8ccd4';
          }
          const r = Math.min(1.5, segH / 2);
          ctx.beginPath();
          ctx.roundRect(x, sy, bw, Math.max(1, segH), r);
          ctx.fill();
        }
      } else {
        const segW = (bw - gap * (segCount - 1)) / segCount;
        for (let i = 0; i < segCount; i++) {
          const sx = x + i * (segW + gap);
          const isPeak = Math.abs(i + 1 - peakIdx) < 0.55 && peakHold > 0.03;
          if (i < lit - 0.15) {
            ctx.globalAlpha = 1;
            ctx.fillStyle = '#2f7bff';
          } else if (isPeak) {
            ctx.globalAlpha = 0.95;
            ctx.fillStyle = '#dfe3ea';
          } else {
            ctx.globalAlpha = 0.12;
            ctx.fillStyle = '#c8ccd4';
          }
          const r = Math.min(1.5, segW / 2);
          ctx.beginPath();
          ctx.roundRect(sx, y, Math.max(1, segW), bh, r);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    };

    if (isVert) {
      const barW = (w - 3) / 2;
      drawBar(0, 0, barW, h, sm.l, sm.peakHoldL);
      drawBar(barW + 3, 0, barW, h, sm.r, sm.peakHoldR);
    } else {
      const barH = (h - 3) / 2;
      drawBar(0, 0, w, barH, sm.l, sm.peakHoldL);
      drawBar(0, barH + 3, w, barH, sm.r, sm.peakHoldR);
    }
  });

  return (
    <canvas
      ref={canvasRef}
      className={`level-meter ${orientation} ${className}`}
      style={{ width, height, display: 'block' }}
    />
  );
}
