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

const inkShadow = {
  textShadowColor: "rgba(0,0,0,0.48)",
  textShadowOffset: { width: 0, height: 0.5 },
  textShadowRadius: 2,
};
export interface CellColors {
  shadow?: typeof inkShadow;
  background: string;
  nameColor: string;
  roomColor: string;
}

function mix(
  { r, g, b }: RgbaColor,
  opacity: number,
  base: RgbaColor,
): RgbaColor {
  const a = clampUnit(opacity);
  const channel = (c: number, bg: number) => Math.round(bg + (c - bg) * a);
  return {
    r: channel(r, base.r),
    g: channel(g, base.g),
    b: channel(b, base.b),
    a: 1,
  };
}

function linear(channel: number) {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminance({ r, g, b }: RgbaColor) {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export function courseScrim(opacity: number) {
  const strength = 1 - 0.75 * clampUnit((opacity - 0.25) / 0.75);
  return [0.76 * strength, 0.42 * strength, 0] as const;
}
export const courseScrimHeight = 150;

export function scheduleLabelGray(
  dark: boolean,
  opacity: number,
  pixel: RgbaColor | undefined,
  headerFraction: number,
) {
  const fallback = dark ? "#d4d4d4" : "#404040";
  if (opacity <= 0) return fallback;
  const t = clampUnit(headerFraction);
  const [start, mid, end] = courseScrim(opacity);
  const alpha =
    t < 0.55
      ? start + ((mid - start) * t) / 0.55
      : mid + ((end - mid) * (t - 0.55)) / 0.45;
  const surface = dark
    ? { r: 21, g: 23, b: 24, a: 1 }
    : { r: 255, g: 255, b: 255, a: 1 };
  const sample = pixel ?? { r: 128, g: 128, b: 128, a: 1 };
  const l = luminance(mix(sample, sample.a * opacity * (1 - alpha), surface));
  if (l >= 0.55) return "#404040";
  if (l >= 0.46) return "#242424";
  if (l > 0.36) return "#080808";
  if (l > 0.09) return "#fafafa";
  return "#e5e5e5";
}

export function courseCellColors(
  color: string,
  dark: boolean,
  opacity: number,
  imageOpacity: number,
  enhanceVisibility: boolean,
  wallpaper: RgbaColor = { r: 128, g: 128, b: 128, a: 1 },
): CellColors {
  const v = dark ? 0 : 255;
  const surface = { r: v, g: v, b: v, a: 1 };
  const source = parseColor(color);
  const tint = source && mix(source, source.a, surface);
  const background = tint ? formatRgba(tint) : color;
  if (!enhanceVisibility) {
    return {
      background,
      nameColor: "#fff",
      roomColor: "rgba(255,255,255,0.85)",
    };
  }
  const base = mix(wallpaper, wallpaper.a * imageOpacity, surface);
  const composite = tint ? mix(tint, opacity, base) : base;
  const lightness = luminance(composite);
  const darkBackdrop = clampUnit((0.25 - luminance(base)) / 0.25);
  const darkInk =
    lightness > 0.44 + 0.12 * darkBackdrop * clampUnit((1 - opacity) / 0.2);
  const strong = (darkInk && lightness > 0.52) || lightness < 0.1;
  const nameColor = darkInk ? (strong ? "#111827" : "#000") : "#fff";
  return {
    shadow: !darkInk && lightness > 0.18 ? inkShadow : undefined,
    background,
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
  enhanceVisibility: boolean,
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
    otherWeekTextColor: enhanceVisibility
      ? dark
        ? "#e2e8f0"
        : "#334155"
      : dark
        ? "#d4d4d4"
        : "#737373",
    adaptiveOtherWeekText: enhanceVisibility && image >= 0.4,
  };
}

export type ResolveCellColors = (
  name: string,
  other: boolean,
  x: number,
  y: number,
) => CellColors | undefined;
