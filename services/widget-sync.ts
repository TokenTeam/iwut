import { getLang, getNativeLanguageTag } from "@/lib/i18n";
import { logger } from "@/lib/logger";
import { createTaskQueue } from "@/lib/task-queue";
import {
  reloadWidgets,
  setWidgetData,
  setWidgetString,
} from "@/modules/widget";
import { SECTION_TIMES } from "@/services/course-time";
import { useCourseStore } from "@/store/course";

interface WidgetCourse {
  name: string;
  room: string;
  day: number;
  weekStart: number;
  weekEnd: number;
  sectionStart: number;
  sectionEnd: number;
  startTime: string;
  endTime: string;
}

const widgetQueue = createTaskQueue();
let retryNeeded = false;

export function syncWidgetData(
  source: "schedule" | "language" | "retry" = "schedule",
): Promise<void> {
  return widgetQueue(async () => {
    if (source === "retry" && !retryNeeded) return;
    try {
      if (source !== "language" || retryNeeded) await writeSchedule();
      await setWidgetString("lang", getNativeLanguageTag(getLang()) ?? "");
      await reloadWidgets();
      retryNeeded = false;
    } catch (error) {
      retryNeeded = true;
      logger.warn("Widget sync failed", error);
    }
  });
}

async function writeSchedule() {
  const { courses, termStart } = useCourseStore.getState();

  // Coerce every field to a non-null primitive. The native widget decodes
  // into non-optional Swift types; a stray null/undefined here would otherwise
  // fail decoding and blank the widget.
  const widgetCourses: WidgetCourse[] = courses.map((c) => ({
    name: c.name ?? "",
    room: c.room ?? "",
    day: c.day ?? 0,
    weekStart: c.weekStart ?? 0,
    weekEnd: c.weekEnd ?? 0,
    sectionStart: c.sectionStart ?? 0,
    sectionEnd: c.sectionEnd ?? 0,
    startTime: c.startTime || (SECTION_TIMES[c.sectionStart]?.[0] ?? ""),
    endTime: c.endTime || (SECTION_TIMES[c.sectionEnd]?.[1] ?? ""),
  }));

  await setWidgetData("schedule", {
    courses: widgetCourses,
    termStart: termStart || "",
    updatedAt: new Date().toISOString(),
  });
}
