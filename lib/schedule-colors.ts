interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function formatRgba({ r, g, b, a }: RgbaColor): string {
  return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${clampUnit(a)})`;
}

function parseColor(color: string): RgbaColor | null {
  const rgbMatch = color.match(/^rgba?\(([^)]+)\)$/i);
  if (rgbMatch) {
    const parts = rgbMatch[1].split(",").map((p) => p.trim());
    if (parts.length >= 3) {
      const r = Number.parseFloat(parts[0]);
      const g = Number.parseFloat(parts[1]);
      const b = Number.parseFloat(parts[2]);
      const a = parts.length >= 4 ? Number.parseFloat(parts[3]) : 1;
      if ([r, g, b, a].every(Number.isFinite)) {
        return { r, g, b, a: clampUnit(a) };
      }
    }
  }

  const shortHexMatch = color.match(/^#([0-9a-f]{3})$/i);
  if (shortHexMatch) {
    const [r, g, b] = shortHexMatch[1].split("").map((c) => c + c);
    return {
      r: parseInt(r, 16),
      g: parseInt(g, 16),
      b: parseInt(b, 16),
      a: 1,
    };
  }

  const hexMatch = color.match(/^#([0-9a-f]{6})$/i);
  if (hexMatch) {
    const hex = hexMatch[1];
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      a: 1,
    };
  }

  return null;
}

export interface CellColors {
  background: string;
  nameColor: string;
  roomColor: string;
}

function mix({ r, g, b }: RgbaColor, opacity: number, base: number): RgbaColor {
  const a = clampUnit(opacity);
  const channel = (c: number) => Math.round(base + (c - base) * a);
  return { r: channel(r), g: channel(g), b: channel(b), a: 1 };
}

function linear(channel: number) {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function courseCellColors(
  color: string,
  dark: boolean,
  opacity: number,
  imageOpacity: number,
): CellColors {
  const surface = dark ? 0 : 255;
  const source = parseColor(color);
  const tint = source && mix(source, source.a, surface);
  const base = surface + (128 - surface) * clampUnit(imageOpacity);
  const { r, g, b } = tint
    ? mix(tint, opacity, base)
    : { r: base, g: base, b: base };
  const luminance =
    0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  const darkInk = luminance > 0.2;
  const strong = luminance > 0.3 || luminance < 0.1;
  const nameColor = darkInk ? (strong ? "#111827" : "#000") : "#fff";
  return {
    background: tint ? formatRgba(tint) : color,
    nameColor,
    roomColor: strong
      ? darkInk
        ? "rgba(17,24,39,0.86)"
        : "rgba(255,255,255,0.88)"
      : nameColor,
  };
}

export function gridColors(
  dark: boolean,
  imageOpacity: number,
  locatorOpacity: number,
  otherOpacity: number,
) {
  const image = clampUnit(imageOpacity);
  const locator = dark ? { r: 203, g: 213, b: 225 } : { r: 71, g: 85, b: 105 };
  const other = dark ? { r: 91, g: 105, b: 126 } : { r: 174, g: 188, b: 206 };
  return {
    locatorBg: formatRgba({
      ...locator,
      a: clampUnit(locatorOpacity) * ((dark ? 0.1 : 0.065) + image * 0.06),
    }),
    otherWeekBg: formatRgba({ ...other, a: 1 }),
    otherWeekBorderColor: formatRgba({
      ...locator,
      a: Math.min(0.28, otherOpacity * 1.2),
    }),
    otherWeekTextColor: dark ? "#e2e8f0" : "#334155",
  };
}
