import CookieManager from "@preeternal/react-native-cookie-manager";
import { Platform } from "react-native";

import { reportError } from "@/lib/report";

let cleanup: Promise<void> | undefined;
type SessionHandoff = "manual-session" | "background";

let stopAutoRefresh: ((reason: SessionHandoff) => Promise<void>) | undefined;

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
