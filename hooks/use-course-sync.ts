import { useEffect, useRef } from "react";

import { cleanExpiredExports } from "@/lib/sharing";
import {
  clearSyncedCalendarData,
  syncCoursesToCalendar,
} from "@/services/calendar-sync";
import {
  scheduleWeeklyReminders,
  syncBackgroundRefresh,
} from "@/services/course-notification";
import { syncWidgetData } from "@/services/widget-sync";
import { useCourseStore } from "@/store/course";
import { useExamStore } from "@/store/exam";
import { useSettingsStore } from "@/store/settings";

const SYNC_DELAY_MS = 400;

export function useCourseSync(ready: boolean) {
  const widgetChanged = useRef(false);
  useEffect(() => {
    if (!ready) return;
    const idle = requestIdleCallback(
      () => {
        // 启动期间的课程变更交给后续的订阅同步
        if (!widgetChanged.current) void syncWidgetData().catch(() => {});
        cleanExpiredExports();
      },
      { timeout: 3000 },
    );
    return () => cancelIdleCallback(idle);
  }, [ready]);

  useEffect(() => {
    scheduleWeeklyReminders().catch(() => {});
    void syncBackgroundRefresh();
  }, []);

  useEffect(() => {
    let reminderTimer: ReturnType<typeof setTimeout> | null = null;
    let changes = { course: false, exam: false };
    const refreshReminders = (source: keyof typeof changes) => {
      changes[source] = true;
      if (reminderTimer) clearTimeout(reminderTimer);
      reminderTimer = setTimeout(() => {
        reminderTimer = null;
        void scheduleWeeklyReminders(changes).catch(() => {});
        changes = { course: false, exam: false };
      }, SYNC_DELAY_MS);
    };

    let courseTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubCourse = useCourseStore.subscribe((state, prev) => {
      if (
        state.courses !== prev.courses ||
        state.termStart !== prev.termStart
      ) {
        refreshReminders("course");
        widgetChanged.current = true;
        if (courseTimer) clearTimeout(courseTimer);
        courseTimer = setTimeout(() => {
          courseTimer = null;
          syncWidgetData().catch(() => {});
          const { calendarSync, syncedCalendarIds } =
            useSettingsStore.getState();
          if (!calendarSync) return;
          if (!state.termStart || state.courses.length === 0) {
            void clearSyncedCalendarData().catch(() => {});
          } else {
            void syncCoursesToCalendar(
              syncedCalendarIds.length ? syncedCalendarIds : undefined,
            ).catch(() => {});
          }
        }, SYNC_DELAY_MS);
      }
    });
    const unsubExam = useExamStore.subscribe((state, prev) => {
      if (state.exams !== prev.exams) refreshReminders("exam");
    });
    return () => {
      if (reminderTimer) clearTimeout(reminderTimer);
      if (courseTimer) clearTimeout(courseTimer);
      unsubCourse();
      unsubExam();
    };
  }, []);
}
