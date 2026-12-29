import {
  CalendarAccessLevel,
  createCalendar,
  EntityTypes,
  type ExpoCalendar,
  ExpoCalendarEvent,
  Frequency,
  getCalendars,
  getDefaultCalendarSync,
  requestCalendarPermissions,
  SourceType,
} from "expo-calendar/next";
import { Platform } from "react-native";

import { getTermClassTimeMs } from "@/lib/date";
import { t } from "@/lib/i18n";
import { reportError } from "@/lib/report";
import { getMMKV } from "@/lib/storage";
import { createTaskQueue } from "@/lib/task-queue";
import { SECTION_TIMES } from "@/services/course-time";
import { type Course, useCourseStore } from "@/store/course";
import { useSettingsStore } from "@/store/settings";

// iOS 按存储的 ID 识别日历，避免误删同名日历
const CALENDAR_IDS_STORAGE_KEY = "calendar-sync.calendarId";

function getStoredCalendarIds(): string[] {
  const raw = getMMKV().getString(CALENDAR_IDS_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((id): id is string => typeof id === "string");
    }
  } catch {}
  return [raw];
}

function setStoredCalendarIds(ids: string[]): void {
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 0) {
    getMMKV().remove(CALENDAR_IDS_STORAGE_KEY);
  } else {
    getMMKV().set(CALENDAR_IDS_STORAGE_KEY, JSON.stringify(uniqueIds));
  }
}

const SYNCED_EVENT_IDS_KEY = "calendar-sync.eventIds";
const LEGACY_EVENT_IDS_KEY = "__legacy__";
type StoredEventIds = Record<string, string[]>;

function getStoredEventIds(): StoredEventIds {
  const raw = getMMKV().getString(SYNCED_EVENT_IDS_KEY);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return {
        [LEGACY_EVENT_IDS_KEY]: parsed.filter(
          (id): id is string => typeof id === "string",
        ),
      };
    }
    if (parsed && typeof parsed === "object") {
      return Object.fromEntries(
        Object.entries(parsed).flatMap(([calendarId, ids]) => {
          if (!Array.isArray(ids)) return [];
          const validIds = ids.filter(
            (id): id is string => typeof id === "string",
          );
          return validIds.length > 0 ? [[calendarId, validIds]] : [];
        }),
      );
    }
  } catch {
    return {};
  }
  return {};
}

function setStoredEventIds(idsByCalendar: StoredEventIds): void {
  const entries = Object.entries(idsByCalendar).flatMap(([calendarId, ids]) => {
    const uniqueIds = [...new Set(ids)];
    return uniqueIds.length > 0 ? [[calendarId, uniqueIds] as const] : [];
  });
  if (entries.length === 0) {
    getMMKV().remove(SYNCED_EVENT_IDS_KEY);
  } else {
    getMMKV().set(
      SYNCED_EVENT_IDS_KEY,
      JSON.stringify(Object.fromEntries(entries)),
    );
  }
}

const CALENDAR_COLOR = "#007AFF";
const ANDROID_CALENDAR_READY_DELAY_MS = 200;
// 部分 Android 日历 Provider 会拒绝非 ASCII 账户名
const APP_ACCOUNT_NAME = "iwut.tokenteam.dev";
const CALENDAR_INTERNAL_NAME = "iwut_schedule";

export async function requestCalendarPermission(): Promise<boolean> {
  const { status } = await requestCalendarPermissions();
  return status === "granted";
}

function isAppCalendar(calendar: ExpoCalendar): boolean {
  if (Platform.OS === "android") {
    return (
      calendar.name === CALENDAR_INTERNAL_NAME ||
      calendar.source?.name === APP_ACCOUNT_NAME
    );
  }
  return getStoredCalendarIds().includes(calendar.id);
}

async function findAppCalendars(): Promise<ExpoCalendar[]> {
  const calendars = await getCalendars(EntityTypes.EVENT);
  return calendars.filter(isAppCalendar);
}

async function deleteCalendarSafe(calendar: ExpoCalendar): Promise<boolean> {
  try {
    await calendar.delete();
    return true;
  } catch {
    return false;
  }
}

async function deleteCalendars(calendars: ExpoCalendar[]): Promise<string[]> {
  const results = await Promise.all(
    calendars.map(async (calendar) => ({
      id: calendar.id,
      deleted: await deleteCalendarSafe(calendar),
    })),
  );
  return results.filter((result) => !result.deleted).map((result) => result.id);
}

async function createAppCalendar(): Promise<ExpoCalendar> {
  const title = t("calSync.title");
  if (Platform.OS === "ios") {
    const defaultCalendar = getDefaultCalendarSync();
    return createCalendar({
      title,
      color: CALENDAR_COLOR,
      entityType: EntityTypes.EVENT,
      sourceId: defaultCalendar.source.id,
      source: defaultCalendar.source,
      name: title,
      ownerAccount: "personal",
      accessLevel: CalendarAccessLevel.OWNER,
    });
  }

  return createCalendar({
    title,
    name: CALENDAR_INTERNAL_NAME,
    color: CALENDAR_COLOR,
    entityType: EntityTypes.EVENT,
    source: {
      isLocalAccount: true,
      name: APP_ACCOUNT_NAME,
      type: SourceType.LOCAL,
    },
    ownerAccount: APP_ACCOUNT_NAME,
    accessLevel: CalendarAccessLevel.OWNER,
    isVisible: true,
    isSynced: true,
    allowsModifications: true,
  });
}

function formatLocation(room: string | undefined): string | undefined {
  if (!room) return undefined;
  if (
    room.startsWith("马区") ||
    room.startsWith("南湖") ||
    room.startsWith("余区")
  ) {
    return `武理-${room}`;
  }
  return room;
}

function formatEventDateForReport(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return String(value);
}

export interface CalendarInfo {
  id: string;
  title: string;
  color?: string;
  accountName: string;
}

function toCalendarInfo(calendar: ExpoCalendar): CalendarInfo {
  return {
    id: calendar.id,
    title: calendar.title || "—",
    color: calendar.color ?? undefined,
    accountName: calendar.source?.name ?? "",
  };
}

export const APP_LOCAL_CALENDAR_ID = "__iwut_local__";

export async function getWritableCalendars(): Promise<CalendarInfo[]> {
  const calendars = await getCalendars(EntityTypes.EVENT);
  return calendars
    .filter(
      (calendar) => !isAppCalendar(calendar) && calendar.allowsModifications,
    )
    .map(toCalendarInfo);
}

const calendarQueue = createTaskQueue();

interface SyncResult {
  permissionDenied?: boolean;
  success: boolean;
  count: number;
  failed: number;
  error?: string;
}

export function syncCoursesToCalendar(
  targetCalendarIds?: string[],
): Promise<SyncResult> {
  const ids = targetCalendarIds?.length
    ? [...new Set(targetCalendarIds)]
    : [APP_LOCAL_CALENDAR_ID];
  return calendarQueue(() => syncCalendarTargets(ids));
}

export function refreshSyncedCalendar(): Promise<void> {
  return calendarQueue(async () => {
    if (!useSettingsStore.getState().calendarSync) return;
    const { courses, termStart } = useCourseStore.getState();
    if (!termStart || courses.length === 0) {
      await doRemoveSyncedCalendarData(true);
    } else {
      await syncCalendarTargets();
    }
  });
}

async function syncCalendarTargets(
  selectedIds?: string[],
): Promise<SyncResult> {
  try {
    const result = await doSyncCoursesToCalendar(
      selectedIds ?? useSettingsStore.getState().syncedCalendarIds,
    );
    if (result.success && selectedIds) {
      useSettingsStore.getState().setSyncedCalendarIds(selectedIds);
    }
    return result;
  } catch (error) {
    reportError(error, {
      module: "calendar-sync",
      operation: "sync",
      platform: Platform.OS,
      platformVersion: String(Platform.Version),
    });
    return {
      success: false,
      count: 0,
      failed: 0,
      error: error instanceof Error ? error.message : t("calSync.errUnknown"),
    };
  }
}

async function doSyncCoursesToCalendar(
  targetCalendarIds: string[],
): Promise<SyncResult> {
  const { courses, termStart } = useCourseStore.getState();
  if (!termStart || courses.length === 0) {
    return {
      success: false,
      count: 0,
      failed: 0,
      error: t("calSync.errNoData"),
    };
  }

  const hasPermission = await requestCalendarPermission();
  if (!hasPermission) {
    return {
      success: false,
      count: 0,
      failed: 0,
      error: t("calSync.errNoPermission"),
      permissionDenied: true,
    };
  }

  const reminderMinutes = useSettingsStore.getState().reminderMinutes;
  // 用负偏移表示在事件开始前提醒
  const reminderOffset = -reminderMinutes;

  const requestedIds = new Set(targetCalendarIds);
  const useLocalCalendar =
    requestedIds.size === 0 || requestedIds.has(APP_LOCAL_CALENDAR_ID);
  requestedIds.delete(APP_LOCAL_CALENDAR_ID);

  const calendars = await getCalendars(EntityTypes.EVENT);
  const staleAppCalendars = calendars.filter(isAppCalendar);
  const oldAppCalendarIds = getStoredCalendarIds();
  const oldExternalEventIds = getStoredEventIds();

  const targets: ExpoCalendar[] = [];
  let newAppCalendar: ExpoCalendar | null = null;
  let unresolvedTargetCount = 0;

  if (requestedIds.size > 0) {
    const resolvedExternalIds = new Set<string>();
    for (const calendar of calendars) {
      if (
        requestedIds.has(calendar.id) &&
        calendar.allowsModifications &&
        !isAppCalendar(calendar)
      ) {
        targets.push(calendar);
        resolvedExternalIds.add(calendar.id);
      }
    }
    unresolvedTargetCount += requestedIds.size - resolvedExternalIds.size;
  }

  if (useLocalCalendar) {
    try {
      newAppCalendar = await createAppCalendar();
      targets.push(newAppCalendar);
      if (Platform.OS === "android") {
        await new Promise((resolve) =>
          setTimeout(resolve, ANDROID_CALENDAR_READY_DELAY_MS),
        );
      }
    } catch (error) {
      reportError(error, { module: "calendar-sync", platform: Platform.OS });
      unresolvedTargetCount++;
      if (targets.length === 0) {
        return {
          success: false,
          count: 0,
          failed: 0,
          error:
            error instanceof Error ? error.message : t("calSync.errUnknown"),
        };
      }
    }
  }

  if (targets.length === 0) {
    return {
      success: false,
      count: 0,
      failed: 0,
      error: t("calSync.errWriteFail"),
    };
  }

  const courseEvents = courses.flatMap((course) => {
    const event = createEventForCourse(course, termStart, reminderOffset);
    return event ? [{ course, event }] : [];
  });
  if (courseEvents.length === 0) {
    if (newAppCalendar) await deleteCalendarSafe(newAppCalendar);
    return {
      success: false,
      count: 0,
      failed: 0,
      error: t("calSync.errWriteFail"),
    };
  }

  const writeResults: {
    calendar: ExpoCalendar;
    createdIds: string[];
    createdCount: number;
    complete: boolean;
  }[] = [];
  let reported = false;

  for (const calendar of targets) {
    const createdIds: string[] = [];
    let createdCount = 0;
    let writeFailed = false;
    for (const { course, event } of courseEvents) {
      try {
        const created = await calendar.createEvent(event);
        createdCount++;
        if (calendar !== newAppCalendar) createdIds.push(created.id);
      } catch (error) {
        writeFailed = true;
        if (!reported) {
          reported = true;
          reportError(error, {
            module: "calendar-sync",
            course: course.name,
            day: course.day,
            section: `${course.sectionStart}-${course.sectionEnd}`,
            calendarId: calendar.id,
            startDate: formatEventDateForReport(event.startDate),
            endDate: formatEventDateForReport(event.endDate),
            timeZone: event.timeZone,
            platform: Platform.OS,
            platformVersion: String(Platform.Version),
          });
        }
      }
    }
    writeResults.push({
      calendar,
      createdIds,
      createdCount,
      complete: !writeFailed && createdCount === courseEvents.length,
    });
  }

  const completedResults = writeResults.filter((result) => result.complete);
  const count = completedResults.length * courseEvents.length;
  const failed =
    (unresolvedTargetCount + writeResults.length - completedResults.length) *
    courseEvents.length;

  const nextExternalEventIds: StoredEventIds = {};
  const externalResults = writeResults.filter(
    (result) => result.calendar !== newAppCalendar,
  );

  for (const result of externalResults) {
    const oldIds = oldExternalEventIds[result.calendar.id] ?? [];
    if (result.complete) {
      nextExternalEventIds[result.calendar.id] = [
        ...(await deleteEventIds(oldIds)),
        ...result.createdIds,
      ];
    } else {
      nextExternalEventIds[result.calendar.id] = [
        ...oldIds,
        ...(await deleteEventIds(result.createdIds)),
      ];
    }
  }

  const allExternalTargetsComplete =
    requestedIds.size === externalResults.length &&
    externalResults.every((result) => result.complete);
  for (const [calendarId, ids] of Object.entries(oldExternalEventIds)) {
    if (Object.hasOwn(nextExternalEventIds, calendarId)) continue;
    const canDelete =
      !requestedIds.has(calendarId) &&
      completedResults.length > 0 &&
      (calendarId !== LEGACY_EVENT_IDS_KEY || allExternalTargetsComplete);
    const remainingIds = canDelete ? await deleteEventIds(ids) : ids;
    if (remainingIds.length > 0) {
      nextExternalEventIds[calendarId] = remainingIds;
    }
  }
  setStoredEventIds(nextExternalEventIds);

  const localResult = writeResults.find(
    (result) => result.calendar === newAppCalendar,
  );
  const staleAppCalendarIds = staleAppCalendars.map((calendar) => calendar.id);
  if (localResult?.complete && newAppCalendar) {
    const failedOldCalendarIds = await deleteCalendars(staleAppCalendars);
    setStoredCalendarIds([...failedOldCalendarIds, newAppCalendar.id]);
  } else if (useLocalCalendar) {
    const rollbackFailed =
      newAppCalendar && !(await deleteCalendarSafe(newAppCalendar))
        ? [newAppCalendar.id]
        : [];
    setStoredCalendarIds([
      ...oldAppCalendarIds,
      ...staleAppCalendarIds,
      ...rollbackFailed,
    ]);
  } else if (completedResults.length > 0) {
    setStoredCalendarIds(await deleteCalendars(staleAppCalendars));
  }

  if (count === 0) {
    return {
      success: false,
      count: 0,
      failed,
      error: t("calSync.errWriteFail"),
    };
  }

  return { success: true, count, failed };
}

type EventInput = Omit<Partial<ExpoCalendarEvent>, "id" | "organizer">;

function createEventForCourse(
  course: Course,
  termStart: string,
  reminderOffset: number,
): EventInput | null {
  const startTime = course.startTime || SECTION_TIMES[course.sectionStart]?.[0];
  const endTime = course.endTime || SECTION_TIMES[course.sectionEnd]?.[1];
  if (!startTime || !endTime) return null;

  const startMs = getTermClassTimeMs(
    termStart,
    course.weekStart,
    course.day,
    startTime,
  );
  const endMs = getTermClassTimeMs(
    termStart,
    course.weekStart,
    course.day,
    endTime,
  );
  if (startMs == null || endMs == null || startMs >= endMs) return null;

  const occurrence = course.weekEnd - course.weekStart + 1;
  if (occurrence < 1) return null;

  const event: EventInput = {
    title: course.name,
    location: formatLocation(course.room),
    startDate: new Date(startMs),
    endDate: new Date(endMs),
    alarms: [{ relativeOffset: reminderOffset }],
    notes: course.teacher
      ? t("calSync.teacherNotes", { teacher: course.teacher })
      : undefined,
    timeZone: "Asia/Shanghai",
  };

  if (occurrence > 1) {
    // 按周重复以减少云日历写入量
    event.recurrenceRule = {
      frequency: Frequency.WEEKLY,
      interval: 1,
      occurrence,
    };
  }

  return event;
}

async function deleteEventIds(ids: string[]): Promise<string[]> {
  const failedIds: string[] = [];
  for (const id of ids) {
    let event: ExpoCalendarEvent;
    try {
      event = await ExpoCalendarEvent.get(id);
    } catch (error) {
      if (!isEventNotFoundError(error)) failedIds.push(id);
      continue;
    }
    try {
      await event.delete();
    } catch {
      failedIds.push(id);
    }
  }
  return failedIds;
}

function isEventNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ERR_EVENT_NOT_FOUND"
  );
}

interface RemoveSyncResult {
  success: boolean;
  error?: string;
  permissionDenied?: boolean;
}

async function doRemoveSyncedCalendarData(
  preserveTargets: boolean,
): Promise<RemoveSyncResult> {
  try {
    const hasPermission = await requestCalendarPermission();
    if (!hasPermission) {
      return {
        success: false,
        error: t("calSync.errNoPermission"),
        permissionDenied: true,
      };
    }

    const appCalendars = await findAppCalendars();
    const failedAppCalendarIds = await deleteCalendars(appCalendars);
    setStoredCalendarIds(failedAppCalendarIds);

    const failedEventIds: StoredEventIds = {};
    for (const [calendarId, ids] of Object.entries(getStoredEventIds())) {
      const remainingIds = await deleteEventIds(ids);
      if (remainingIds.length > 0) failedEventIds[calendarId] = remainingIds;
    }
    setStoredEventIds(failedEventIds);

    if (
      failedAppCalendarIds.length > 0 ||
      Object.keys(failedEventIds).length > 0
    ) {
      return { success: false, error: t("calSync.errWriteFail") };
    }

    if (!preserveTargets) useSettingsStore.getState().setSyncedCalendarIds([]);
    return { success: true };
  } catch (error) {
    reportError(error, {
      module: "calendar-sync",
      operation: "delete",
      platform: Platform.OS,
      platformVersion: String(Platform.Version),
    });
    return {
      success: false,
      error: error instanceof Error ? error.message : t("calSync.errUnknown"),
    };
  }
}

export function deleteAppCalendar(): Promise<RemoveSyncResult> {
  return calendarQueue(() => doRemoveSyncedCalendarData(false));
}
