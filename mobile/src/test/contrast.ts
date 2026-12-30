export type Rgb = readonly [number, number, number];

/** `#RRGGBB`, `#RRGGBBAA` or `rgba(r,g,b,a)`. */
export const parse = (color: string): { rgb: Rgb; a: number } => {
  const [r, g, b, a] = (/^rgba\((.+)\)$/.exec(color)?.[1] ?? '').split(',').map(Number);
  if (a !== undefined) return { rgb: [r!, g!, b!], a };
  const n = (i: number) => parseInt(color.slice(i, i + 2), 16);
  return { rgb: [n(1), n(3), n(5)], a: color.length === 9 ? n(7) / 255 : 1 };
};

const lin = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : Math.pow((v / 255 + 0.055) / 1.055, 2.4));
const lum = ([r, g, b]: Rgb) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);

/** What shows of [color] on [back]. */
export function on(back: Rgb, color: string, strength = 1): Rgb {
  const { rgb, a } = parse(color);
  const mix = (i: 0 | 1 | 2) => a * strength * rgb[i] + (1 - a * strength) * back[i];
  return [mix(0), mix(1), mix(2)];
}

/** The contrast of [color] on [back]. */
export function ratio(color: string, back: Rgb): number {
  const [x, y] = [lum(on(back, color)), lum(back)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
