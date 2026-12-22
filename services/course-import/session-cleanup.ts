import CookieManager from "@preeternal/react-native-cookie-manager";
import { Platform } from "react-native";
import type { WebView } from "react-native-webview";

import { reportError } from "@/lib/report";

let cleanup: Promise<void> | undefined;
type SessionHandoff = "manual-session" | "background";

let stopAutoRefresh: ((reason: SessionHandoff) => Promise<void>) | undefined;

export function stopAcademicWebView(view: WebView | null) {
  try {
    view?.stopLoading();
  } catch (error) {
    reportError(error, { module: "course-session-cleanup", action: "stop" });
  }
}

export function clearAcademicCache(view: WebView | null) {
  try {
    view?.clearCache(true);
  } catch (error) {
    reportError(error, { module: "course-session-cleanup", action: "cache" });
  }
}

export function disposeAcademicWebView(view: WebView | null) {
  stopAcademicWebView(view);
  clearAcademicCache(view);
}

export function registerAcademicAutoRefresh(
  stop: (reason: SessionHandoff) => Promise<void>,
) {
  stopAutoRefresh = stop;
  return () => {
    if (stopAutoRefresh === stop) stopAutoRefresh = undefined;
  };
}

export function waitForAcademicSession(
  reason: SessionHandoff = "manual-session",
): Promise<void> {
  return stopAutoRefresh?.(reason) ?? cleanup ?? Promise.resolve();
}

export function clearCourseImportSession(): Promise<void> {
  cleanup ??= clearCookies().finally(() => {
    cleanup = undefined;
  });
  return cleanup;
}

async function clearCookies(): Promise<void> {
  const stores = Platform.OS === "ios" ? [true, false] : [true];
  await Promise.all(
    stores.map(async (useWebKit) => {
      try {
        await CookieManager.clearAll(useWebKit);
        if (Platform.OS === "android") await CookieManager.flush();
      } catch (error) {
        reportError(error, { module: "course-session-cleanup", useWebKit });
      }
    }),
  );
}
