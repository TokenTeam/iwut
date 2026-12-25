import {
  useSafeAreaFrame,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { courseScrimHeight, scheduleLabelGray } from "@/lib/schedule-colors";
import { logger } from "@/lib/logger";
import { toByteArray } from "base64-js";
import { Image } from "expo-image";
import { useCallback, useEffect, useState } from "react";
import { thumbHashToRGBA } from "thumbhash";

const log = logger.extend("Wallpaper");
async function readWallpaper(uri: string) {
  const image = await Image.loadAsync(uri, { maxWidth: 128, maxHeight: 128 });
  try {
    const hash = await Image.generateThumbhashAsync(image);
    return thumbHashToRGBA(toByteArray(hash));
  } finally {
    image.release();
  }
}

type Pixels = ReturnType<typeof thumbHashToRGBA>;
let cache: { uri: string; data: Promise<Pixels> } | undefined;

export function useWallpaper(uri: string | null) {
  const [result, setResult] = useState<{ uri: string; pixels: Pixels }>();
  useEffect(() => {
    if (!uri) return;
    let active = true;
    if (cache?.uri !== uri) {
      cache = {
        uri,
        data: readWallpaper(uri),
      };
    }
    const entry = cache;
    entry.data
      .then((pixels) => {
        if (active) setResult({ uri, pixels });
      })
      .catch((error) => {
        if (cache !== entry) return;
        cache = undefined;
        log.warn("Wallpaper sampling failed", error);
      });
    return () => {
      active = false;
    };
  }, [uri]);
  return result?.uri === uri ? result.pixels : undefined;
}

export function sampleWallpaper(
  { w, h, rgba }: Pixels,
  width: number,
  height: number,
  x: number,
  y: number,
) {
  const scale = Math.max(width / w, height / h);
  const col = Math.max(
    0,
    Math.min(w - 1, Math.floor(w / 2 + (x - width / 2) / scale)),
  );
  const row = Math.max(
    0,
    Math.min(h - 1, Math.floor(h / 2 + (y - height / 2) / scale)),
  );
  const i = (row * w + col) * 4;
  return { r: rgba[i], g: rgba[i + 1], b: rgba[i + 2], a: rgba[i + 3] / 255 };
}

export function useScheduleLabelColor(
  dark: boolean,
  pixels: Pixels | undefined,
  opacity: number,
) {
  const { width, height } = useSafeAreaFrame();
  const { top } = useSafeAreaInsets();
  return useCallback(
    (x: number, y: number) =>
      scheduleLabelGray(
        dark,
        opacity,
        pixels && sampleWallpaper(pixels, width, height, x, y),
        y / (top + courseScrimHeight),
      ),
    [dark, opacity, pixels, width, height, top],
  );
}
