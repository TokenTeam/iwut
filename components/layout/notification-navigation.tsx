import { router, useRootNavigationState } from "expo-router";
import { useEffect } from "react";

import {
  ACADEMIC_NOTIFICATION_SCOPE,
  canOpenAcademicLocalNotification,
  subscribeToAcademicNotificationCleanup,
} from "@/services/notifications/academic";
import { subscribeToLocalNotificationTaps } from "@/services/notifications/local";

export function NotificationNavigation() {
  const navigationReady = !!useRootNavigationState()?.key;

  useEffect(() => {
    if (!navigationReady) return;
    const unsubscribeTaps = subscribeToLocalNotificationTaps(
      ({ id, href, scope }) => {
        if (
          scope === ACADEMIC_NOTIFICATION_SCOPE &&
          !canOpenAcademicLocalNotification(id)
        )
          return;
        router.push(href);
      },
    );
    const unsubscribeCleanup = subscribeToAcademicNotificationCleanup();
    return () => {
      unsubscribeTaps();
      unsubscribeCleanup();
    };
  }, [navigationReady]);

  return null;
}
