import { useMemo } from "react";

import { isBachelorAccount } from "@/lib/bachelor-account";
import { useT } from "@/lib/i18n";
import {
  getReadNotificationExpiry,
  type AppNotification,
} from "@/lib/notifications";
import { formatAcademicNotification } from "@/services/academic-notifications";
import {
  getActiveAnnouncements,
  toAppNotification,
} from "@/services/announcements";
import { useAcademicNotificationStore } from "@/store/academic-notifications";
import { useAnnouncementStore } from "@/store/announcements";
import { useUserBindStore } from "@/store/user-bind";

export function useActiveAnnouncements(nowMs: number) {
  const announcements = useAnnouncementStore((s) => s.announcements);
  return useMemo(
    () => getActiveAnnouncements(announcements, nowMs),
    [announcements, nowMs],
  );
}

export function useNotifications(nowMs: number) {
  const t = useT();
  const current = useAnnouncementStore((s) => s.announcements);
  const readAnnouncements = useAnnouncementStore((s) => s.readAnnouncements);
  const studentId = useUserBindStore((s) => (s.isBound ? s.studentId : ""));
  const bachelor = useUserBindStore(isBachelorAccount);
  const academicStudentId = useAcademicNotificationStore((s) => s.studentId);
  const academicRecords = useAcademicNotificationStore((s) => s.records);

  return useMemo(() => {
    const currentIds = new Set(current.map(({ id }) => id));
    const retained = Object.values(readAnnouncements)
      .filter(({ announcement }) => !currentIds.has(announcement.id))
      .map(({ announcement }) => announcement);
    const readIds = new Set(Object.keys(readAnnouncements));
    const notifications: (AppNotification & {
      academicTopic?: "grade" | "course" | "exam";
    })[] = getActiveAnnouncements([...current, ...retained], nowMs)
      .filter((announcement) => {
        if (!Object.hasOwn(readAnnouncements, announcement.id)) return true;
        const { readAt } = readAnnouncements[announcement.id];
        return nowMs < getReadNotificationExpiry(announcement, readAt);
      })
      .map(toAppNotification);

    if (studentId && studentId === academicStudentId) {
      for (const { notice, readAt } of academicRecords) {
        if (!bachelor && notice.kind !== "course") continue;
        if (readAt !== null) {
          if (nowMs >= getReadNotificationExpiry({}, readAt)) continue;
          readIds.add(notice.id);
        }
        notifications.push({
          ...formatAcademicNotification(notice, t),
          academicTopic:
            notice.kind === "grade" || notice.kind === "course"
              ? notice.kind
              : "exam",
        });
      }
    }

    notifications.sort(
      (a, b) =>
        (Date.parse(b.startAt ?? "") || 0) - (Date.parse(a.startAt ?? "") || 0),
    );
    return { notifications, readIds };
  }, [
    academicRecords,
    academicStudentId,
    bachelor,
    current,
    nowMs,
    readAnnouncements,
    studentId,
    t,
  ]);
}

export function setNotificationsRead(ids: readonly string[], read: boolean) {
  useAnnouncementStore.getState().setRead(ids, read);
  const user = useUserBindStore.getState();
  if (user.isBound && user.studentId) {
    useAcademicNotificationStore.getState().setRead(user.studentId, ids, read);
  }
}
