import { useMemo } from "react";

import { isBachelorAccount } from "@/lib/bachelor-account";
import { getExamSource } from "@/lib/exam-account";
import { useT } from "@/lib/i18n";
import { getReadNotificationExpiry } from "@/lib/notifications";
import { formatAcademicNotification } from "@/services/academic-notifications";
import {
  type Announcement,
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

function useAcademicRecords() {
  const studentId = useUserBindStore((s) => (s.isBound ? s.studentId : ""));
  const bachelor = useUserBindStore(isBachelorAccount);
  const source = useUserBindStore(getExamSource);
  const academicStudentId = useAcademicNotificationStore((s) => s.studentId);
  const records = useAcademicNotificationStore((s) => s.records);

  return useMemo(() => {
    if (!studentId || studentId !== academicStudentId) return [];
    return bachelor
      ? records
      : records.filter(
          ({ notice }) =>
            notice.kind === "course" ||
            (source !== null && notice.kind !== "grade"),
        );
  }, [studentId, academicStudentId, bachelor, source, records]);
}

export function useNotificationSummary(active: readonly Announcement[]) {
  const read = useAnnouncementStore((s) => s.readAnnouncements);
  const records = useAcademicRecords();
  // 教务相关的记录不按时间过期，只在记录或账号变化时重新统计
  const academic = useMemo(() => {
    let count = 0;
    let latest = -Infinity;
    let topic: "grade" | "course" | "exam" | undefined;
    for (const { notice, readAt } of records) {
      if (readAt !== null) continue;
      count++;
      const time = Date.parse(notice.startAt) || 0;
      if (time <= latest) continue;
      latest = time;
      topic =
        notice.kind === "grade" || notice.kind === "course"
          ? notice.kind
          : "exam";
    }
    return { count, topic };
  }, [records]);

  return useMemo(() => {
    let unreadCount = academic.count;
    for (const { id } of active) {
      if (!Object.hasOwn(read, id)) unreadCount++;
    }
    return { unreadCount, topic: academic.topic };
  }, [academic, active, read]);
}

export function useNotifications(nowMs: number) {
  const t = useT();
  const current = useAnnouncementStore((s) => s.announcements);
  const readAnnouncements = useAnnouncementStore((s) => s.readAnnouncements);
  const academicRecords = useAcademicRecords();

  return useMemo(() => {
    const currentIds = new Set(current.map(({ id }) => id));
    const retained = Object.values(readAnnouncements)
      .filter(({ announcement }) => !currentIds.has(announcement.id))
      .map(({ announcement }) => announcement);
    const readIds = new Set(Object.keys(readAnnouncements));
    const notifications = getActiveAnnouncements(
      [...current, ...retained],
      nowMs,
    )
      .filter((announcement) => {
        if (!Object.hasOwn(readAnnouncements, announcement.id)) return true;
        const { readAt } = readAnnouncements[announcement.id];
        return nowMs < getReadNotificationExpiry(announcement, readAt);
      })
      .map(toAppNotification);

    for (const { notice, readAt } of academicRecords) {
      if (readAt !== null) {
        if (nowMs >= getReadNotificationExpiry({}, readAt)) continue;
        readIds.add(notice.id);
      }
      notifications.push(formatAcademicNotification(notice, t));
    }

    notifications.sort(
      (a, b) =>
        (Date.parse(b.startAt ?? "") || 0) - (Date.parse(a.startAt ?? "") || 0),
    );
    return { notifications, readIds };
  }, [academicRecords, current, nowMs, readAnnouncements, t]);
}

export function setNotificationsRead(ids: readonly string[], read: boolean) {
  useAnnouncementStore.getState().setRead(ids, read);
  const user = useUserBindStore.getState();
  if (user.isBound && user.studentId) {
    useAcademicNotificationStore.getState().setRead(user.studentId, ids, read);
  }
}
