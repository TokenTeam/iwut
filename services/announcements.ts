import * as Application from "expo-application";
import { Platform } from "react-native";

import { CONFIG_REPO_CDN } from "@/constants/api";
import { isNetworkAvailable } from "@/lib/network";
import type { AppNotification } from "@/lib/notifications";
import { compareVersions } from "@/lib/version";

export type AnnouncementType = "info" | "warning" | "event" | "maintenance";
export type AnnouncementPlatform = "ios" | "android" | "web";

export interface AnnouncementLink {
  kind: "internal" | "external";
  url: string;
}

export interface Announcement {
  id: string;
  type: AnnouncementType;
  title: string;
  body: string | null;
  link: AnnouncementLink | null;
  startAt: string | null;
  endAt: string | null;
  priority: number;
  dismissible: boolean;
  minVersion: string | null;
  maxVersion: string | null;
  platforms: AnnouncementPlatform[] | null;
}

const SUPPORTED_VERSION = 1;
const VALID_TYPES: ReadonlySet<AnnouncementType> = new Set([
  "info",
  "warning",
  "event",
  "maintenance",
]);
const VALID_PLATFORMS: ReadonlySet<AnnouncementPlatform> = new Set([
  "ios",
  "android",
  "web",
]);
const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const VERSION_PATTERN = /^\d+(\.\d+){0,2}$/;
const MAX_RENDERED = 5;

export function toAppNotification(announcement: Announcement): AppNotification {
  return {
    id: announcement.id,
    title: announcement.title,
    body: announcement.body ?? undefined,
    url: announcement.link?.url,
    startAt: announcement.startAt ?? undefined,
    endAt: announcement.endAt ?? undefined,
  };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parseLink(raw: unknown): AnnouncementLink | null {
  if (raw === null || raw === undefined) return null;
  if (!isObject(raw)) return null;
  const kind = raw.kind;
  const url = raw.url;
  if (typeof url !== "string") return null;
  if (kind === "internal" && url.startsWith("/")) {
    return { kind: "internal", url };
  }
  if (kind === "external" && /^https?:\/\//.test(url)) {
    return { kind: "external", url };
  }
  return null;
}

function parseAnnouncement(raw: unknown): Announcement | null {
  if (!isObject(raw)) return null;

  const id = raw.id;
  if (typeof id !== "string" || !ID_PATTERN.test(id) || id.length > 64) {
    return null;
  }

  const type = raw.type;
  if (typeof type !== "string" || !VALID_TYPES.has(type as AnnouncementType)) {
    return null;
  }

  const title = raw.title;
  if (typeof title !== "string" || title.length === 0 || title.length > 40) {
    return null;
  }

  const body =
    typeof raw.body === "string" && raw.body.length <= 200 ? raw.body : null;

  const link = parseLink(raw.link);

  const startAt = typeof raw.startAt === "string" ? raw.startAt : null;
  const endAt = typeof raw.endAt === "string" ? raw.endAt : null;

  let priority = 0;
  if (typeof raw.priority === "number" && Number.isFinite(raw.priority)) {
    priority = Math.max(0, Math.min(100, Math.floor(raw.priority)));
  }

  const dismissible = raw.dismissible === false ? false : true;

  const minVersion =
    typeof raw.minVersion === "string" && VERSION_PATTERN.test(raw.minVersion)
      ? raw.minVersion
      : null;
  const maxVersion =
    typeof raw.maxVersion === "string" && VERSION_PATTERN.test(raw.maxVersion)
      ? raw.maxVersion
      : null;

  let platforms: AnnouncementPlatform[] | null = null;
  if (Array.isArray(raw.platforms)) {
    const filtered = raw.platforms.filter(
      (p): p is AnnouncementPlatform =>
        typeof p === "string" && VALID_PLATFORMS.has(p as AnnouncementPlatform),
    );
    platforms = filtered.length > 0 ? Array.from(new Set(filtered)) : null;
  }

  return {
    id,
    type: type as AnnouncementType,
    title,
    body,
    link,
    startAt,
    endAt,
    priority,
    dismissible,
    minVersion,
    maxVersion,
    platforms,
  };
}

export async function fetchAnnouncements(): Promise<Announcement[] | null> {
  if (!(await isNetworkAvailable())) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(`${CONFIG_REPO_CDN}/announcements.json`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    let data: unknown;
    try {
      data = await res.json();
    } catch {
      return null;
    }

    if (!isObject(data) || data.version !== SUPPORTED_VERSION) return null;
    if (!Array.isArray(data.announcements)) return null;

    const parsed: Announcement[] = [];
    const seenIds = new Set<string>();
    for (const item of data.announcements) {
      const a = parseAnnouncement(item);
      if (!a || seenIds.has(a.id)) continue;
      seenIds.add(a.id);
      parsed.push(a);
    }
    return data.announcements.length > 0 && parsed.length === 0 ? null : parsed;
  } finally {
    clearTimeout(timer);
  }
}

export function getActiveAnnouncements(
  announcements: Announcement[],
  nowMs = Date.now(),
): Announcement[] {
  const appVersion = Application.nativeApplicationVersion ?? "0.0.0";
  const platform = Platform.OS as AnnouncementPlatform;

  return announcements
    .filter((a) => {
      if (a.startAt) {
        const t = Date.parse(a.startAt);
        if (Number.isFinite(t) && nowMs < t) return false;
      }
      if (a.endAt && nowMs >= Date.parse(a.endAt)) return false;
      if (a.minVersion && compareVersions(appVersion, a.minVersion) < 0) {
        return false;
      }
      if (a.maxVersion && compareVersions(appVersion, a.maxVersion) > 0) {
        return false;
      }
      if (a.platforms && !a.platforms.includes(platform)) return false;
      return true;
    })
    .sort((a, b) => b.priority - a.priority);
}

export function getBannerAnnouncements(
  activeAnnouncements: Announcement[],
  dismissedIds: readonly string[],
): Announcement[] {
  const dismissed = new Set(dismissedIds);
  return activeAnnouncements
    .filter(({ id }) => !dismissed.has(id))
    .slice(0, MAX_RENDERED);
}
