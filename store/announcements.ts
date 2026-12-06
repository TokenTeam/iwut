import { create } from "zustand";
import { persist } from "zustand/middleware";

import { isNetworkError } from "@/lib/network-error";
import { getReadNotificationExpiry } from "@/lib/notifications";
import { reportError } from "@/lib/report";
import { zustandStorage } from "@/lib/storage";
import {
  fetchAnnouncements,
  type Announcement,
} from "@/services/announcements";

const MIN_FETCH_INTERVAL_MS = 5 * 60 * 1000;
const RETRY_INTERVAL_MS = 30 * 1000;

interface ReadAnnouncement {
  announcement: Announcement;
  readAt: number;
}

interface PersistedAnnouncements {
  announcements: Announcement[];
  dismissedIds: string[];
  readAnnouncements: Record<string, ReadAnnouncement>;
}

interface AnnouncementStore extends PersistedAnnouncements {
  fetching: boolean;
  fetchFailed: boolean;
  fetchedAt: number | null;
  attemptedAt: number | null;
  fetch: (options?: { force?: boolean }) => Promise<void>;
  dismiss: (id: string) => void;
  setRead: (ids: readonly string[], read: boolean) => void;
}

export const useAnnouncementStore = create<AnnouncementStore>()(
  persist(
    (set, get) => ({
      announcements: [],
      dismissedIds: [],
      readAnnouncements: {},
      fetching: false,
      fetchFailed: false,
      fetchedAt: null,
      attemptedAt: null,
      fetch: async (options) => {
        if (get().fetching) return;
        const fetchedAt = get().fetchedAt;
        const attemptedAt = get().attemptedAt;
        if (
          !options?.force &&
          ((fetchedAt !== null &&
            Date.now() - fetchedAt < MIN_FETCH_INTERVAL_MS) ||
            (attemptedAt !== null &&
              Date.now() - attemptedAt < RETRY_INTERVAL_MS))
        ) {
          return;
        }
        set({ fetching: true, attemptedAt: Date.now() });
        try {
          const list = await fetchAnnouncements();
          if (list === null) {
            set({ fetchFailed: true });
            return;
          }
          const current = new Map(list.map((item) => [item.id, item]));
          const now = Date.now();
          set((state) => {
            const readAnnouncements: PersistedAnnouncements["readAnnouncements"] =
              {};
            for (const [id, entry] of Object.entries(state.readAnnouncements)) {
              const announcement = current.get(id);
              if (announcement) {
                readAnnouncements[id] = { ...entry, announcement };
              } else if (
                now <
                getReadNotificationExpiry(entry.announcement, entry.readAt)
              ) {
                readAnnouncements[id] = entry;
              }
            }
            return {
              announcements: list,
              dismissedIds: state.dismissedIds.filter((id) => current.has(id)),
              readAnnouncements,
              fetchedAt: now,
              fetchFailed: false,
            };
          });
        } catch (e) {
          set({ fetchFailed: true });
          if (!isNetworkError(e)) {
            reportError(e, { module: "announcements" });
          }
        } finally {
          set({ fetching: false });
        }
      },
      dismiss: (id: string) => {
        const cur = get().dismissedIds;
        if (cur.includes(id)) return;
        set({ dismissedIds: [...cur, id] });
      },
      setRead: (ids, read) => {
        const { announcements, readAnnouncements } = get();
        const next = { ...readAnnouncements };
        const now = Date.now();
        let changed = false;

        for (const id of ids) {
          const alreadyRead = Object.hasOwn(next, id);
          if (alreadyRead === read) continue;
          if (read) {
            const announcement = announcements.find((item) => item.id === id);
            if (!announcement) continue;
            next[id] = { announcement, readAt: now };
          } else {
            delete next[id];
          }
          changed = true;
        }

        if (changed) set({ readAnnouncements: next });
      },
    }),
    {
      name: "announcements",
      storage: zustandStorage,
      version: 1,
      migrate: (persistedState): PersistedAnnouncements => {
        const previous = persistedState as Partial<
          Pick<PersistedAnnouncements, "announcements" | "dismissedIds"> & {
            readIds: string[];
          }
        > | null;
        const announcements = previous?.announcements ?? [];
        const readIds = new Set(previous?.readIds);
        const readAt = Date.now();
        return {
          announcements,
          dismissedIds: previous?.dismissedIds ?? [],
          readAnnouncements: Object.fromEntries(
            announcements
              .filter(({ id }) => readIds.has(id))
              .map((announcement) => [
                announcement.id,
                { announcement, readAt },
              ]),
          ),
        };
      },
      partialize: (s) => ({
        announcements: s.announcements,
        dismissedIds: s.dismissedIds,
        readAnnouncements: s.readAnnouncements,
      }),
    },
  ),
);
