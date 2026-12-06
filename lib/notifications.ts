export interface AppNotification {
  id: string;
  title: string;
  body?: string;
  url?: string;
  startAt?: string;
  endAt?: string;
}

const READ_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export function getNotificationLinkKind(url: string | undefined) {
  if (!url) return;
  if (/^\/(?![/\\])/.test(url)) return "internal";
  if (/^https?:\/\//.test(url)) return "external";
}

export function getReadNotificationExpiry(
  notification: { endAt?: string | null },
  readAt: number,
): number {
  const endAt = Date.parse(notification.endAt ?? "");
  return Number.isFinite(endAt) ? endAt : readAt + READ_RETENTION_MS;
}
