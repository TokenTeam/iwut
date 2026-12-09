import { create } from "zustand";
import { persist } from "zustand/middleware";

import { getReadNotificationExpiry } from "@/lib/notifications";
import { zustandStorage } from "@/lib/storage";
import type { AcademicNotification } from "@/services/academic-notifications";

interface AcademicNotificationRecord {
  notice: AcademicNotification;
  readAt: number | null;
}

interface AcademicNotificationStore {
  studentId: string;
  records: AcademicNotificationRecord[];
  publish: (
    studentId: string,
    notices: AcademicNotification[],
  ) => AcademicNotification[];
  setRead: (studentId: string, ids: readonly string[], read: boolean) => void;
  clear: () => void;
}

export const useAcademicNotificationStore = create<AcademicNotificationStore>()(
  persist(
    (set, get) => ({
      studentId: "",
      records: [],
      publish: (studentId, notices) => {
        if (notices.length === 0) return [];
        const state = get();
        const now = Date.now();
        const records =
          state.studentId === studentId
            ? state.records.filter(
                ({ readAt }) =>
                  readAt === null ||
                  now < getReadNotificationExpiry({}, readAt),
              )
            : [];
        const ids = new Set(records.map(({ notice }) => notice.id));
        const added: AcademicNotification[] = [];
        for (const notice of notices) {
          if (ids.has(notice.id)) continue;
          ids.add(notice.id);
          added.push(notice);
          records.push({ notice, readAt: null });
        }
        set({ studentId, records });
        return added;
      },
      setRead: (studentId, ids, read) => {
        const state = get();
        if (state.studentId !== studentId || !ids.length) return;
        const selected = new Set(ids);
        const now = Date.now();
        let changed = false;
        const records = state.records.map((record) => {
          if (
            !selected.has(record.notice.id) ||
            (record.readAt !== null) === read
          )
            return record;
          changed = true;
          return { ...record, readAt: read ? now : null };
        });
        if (changed) set({ records });
      },
      clear: () => set({ studentId: "", records: [] }),
    }),
    {
      name: "academic-notifications",
      storage: zustandStorage,
      partialize: ({ studentId, records }) => ({ studentId, records }),
    },
  ),
);
