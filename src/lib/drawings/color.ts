/** Colours are `#rrggbb`, or `#rrggbbaa` when the drawing's colour carries its own opacity. */
const HEX = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i;

export interface SplitColor { rgb: string; alpha: number }

/** The solid colour and its opacity (0–1). Anything unparseable is returned unchanged and opaque. */
export function splitColor(color: string): SplitColor {
  const m = HEX.exec(color.trim());
  if (!m) return { rgb: color, alpha: 1 };
  return { rgb: `#${m[1].toLowerCase()}`, alpha: m[2] ? Math.round((parseInt(m[2], 16) / 255) * 100) / 100 : 1 };
}

/** Joins a solid colour and an opacity; full opacity gives plain `#rrggbb`. */
export function joinColor(rgb: string, alpha: number): string {
  const base = splitColor(rgb).rgb;
  if (!HEX.test(base)) return base;
  const a = Math.min(1, Math.max(0, alpha));
  if (a >= 0.995) return base;
  return `${base}${Math.round(a * 255).toString(16).padStart(2, '0')}`;
}
