import { t } from "@/lib/i18n";
import { logger } from "@/lib/logger";
import {
  formatAcademicNotification,
  type AcademicNotification,
} from "@/services/academic-notifications";
import {
  dismissLocalNotifications,
  showLocalNotifications,
} from "@/services/notifications/local";
import { useAcademicNotificationStore } from "@/store/academic-notifications";
import { useUserBindStore } from "@/store/user-bind";

export const ACADEMIC_NOTIFICATION_SCOPE = "academic";
const log = logger.extend("AcademicNotifications");

export function showAcademicLocalNotifications(
  studentId: string,
  notices: readonly AcademicNotification[],
): Promise<void> {
  return showLocalNotifications(
    notices.map((notice) => {
      const { id, title, body, url } = formatAcademicNotification(notice, t);
      return { id, title, body, href: url, scope: ACADEMIC_NOTIFICATION_SCOPE };
    }),
    () => {
      const user = useUserBindStore.getState();
      return user.isBound && user.studentId === studentId;
    },
  );
}

export function canOpenAcademicLocalNotification(id: string): boolean {
  const user = useUserBindStore.getState();
  const { studentId, records } = useAcademicNotificationStore.getState();
  return (
    user.isBound &&
    user.studentId === studentId &&
    records.some(({ notice }) => notice.id === id)
  );
}

export function subscribeToAcademicNotificationCleanup(): () => void {
  return useAcademicNotificationStore.subscribe((state, previous) => {
    if (!previous.studentId || state.studentId === previous.studentId) return;
    void dismissLocalNotifications(ACADEMIC_NOTIFICATION_SCOPE).catch(() =>
      log.warn("notification-dismiss-failed"),
    );
  });
}
