import { useEffect } from "react";
import { AppState, Platform } from "react-native";

import { refreshSystemLocale } from "@/lib/i18n";
import { logger } from "@/lib/logger";
import { retryCalendarSync } from "@/services/calendar-sync";
import {
  showUpcomingLiveActivity,
  syncBackgroundRefresh,
} from "@/services/course-notification";
import { syncWidgetData } from "@/services/widget-sync";
import { useAnnouncementStore } from "@/store/announcements";
import { useUpdateStore } from "@/store/update";

function refreshAnnouncementsAndUpdates() {
  void useAnnouncementStore.getState().fetch();
  void useUpdateStore.getState().check();
}

export function useAppRefresh(released: boolean) {
  useEffect(() => {
    if (released) refreshAnnouncementsAndUpdates();

    let previousState = AppState.currentState;
    const sub = AppState.addEventListener("change", (state) => {
      logger.debug("AppState changed", { from: previousState, to: state });
      const resumed = previousState !== "active" && state === "active";
      previousState = state;
      if (!resumed) return;
      void syncBackgroundRefresh({ retryOnly: true });
      void retryCalendarSync().catch(() => {});
      void syncWidgetData("retry");
      if (Platform.OS === "ios") {
        showUpcomingLiveActivity().catch(() => {});
      }
      if (Platform.OS === "android") {
        refreshSystemLocale();
      }
      if (released) refreshAnnouncementsAndUpdates();
    });
    return () => sub.remove();
  }, [released]);
}
