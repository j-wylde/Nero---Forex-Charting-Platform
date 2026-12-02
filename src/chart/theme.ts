export interface ChartColors {
  background: string;
  text: string;
  muted: string;
  grid: string;
  border: string;
  up: string;
  down: string;
  accent: string;
}

export const CHART_THEMES: Record<'dark' | 'light', ChartColors> = {
  dark: { background: '#101216', text: '#c9ced8', muted: '#767d8a', grid: '#1c2027', border: '#2a2f39', up: '#22ab94', down: '#f05261', accent: '#e0a340' },
  light: { background: '#ffffff', text: '#1b1f27', muted: '#6b7280', grid: '#eef0f3', border: '#dcdfe5', up: '#0d9579', down: '#d83a4a', accent: '#a86d00' },
};

export function withAlpha(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const own = m[2] ? parseInt(m[2], 16) / 255 : 1;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.round(alpha * own * 1000) / 1000})`;
}
