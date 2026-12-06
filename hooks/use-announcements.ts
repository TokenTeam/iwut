import { useMemo } from "react";

import { getReadNotificationExpiry } from "@/lib/notifications";
import {
  getActiveAnnouncements,
  toAppNotification,
} from "@/services/announcements";
import { useAnnouncementStore } from "@/store/announcements";

export function useActiveAnnouncements(nowMs: number) {
  const announcements = useAnnouncementStore((s) => s.announcements);
  return useMemo(
    () => getActiveAnnouncements(announcements, nowMs),
    [announcements, nowMs],
  );
}

export function useNotifications(nowMs: number) {
  const current = useAnnouncementStore((s) => s.announcements);
  const readAnnouncements = useAnnouncementStore((s) => s.readAnnouncements);
  const notifications = useMemo(() => {
    const currentIds = new Set(current.map(({ id }) => id));
    const retained = Object.values(readAnnouncements)
      .filter(({ announcement }) => !currentIds.has(announcement.id))
      .map(({ announcement }) => announcement);

    return getActiveAnnouncements([...current, ...retained], nowMs)
      .filter((announcement) => {
        if (!Object.hasOwn(readAnnouncements, announcement.id)) return true;
        const { readAt } = readAnnouncements[announcement.id];
        return nowMs < getReadNotificationExpiry(announcement, readAt);
      })
      .sort(
        (a, b) =>
          (Date.parse(b.startAt ?? "") || 0) -
          (Date.parse(a.startAt ?? "") || 0),
      )
      .map(toAppNotification);
  }, [current, nowMs, readAnnouncements]);

  return { notifications, readAnnouncements };
}
