export function formatTime(sec: number, showTenths = true): string {
  if (!isFinite(sec)) return '--:--';
  const neg = sec < 0;
  const s = Math.abs(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const si = Math.floor(s % 60);
  const tenths = Math.floor((s - Math.floor(s)) * 10);
  const mm = h > 0 ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` : String(m).padStart(2, '0');
  const base = `${mm}:${String(si).padStart(2, '0')}`;
  return `${neg ? '-' : ''}${base}${showTenths ? `.${tenths}` : ''}`;
}

export function formatDuration(sec: number): string {
  if (!isFinite(sec) || sec <= 0) return '--:--';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatBpmValue(bpm: number | null): string {
  if (bpm == null || !isFinite(bpm) || bpm <= 0) return '---.--';
  return bpm.toFixed(2);
}

export function formatBeats(beats: number): string {
  if (!isFinite(beats) || beats <= 0) return '—';
  if (beats >= 1) {
    const r = Math.round(beats * 100) / 100;
    if (Number.isInteger(r)) return `${r}`;
    return r.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  }
  const den = Math.round(1 / beats);
  if (den > 0 && Math.abs(beats - 1 / den) < 0.002) return `1/${den}`;
  return beats.toFixed(3);
}

export function formatHz(hz: number): string {
  if (!isFinite(hz)) return '—';
  if (hz >= 1000) {
    const k = hz / 1000;
    return `${k >= 10 ? k.toFixed(1) : k.toFixed(2)} kHz`;
  }
  return `${Math.round(hz)} Hz`;
}

export function formatLinearDb(linear: number): string {
  if (linear <= 0.00001) return '-∞ dB';
  const db = 20 * Math.log10(linear);
  return `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;
}

export function formatPitchPercent(percent: number): string {
  const r = Math.round(percent * 10) / 10;
  return `${r > 0 ? '+' : ''}${r.toFixed(1)} %`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

export function formatEqDb(knob: number): string {
  if (knob === 0) return '0.0 dB';
  const db = knob >= 0 ? knob * 6 : knob * 26;
  return `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;
}

export function formatFilterValue(v: number): string {
  if (Math.abs(v) < 0.004) return 'OFF';
  if (v < 0) {
    const freq = 20000 * Math.pow(0.01, -v);
    return `LP ${formatHz(freq)}`;
  }
  const freq = 20 * Math.pow(400, v);
  return `HP ${formatHz(freq)}`;
}
