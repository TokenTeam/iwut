import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import { AppState, PermissionsAndroid, Platform } from "react-native";

import { getCurrentWeek, getTermClassTimeMs } from "@/lib/date";
import { t } from "@/lib/i18n";
import { reportError } from "@/lib/report";
import { createTaskQueue } from "@/lib/task-queue";
import {
  cancel,
  cancelScheduled,
  cancelStaleCountdowns,
  clearExpiredLiveActivities,
  createChannel,
  getCourseDndStatus,
  requestAuthorization,
  scheduleCountdown,
  scheduleNotification,
  showCountdown,
} from "@/modules/notification";
import { SECTION_TIMES } from "@/services/course-time";
import { buildExamReminders } from "@/services/exam-notification";
import { useCourseStore } from "@/store/course";
import { useExamStore } from "@/store/exam";
import { useSettingsStore } from "@/store/settings";
import { useUserBindStore } from "@/store/user-bind";

const CHANNEL_ID = "course_reminder";
const EXAM_CHANNEL_ID = "exam_reminder";
const BACKGROUND_TASK_NAME = "course-reminder-refresh";
const BACKGROUND_RETRY_INTERVAL_MS = 60_000;
const SCHEDULE_WEEKS = 2;
const LIVE_ACTIVITY_ID = 9999;
const reminderQueue = createTaskQueue();
const backgroundRefreshQueue = createTaskQueue();
let backgroundRetryAt: number | null = null;
let liveActivityTimer: ReturnType<typeof setTimeout> | null = null;

function enqueueReminderTask(
  action: string,
  task: () => Promise<void>,
): Promise<void> {
  return reminderQueue(task).catch((error) => {
    reportError(error, { module: "course-notification", action });
    throw error;
  });
}

export async function ensureCourseNotificationPermission(): Promise<boolean> {
  if (Platform.OS === "android") {
    if (typeof Platform.Version === "number" && Platform.Version < 33) {
      return true;
    }

    const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    const alreadyGranted = await PermissionsAndroid.check(permission);
    if (alreadyGranted) return true;

    const result = await PermissionsAndroid.request(permission);
    if (result === PermissionsAndroid.RESULTS.GRANTED) return true;

    return false;
  }

  if (Platform.OS === "ios") {
    const granted = await requestAuthorization();
    if (granted) return true;

    return false;
  }

  return true;
}

export async function getCourseNotificationPermissionIssue(): Promise<
  "notification" | "exact-alarm" | null
> {
  if (!(await ensureCourseNotificationPermission())) return "notification";
  if (Platform.OS === "android" && Number(Platform.Version) >= 31) {
    const status = await getCourseDndStatus();
    if (!status.exactAlarmAccess) return "exact-alarm";
  }
  return null;
}

function hashReminderId(input: string): number {
  let hash = 0x811c9dc5;

  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }

  return hash & 0x7fffffff;
}

function getReminderId(
  termStart: string,
  week: number,
  course: {
    name: string;
    room: string;
    teacher: string;
    day: number;
    sectionStart: number;
    sectionEnd: number;
  },
  classStartMs: number,
): number {
  const id = hashReminderId(
    [
      termStart,
      week,
      course.day,
      course.sectionStart,
      course.sectionEnd,
      classStartMs,
      course.name,
      course.room,
      course.teacher,
    ].join("|"),
  );

  return id === LIVE_ACTIVITY_ID ? LIVE_ACTIVITY_ID + 1 : id;
}

function reserveReminderId(baseId: number, scheduledIds: Set<number>): number {
  let id = baseId;

  while (scheduledIds.has(id) || id === LIVE_ACTIVITY_ID) {
    id = (id + 1) & 0x7fffffff;
  }

  scheduledIds.add(id);
  return id;
}

TaskManager.defineTask(BACKGROUND_TASK_NAME, async () => {
  try {
    await scheduleWeeklyReminders();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export function syncBackgroundRefresh(options?: { retryOnly?: boolean }) {
  return backgroundRefreshQueue(async () => {
    if (
      options?.retryOnly &&
      (backgroundRetryAt === null || Date.now() < backgroundRetryAt)
    ) {
      return;
    }

    const { courseReminder, examReminder } = useSettingsStore.getState();
    const enabled = courseReminder || examReminder;
    try {
      const registered =
        await TaskManager.isTaskRegisteredAsync(BACKGROUND_TASK_NAME);
      if (enabled && !registered) {
        await BackgroundTask.registerTaskAsync(BACKGROUND_TASK_NAME, {
          minimumInterval: 60 * 6,
        });
      } else if (!enabled && registered) {
        await BackgroundTask.unregisterTaskAsync(BACKGROUND_TASK_NAME);
      }
      backgroundRetryAt = null;
    } catch (error) {
      backgroundRetryAt = Date.now() + BACKGROUND_RETRY_INTERVAL_MS;
      reportError(error, {
        module: "course-notification",
        action: "background-refresh",
      });
      return "backgroundFailed" as const;
    }
  });
}

async function initNotificationChannel(): Promise<void> {
  if (Platform.OS === "android") {
    // Android 已有通知渠道的名称和描述不会随语言切换更新
    await createChannel(
      CHANNEL_ID,
      t("notif.channelName"),
      t("notif.channelDesc"),
    );
    await createChannel(
      EXAM_CHANNEL_ID,
      t("notif.examChannelName"),
      t("notif.examChannelDesc"),
    );
  }
}

export function showUpcomingLiveActivity(): Promise<void> {
  return enqueueReminderTask("sync-live-activity", syncUpcomingLiveActivity);
}

type ReminderSettings = Pick<
  ReturnType<typeof useSettingsStore.getState>,
  "courseReminder" | "examReminder" | "reminderMinutes"
>;

async function syncUpcomingLiveActivity(
  settings: ReminderSettings = useSettingsStore.getState(),
): Promise<void> {
  if (Platform.OS !== "ios") return;

  if (liveActivityTimer) {
    clearTimeout(liveActivityTimer);
    liveActivityTimer = null;
  }
  await clearExpiredLiveActivities();
  if (AppState.currentState !== "active") return;

  const { courseReminder, reminderMinutes } = settings;
  const { courses, termStart } = useCourseStore.getState();
  if (!courseReminder || !termStart || courses.length === 0) {
    await cancel(LIVE_ACTIVITY_ID);
    return;
  }

  const currentWeek = getCurrentWeek(termStart);
  const now = Date.now();
  const windowMs = reminderMinutes * 60 * 1000;

  let nearest: { name: string; info: string; classStartMs: number } | null =
    null;
  let nextTransition: number | null = null;

  for (const course of courses) {
    if (currentWeek < course.weekStart || currentWeek > course.weekEnd)
      continue;

    const startTimeStr =
      course.startTime || SECTION_TIMES[course.sectionStart]?.[0];
    if (!startTimeStr) continue;

    const classStartMs = getTermClassTimeMs(
      termStart,
      currentWeek,
      course.day,
      startTimeStr,
    );
    if (classStartMs == null) continue;

    const triggerAtMs = classStartMs - windowMs;

    if (classStartMs > now) {
      const transition = triggerAtMs > now ? triggerAtMs : classStartMs;
      if (nextTransition === null || transition < nextTransition)
        nextTransition = transition;
    }
    if (now >= triggerAtMs && now < classStartMs) {
      if (!nearest || classStartMs < nearest.classStartMs) {
        nearest = {
          name: course.name,
          info: `${course.room} · ${startTimeStr}`,
          classStartMs,
        };
      }
    }
  }

  if (nearest) {
    await showCountdown(
      LIVE_ACTIVITY_ID,
      CHANNEL_ID,
      nearest.name,
      nearest.info,
      nearest.classStartMs,
      true,
      true,
    );
  } else {
    await cancel(LIVE_ACTIVITY_ID);
  }

  if (nextTransition !== null) {
    liveActivityTimer = setTimeout(
      () => {
        liveActivityTimer = null;
        void showUpcomingLiveActivity().catch(() => {});
      },
      Math.max(1, nextTransition - Date.now()),
    );
  }
}

export function scheduleWeeklyReminders(changes?: {
  course: boolean;
  exam: boolean;
}): Promise<void> {
  return enqueueReminderTask("schedule-reminders", async () => {
    const settings = useSettingsStore.getState();
    if (
      changes &&
      !(changes.course && settings.courseReminder) &&
      !(changes.exam && settings.examReminder)
    )
      return;
    await doScheduleWeeklyReminders(settings);
  });
}

export type ReminderChange =
  | { courseReminder: boolean }
  | { examReminder: boolean }
  | { reminderMinutes: number };

export function updateReminderSettings(
  change: ReminderChange,
): Promise<void | "restoreFailed" | "backgroundFailed"> {
  return reminderQueue(async () => {
    const previous = useSettingsStore.getState();
    const next = { ...previous, ...change };
    if ("reminderMinutes" in change && !next.courseReminder) {
      useSettingsStore.setState(change);
      return;
    }

    try {
      await doScheduleWeeklyReminders(next);
    } catch (error) {
      try {
        await doScheduleWeeklyReminders(previous);
      } catch (restoreError) {
        reportError(error, {
          module: "course-notification",
          action: "settings",
        });
        reportError(restoreError, {
          module: "course-notification",
          action: "restore",
        });
        return "restoreFailed";
      }
      throw error;
    }

    useSettingsStore.setState(change);
    return syncBackgroundRefresh();
  });
}

async function doScheduleWeeklyReminders(
  settings: ReminderSettings,
): Promise<void> {
  const { courseReminder, examReminder, reminderMinutes } = settings;

  if (courseReminder || examReminder) await initNotificationChannel();
  await cancelScheduled();

  const scheduledIds = new Set<number>();
  const now = Date.now();
  if (courseReminder) {
    await scheduleCourseReminders(scheduledIds, reminderMinutes, now);
  }
  if (Platform.OS === "android") {
    await cancelStaleCountdowns(
      CHANNEL_ID,
      courseReminder ? Date.now() + reminderMinutes * 60_000 : 0,
      scheduledIds,
    );
  }
  if (examReminder) {
    await scheduleExamReminders(scheduledIds, now);
  }

  await syncUpcomingLiveActivity(settings).catch((error) =>
    reportError(error, {
      module: "course-notification",
      action: "sync-live-activity",
    }),
  );
}

async function scheduleCourseReminders(
  scheduledIds: Set<number>,
  reminderMinutes: number,
  now: number,
): Promise<void> {
  const { courses, termStart } = useCourseStore.getState();
  if (!termStart || courses.length === 0) return;

  const currentWeek = getCurrentWeek(termStart);

  for (let offset = 0; offset < SCHEDULE_WEEKS; offset++) {
    const week = currentWeek + offset;

    for (const course of courses) {
      if (week < course.weekStart || week > course.weekEnd) continue;

      const startTimeStr =
        course.startTime || SECTION_TIMES[course.sectionStart]?.[0];
      if (!startTimeStr) continue;

      const classStartMs = getTermClassTimeMs(
        termStart,
        week,
        course.day,
        startTimeStr,
      );
      if (classStartMs == null) continue;

      const triggerAtMs = classStartMs - reminderMinutes * 60 * 1000;

      if (classStartMs <= now) continue;
      if (Platform.OS === "ios" && triggerAtMs <= now) continue;

      const id = reserveReminderId(
        getReminderId(termStart, week, course, classStartMs),
        scheduledIds,
      );

      if (triggerAtMs <= now) {
        await showCountdown(
          id,
          CHANNEL_ID,
          course.name,
          `${course.room} · ${startTimeStr}`,
          classStartMs,
          true,
          true,
        );
        continue;
      }

      await scheduleCountdown(
        id,
        CHANNEL_ID,
        course.name,
        `${course.room} · ${startTimeStr}`,
        triggerAtMs,
        classStartMs,
        true,
        true,
      );
    }
  }
}

async function scheduleExamReminders(
  scheduledIds: Set<number>,
  now: number,
): Promise<void> {
  const { exams, studentId } = useExamStore.getState();
  const user = useUserBindStore.getState();
  if (!user.isBound || user.studentId !== studentId || exams.length === 0)
    return;

  const items = buildExamReminders(exams, now);

  for (const item of items) {
    const id = reserveReminderId(hashReminderId(item.key), scheduledIds);

    await scheduleNotification(
      id,
      EXAM_CHANNEL_ID,
      item.title,
      item.body,
      item.triggerAtMs,
    );
  }
}
