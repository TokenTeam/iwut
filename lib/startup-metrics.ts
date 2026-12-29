import { logLocalInfo } from "@/lib/logger";
import { useTelemetryStore } from "@/store/telemetry";

const INTERACTIVE_GRACE_MS = 2000;
const moduleStart = performance.now();
let layoutAt: number | undefined;
let interactiveAt: number | undefined;
let splash: { at: number; timedOut: boolean; hideFailed: boolean } | undefined;
let logged = false;

export function markRootLayout() {
  layoutAt ??= performance.now();
}

export function markStartupInteractive() {
  interactiveAt ??= performance.now();
}

export function markSplashReleased(timedOut: boolean, hideFailed: boolean) {
  splash ??= { at: performance.now(), timedOut, hideFailed };
}

export function logStartup(reducedMotion: boolean) {
  if (logged || !useTelemetryStore.getState().enabled) return;
  const readyAt = performance.now();
  if (interactiveAt !== undefined) {
    writeStartupLog(readyAt, reducedMotion);
    return;
  }
  const timer = setTimeout(
    () => writeStartupLog(readyAt, reducedMotion),
    INTERACTIVE_GRACE_MS,
  );
  return () => clearTimeout(timer);
}

function writeStartupLog(readyAt: number, reducedMotion: boolean) {
  if (logged || !splash || layoutAt === undefined) return;
  logged = true;
  if (!useTelemetryStore.getState().enabled) return;

  try {
    const nativeStart = (
      performance as typeof performance & {
        rnStartupTiming?: { startTime?: number | null };
      }
    ).rnStartupTiming?.startTime;
    const hasNativeStart =
      nativeStart != null && nativeStart > 0 && nativeStart <= moduleStart;
    const start = hasNativeStart ? nativeStart : moduleStart;
    const attributes: Record<string, string | number | boolean> = {
      origin: hasNativeStart ? "native" : "module",
      rootLayoutMs: Math.round(layoutAt - start),
      splashReleasedMs: Math.round(splash.at - start),
      readyMs: Math.round(readyAt - start),
      revealMs: reducedMotion ? 0 : Math.round(readyAt - splash.at),
      timedOut: splash.timedOut,
      hideFailed: splash.hideFailed,
      reducedMotion,
    };
    if (
      interactiveAt !== undefined &&
      interactiveAt <= readyAt + INTERACTIVE_GRACE_MS
    ) {
      attributes.routeInteractiveMs = Math.round(interactiveAt - start);
      attributes.interactiveAfterRevealMs = Math.max(
        0,
        Math.round(interactiveAt - readyAt),
      );
    } else {
      attributes.interactiveMissing = true;
    }
    logLocalInfo("Startup", `startup.completed ${JSON.stringify(attributes)}`);
  } catch {}
}
