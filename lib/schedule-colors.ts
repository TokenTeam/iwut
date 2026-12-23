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

function withColorOpacity(color: string, opacity: number): string {
  const rgba = parseColor(color);
  if (!rgba) return color;
  return formatRgba({ ...rgba, a: rgba.a * clampUnit(opacity) });
}

function withColorAlpha(color: string, opacity: number): string {
  const rgba = parseColor(color);
  if (!rgba) return color;
  return formatRgba({ ...rgba, a: opacity });
}

function blendColorOver(color: string, surfaceColor: string): string {
  const foreground = parseColor(color);
  const surface = parseColor(surfaceColor);
  if (!foreground || !surface) return color;

  const alpha = foreground.a;
  return formatRgba({
    r: foreground.r * alpha + surface.r * (1 - alpha),
    g: foreground.g * alpha + surface.g * (1 - alpha),
    b: foreground.b * alpha + surface.b * (1 - alpha),
    a: 1,
  });
}

export function courseCellColor(
  color: string,
  hasImage: boolean,
  dark: boolean,
) {
  return hasImage ? blendColorOver(color, dark ? "#000000" : "#ffffff") : color;
}

export function gridColors(
  dark: boolean,
  hasImage: boolean,
  locatorOpacity: number,
) {
  const other = dark ? "#545458" : "#ebebf5";
  const locator = hasImage
    ? "rgba(255,255,255,0.08)"
    : dark
      ? "rgba(255,255,255,0.03)"
      : "rgba(0,0,0,0.02)";
  return {
    locatorBg: withColorOpacity(locator, locatorOpacity),
    otherWeekBg: other,
    otherWeekBorderColor: withColorAlpha(other, 0.32),
    otherWeekTextColor: dark ? "#d4d4d4" : "#737373",
  };
}
