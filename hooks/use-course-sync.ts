import { useEffect, useRef } from "react";

import { cleanExpiredExports } from "@/lib/sharing";
import {
  refreshSyncedCalendar,
  retryCalendarSync,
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
        if (!widgetChanged.current) void syncWidgetData();
        cleanExpiredExports();
      },
      { timeout: 3000 },
    );
    return () => cancelIdleCallback(idle);
  }, [ready]);

  useEffect(() => {
    scheduleWeeklyReminders().catch(() => {});
    void syncBackgroundRefresh();
    void retryCalendarSync().catch(() => {});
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
    let widgetPending = false;
    const refreshCourseData = () => {
      if (courseTimer) clearTimeout(courseTimer);
      courseTimer = setTimeout(() => {
        courseTimer = null;
        if (widgetPending) {
          widgetPending = false;
          void syncWidgetData();
        }
        void refreshSyncedCalendar().catch(() => {});
      }, SYNC_DELAY_MS);
    };
    const unsubCourse = useCourseStore.subscribe((state, prev) => {
      if (
        state.courses !== prev.courses ||
        state.termStart !== prev.termStart
      ) {
        refreshReminders("course");
        widgetChanged.current = true;
        widgetPending = true;
        refreshCourseData();
      }
    });
    const unsubSettings = useSettingsStore.subscribe((state, prev) => {
      if (
        state.calendarSync &&
        state.reminderMinutes !== prev.reminderMinutes
      ) {
        refreshCourseData();
      }
    });
    const unsubExam = useExamStore.subscribe((state, prev) => {
      if (state.exams !== prev.exams) refreshReminders("exam");
    });
    return () => {
      if (reminderTimer) clearTimeout(reminderTimer);
      if (courseTimer) clearTimeout(courseTimer);
      unsubCourse();
      unsubSettings();
      unsubExam();
    };
  }, []);
}
