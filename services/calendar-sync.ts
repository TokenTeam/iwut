import {
  Calendar,
  CalendarAccessLevel,
  CalendarEvent,
  EntityTypes,
  Frequency,
  SourceType,
} from "expo-calendar";
import { Platform } from "react-native";

import { isCourse, isTermStart } from "@/lib/course-validation";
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
  const { status } = await Calendar.requestPermissions();
  return status === "granted";
}

function isAppCalendar(calendar: Calendar): boolean {
  if (Platform.OS === "android") {
    return (
      calendar.name === CALENDAR_INTERNAL_NAME ||
      calendar.source?.name === APP_ACCOUNT_NAME
    );
  }
  return getStoredCalendarIds().includes(calendar.id);
}

async function findAppCalendars(): Promise<Calendar[]> {
  const calendars = await Calendar.getAll(EntityTypes.EVENT);
  return calendars.filter(isAppCalendar);
}

async function deleteCalendarSafe(calendar: Calendar): Promise<boolean> {
  try {
    await calendar.delete();
    return true;
  } catch {
    return false;
  }
}

async function deleteCalendars(calendars: Calendar[]): Promise<string[]> {
  const results = await Promise.all(
    calendars.map(async (calendar) => ({
      id: calendar.id,
      deleted: await deleteCalendarSafe(calendar),
    })),
  );
  return results.filter((result) => !result.deleted).map((result) => result.id);
}

async function createAppCalendar(): Promise<Calendar> {
  const title = t("calSync.title");
  if (Platform.OS === "ios") {
    const defaultCalendar = Calendar.getDefaultSync();
    return Calendar.create({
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

  return Calendar.create({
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

function toCalendarInfo(calendar: Calendar): CalendarInfo {
  return {
    id: calendar.id,
    title: calendar.title || "—",
    color: calendar.color ?? undefined,
    accountName: calendar.source?.name ?? "",
  };
}

export const APP_LOCAL_CALENDAR_ID = "__iwut_local__";

export async function getWritableCalendars(): Promise<CalendarInfo[]> {
  const calendars = await Calendar.getAll(EntityTypes.EVENT);
  return calendars
    .filter(
      (calendar) => !isAppCalendar(calendar) && calendar.allowsModifications,
    )
    .map(toCalendarInfo);
}

const calendarQueue = createTaskQueue();
const RETRY_INTERVAL_MS = 60_000;
const RETRY_KEY = "calendar-sync.pending";
let queuedRefresh: Promise<void> | null = null;

interface Cleanup {
  calendars: string[];
  events: string[];
}

interface SyncResult {
  permissionDenied?: boolean;
  success: boolean;
  count: number;
  failed: number;
  cleanup?: Cleanup;
  failedTargets?: string[];
  error?: string;
}

export function getCalendarSyncMessage(result: SyncResult) {
  const partial = result.failed > 0 || !!result.cleanup;
  return {
    type: partial ? "info" : "success",
    text1: partial
      ? t("calendarSet.syncPartial")
      : t("calendarSet.syncedToast"),
    text2: result.cleanup
      ? t("calendarSet.cleanupPending")
      : result.failed > 0
        ? t("calendarSet.syncedPartialSub", {
            n: result.count,
            m: result.failed,
          })
        : t("calendarSet.syncedSub", { n: result.count }),
  };
}

function setRetry(targets: string[], cleanup?: Cleanup) {
  if (!targets.length && !cleanup) {
    getMMKV().remove(RETRY_KEY);
    return;
  }
  getMMKV().set(
    RETRY_KEY,
    JSON.stringify({
      targets,
      calendars: cleanup?.calendars ?? [],
      events: cleanup?.events ?? [],
      failedAt: Date.now(),
    }),
  );
}

function isIdList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((id) => typeof id === "string");
}

export function syncCoursesToCalendar(
  targetCalendarIds?: string[],
): Promise<SyncResult> {
  const ids = targetCalendarIds?.length
    ? [...new Set(targetCalendarIds)]
    : [APP_LOCAL_CALENDAR_ID];
  return calendarQueue(async () => {
    const result = await syncCalendarTargets(ids, true);
    if (result.success) {
      useSettingsStore.getState().setSyncedCalendarIds(ids);
      setRetry(result.failedTargets ?? [], result.cleanup);
    }
    return result;
  });
}

export function refreshSyncedCalendar(): Promise<void> {
  if (queuedRefresh) return queuedRefresh;
  queuedRefresh = calendarQueue(async () => {
    queuedRefresh = null;
    await refreshCalendar();
  });
  return queuedRefresh;
}

async function refreshCalendar(retryTargets?: string[]) {
  const { calendarSync, syncedCalendarIds } = useSettingsStore.getState();
  if (!calendarSync) return;
  const selected = syncedCalendarIds.length
    ? syncedCalendarIds
    : [APP_LOCAL_CALENDAR_ID];
  const ids = retryTargets
    ? selected.filter((id) => retryTargets.includes(id))
    : selected;
  if (!ids.length) {
    setRetry([]);
    return;
  }
  if (!useCourseStore.getState().courses.length) {
    const result = await doRemoveSyncedCalendarData(true);
    setRetry(result.success ? [] : selected);
    return;
  }
  const result = await syncCalendarTargets(ids, false);
  setRetry(result.success ? (result.failedTargets ?? []) : ids, result.cleanup);
}

export function retryCalendarSync(): Promise<void> {
  return calendarQueue(async () => {
    if (!useSettingsStore.getState().calendarSync) return;
    const raw = getMMKV().getString(RETRY_KEY);
    if (!raw) return;
    let task: unknown;
    try {
      task = JSON.parse(raw);
    } catch {
      setRetry([]);
      return;
    }
    if (
      !task ||
      typeof task !== "object" ||
      !("targets" in task) ||
      !isIdList(task.targets) ||
      !("calendars" in task) ||
      !isIdList(task.calendars) ||
      !("events" in task) ||
      !isIdList(task.events) ||
      !("failedAt" in task) ||
      typeof task.failedAt !== "number"
    ) {
      setRetry([]);
      return;
    }
    const elapsed = Date.now() - task.failedAt;
    if (elapsed >= 0 && elapsed < RETRY_INTERVAL_MS) return;
    if (task.calendars.length || task.events.length) {
      const cleanup = { calendars: task.calendars, events: task.events };
      const result = await doRemoveSyncedCalendarData(true, cleanup);
      if (!result.success) {
        setRetry(task.targets, cleanup);
        return;
      }
    }
    if (task.targets.length) await refreshCalendar(task.targets);
    else setRetry([]);
  });
}

async function syncCalendarTargets(
  ids: string[],
  manual: boolean,
): Promise<SyncResult> {
  try {
    return await doSyncCoursesToCalendar(ids, manual);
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
  manual: boolean,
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

  const { reminderMinutes } = useSettingsStore.getState();
  const courseEvents: { course: Course; event: EventInput }[] = [];
  if (isTermStart(termStart)) {
    for (const course of courses) {
      if (!isCourse(course)) break;
      const event = createEventForCourse(course, termStart, -reminderMinutes);
      if (!event) break;
      courseEvents.push({ course, event });
    }
  }
  if (courseEvents.length !== courses.length) {
    return {
      success: false,
      count: 0,
      failed: courses.length,
      error: t("calSync.errInvalidSchedule"),
    };
  }

  const hasPermission = manual
    ? await requestCalendarPermission()
    : (await Calendar.getPermissions()).granted;
  if (!hasPermission) {
    return {
      success: false,
      count: 0,
      failed: 0,
      error: t("calSync.errNoPermission"),
      permissionDenied: true,
    };
  }

  const selectedIds = manual
    ? targetCalendarIds
    : useSettingsStore.getState().syncedCalendarIds;
  const requestedIds = new Set(targetCalendarIds);
  const useLocalCalendar =
    requestedIds.size === 0 || requestedIds.has(APP_LOCAL_CALENDAR_ID);
  requestedIds.delete(APP_LOCAL_CALENDAR_ID);

  const calendars = await Calendar.getAll(EntityTypes.EVENT);
  const staleAppCalendars = calendars.filter(isAppCalendar);
  const oldAppCalendarIds = getStoredCalendarIds();
  const oldExternalEventIds = getStoredEventIds();

  const targets = calendars.filter(
    (calendar) =>
      requestedIds.has(calendar.id) &&
      calendar.allowsModifications &&
      !isAppCalendar(calendar),
  );
  let newAppCalendar: Calendar | null = null;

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

  const writeResults: {
    calendar: Calendar;
    createdIds: string[];
    complete: boolean;
  }[] = [];
  let reported = false;

  for (const calendar of targets) {
    const createdIds: string[] = [];
    let writeFailed = false;
    for (const { course, event } of courseEvents) {
      try {
        const created = await calendar.createEvent(event);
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
        break;
      }
    }
    writeResults.push({ calendar, createdIds, complete: !writeFailed });
  }

  const completedResults = writeResults.filter((result) => result.complete);
  const completedIds = new Set(
    completedResults.map(({ calendar }) =>
      calendar === newAppCalendar ? APP_LOCAL_CALENDAR_ID : calendar.id,
    ),
  );
  const failedTargets = targetCalendarIds.filter((id) => !completedIds.has(id));
  const count = completedIds.size * courseEvents.length;

  const cleanup: Cleanup = { calendars: [], events: [] };
  const nextExternalEventIds: StoredEventIds = {};
  const externalResults = writeResults.filter(
    (result) => result.calendar !== newAppCalendar,
  );

  for (const result of externalResults) {
    const oldIds = oldExternalEventIds[result.calendar.id] ?? [];
    const remaining = await deleteEventIds(
      result.complete ? oldIds : result.createdIds,
    );
    cleanup.events.push(...remaining);
    nextExternalEventIds[result.calendar.id] = [
      ...(result.complete ? result.createdIds : oldIds),
      ...remaining,
    ];
  }

  const allExternalTargetsComplete =
    requestedIds.size === externalResults.length &&
    externalResults.every((result) => result.complete);
  for (const [calendarId, ids] of Object.entries(oldExternalEventIds)) {
    if (Object.hasOwn(nextExternalEventIds, calendarId)) continue;
    const canDelete =
      !selectedIds.includes(calendarId) &&
      completedResults.length > 0 &&
      (calendarId !== LEGACY_EVENT_IDS_KEY || allExternalTargetsComplete);
    const remainingIds = canDelete ? await deleteEventIds(ids) : ids;
    if (canDelete) cleanup.events.push(...remainingIds);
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
    cleanup.calendars = failedOldCalendarIds;
    setStoredCalendarIds([...failedOldCalendarIds, newAppCalendar.id]);
  } else if (useLocalCalendar) {
    const rollbackFailed =
      newAppCalendar && !(await deleteCalendarSafe(newAppCalendar))
        ? [newAppCalendar.id]
        : [];
    cleanup.calendars = rollbackFailed;
    setStoredCalendarIds([
      ...oldAppCalendarIds,
      ...staleAppCalendarIds,
      ...rollbackFailed,
    ]);
  } else if (
    completedResults.length > 0 &&
    !selectedIds.includes(APP_LOCAL_CALENDAR_ID)
  ) {
    cleanup.calendars = await deleteCalendars(staleAppCalendars);
    setStoredCalendarIds(cleanup.calendars);
  }

  return {
    success: count > 0,
    error: count === 0 ? t("calSync.errWriteFail") : undefined,
    count,
    failed: failedTargets.length * courseEvents.length,
    failedTargets,
    cleanup:
      cleanup.calendars.length || cleanup.events.length ? cleanup : undefined,
  };
}

type EventInput = Parameters<Calendar["createEvent"]>[0];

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
    let event: CalendarEvent;
    try {
      event = await CalendarEvent.get(id);
    } catch (error) {
      if (!isEventNotFoundError(error)) failedIds.push(id);
      continue;
    }
    try {
      await event.delete();
    } catch (error) {
      if (!isEventNotFoundError(error)) failedIds.push(id);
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
  cleanup?: Cleanup,
): Promise<RemoveSyncResult> {
  try {
    const hasPermission = preserveTargets
      ? (await Calendar.getPermissions()).granted
      : await requestCalendarPermission();
    if (!hasPermission) {
      return {
        success: false,
        error: t("calSync.errNoPermission"),
        permissionDenied: true,
      };
    }

    const appCalendars = await findAppCalendars();
    const toDelete = cleanup
      ? appCalendars.filter((calendar) =>
          cleanup.calendars.includes(calendar.id),
        )
      : appCalendars;
    const failedAppCalendarIds = await deleteCalendars(toDelete);
    const retained = cleanup
      ? getStoredCalendarIds().filter((id) => !cleanup.calendars.includes(id))
      : [];
    setStoredCalendarIds([...retained, ...failedAppCalendarIds]);

    const pendingEvents = cleanup && new Set(cleanup.events);
    const remaining: StoredEventIds = {};
    let failed = failedAppCalendarIds.length > 0;
    for (const [calendarId, ids] of Object.entries(getStoredEventIds())) {
      const targets = pendingEvents
        ? ids.filter((id) => pendingEvents.has(id))
        : ids;
      const failedIds = await deleteEventIds(targets);
      if (failedIds.length) failed = true;
      const keep = pendingEvents
        ? ids.filter((id) => !pendingEvents.has(id))
        : [];
      remaining[calendarId] = [...keep, ...failedIds];
    }
    setStoredEventIds(remaining);

    if (failed) return { success: false, error: t("calSync.errCleanup") };
    if (!preserveTargets) {
      useSettingsStore.getState().setSyncedCalendarIds([]);
      setRetry([]);
    }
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
