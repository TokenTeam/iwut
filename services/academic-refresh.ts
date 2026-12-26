import { isBachelorAccount } from "@/lib/bachelor-account";
import { getExamSource, type ExamSource } from "@/lib/exam-account";
import { getShanghaiDateIndex } from "@/lib/date";
import { t } from "@/lib/i18n";
import { logger } from "@/lib/logger";
import {
  getExamNotifications,
  getNewGradeNotifications,
  type AcademicNotification,
} from "@/services/academic-notifications";
import { withBachelorSession } from "@/services/academic-session";
import { getCourseNotifications } from "@/services/course-change-notifications";
import {
  canApplyAutoRefresh,
  canAutoRefreshCourses,
  type CourseImportOrigin,
} from "@/services/course-import/auto-refresh";
import {
  buildCourseFetchScript,
  getCourseImportPage,
  normalizeCourseImportMessage,
} from "@/services/course-import/webview-import";
import {
  EXAM_QUERY_TIMEOUT_MS,
  isExamRowsMessage,
  normalizeExamRowsMessage,
} from "@/services/exam-import";
import { buildExamScript, getExamPage } from "@/services/exam-webview";
import {
  buildGradeFetchScript,
  GRADE_APP_PREFIX,
  GRADE_LOGIN_URL,
  GRADE_QUERY_TIMEOUT_MS,
  isGradeRowsMessage,
  normalizeGradeRowsMessage,
} from "@/services/grade-import";
import { showAcademicLocalNotifications } from "@/services/notifications/academic";
import { useAcademicNotificationStore } from "@/store/academic-notifications";
import { useCourseStore, type Course } from "@/store/course";
import { useExamStore } from "@/store/exam";
import { useGradeStore } from "@/store/grade";
import { useSettingsStore } from "@/store/settings";
import { hasSyncedProfile, useUserBindStore } from "@/store/user-bind";

const log = logger.extend("AcademicAutoRefresh");
const COURSE_QUERY_TIMEOUT_MS = 45000;

export type RefreshTask = {
  loginUrl: string;
  homePrefix: string;
  queryTimeoutMs: number;
} & (
  | {
      type: "course";
      origin: CourseImportOrigin;
      courses: Course[];
      termStart: string;
    }
  | {
      type: "exam";
      source: ExamSource;
      snapshot: ReturnType<typeof useExamStore.getState>;
    }
  | { type: "grade"; snapshot: ReturnType<typeof useGradeStore.getState> }
);

export interface AcademicRefreshRun {
  studentId: string;
  tasks: RefreshTask[];
}

function needsRefresh(
  owner: string,
  syncedAt: string,
  studentId: string,
  now: number,
) {
  const lastSuccessAt = Date.parse(syncedAt);
  return (
    owner !== studentId ||
    !Number.isFinite(lastSuccessAt) ||
    getShanghaiDateIndex(lastSuccessAt) !== getShanghaiDateIndex(now)
  );
}

export function getAcademicRefreshRun(
  now = Date.now(),
): AcademicRefreshRun | null {
  const user = useUserBindStore.getState();
  const enabled = useSettingsStore.getState().autoRefreshCourses;
  const {
    courses,
    termStart,
    importOrigin,
    lastAutoRefreshSuccessAt,
    manualImportActive,
  } = useCourseStore.getState();
  if (!enabled || !hasSyncedProfile(user) || manualImportActive) return null;

  const tasks: RefreshTask[] = [];
  if (
    termStart &&
    importOrigin &&
    canAutoRefreshCourses({
      enabled,
      isBound: user.isBound,
      studentId: user.studentId,
      origin: importOrigin,
      lastSuccessAt: lastAutoRefreshSuccessAt,
      now,
    })
  ) {
    tasks.push({
      type: "course",
      ...getCourseImportPage(importOrigin.type),
      queryTimeoutMs: COURSE_QUERY_TIMEOUT_MS,
      origin: importOrigin,
      courses,
      termStart,
    });
  }

  const source = getExamSource(user);
  if (source) {
    const exam = useExamStore.getState();
    if (needsRefresh(exam.studentId, exam.importedAt, user.studentId, now)) {
      tasks.push({
        type: "exam",
        source,
        ...getExamPage(source),
        queryTimeoutMs: EXAM_QUERY_TIMEOUT_MS,
        snapshot: exam,
      });
    }
  }
  if (isBachelorAccount(user)) {
    const grade = useGradeStore.getState();
    if (needsRefresh(grade.studentId, grade.syncedAt, user.studentId, now)) {
      tasks.push({
        type: "grade",
        loginUrl: GRADE_LOGIN_URL,
        homePrefix: GRADE_APP_PREFIX,
        queryTimeoutMs: GRADE_QUERY_TIMEOUT_MS,
        snapshot: grade,
      });
    }
  }

  return tasks.length > 0 ? { studentId: user.studentId, tasks } : null;
}

export function buildAcademicRefreshScript(
  task: RefreshTask,
  studentId: string,
) {
  if (task.type === "course") {
    return buildCourseFetchScript(
      task.origin.type,
      {
        fetchUserFailed: t("course.fetchUserFailed"),
        noTermData: t("course.noTermData"),
      },
      studentId,
    );
  }

  if (task.type === "exam") {
    return buildExamScript(task.source, studentId, {
      fetchUserFailed: t("exam.fetchUserFailed"),
      importTimeout: t("exam.importTimeout"),
    });
  }
  const script = buildGradeFetchScript({
    fetchFailed: t("grade.fetchFailed"),
    queryTimeout: t("grade.queryTimeout"),
  });
  return withBachelorSession(
    script,
    studentId,
    t("course.fetchUserFailed"),
    task.type,
  );
}

export function applyAcademicRefreshResult(
  task: RefreshTask,
  studentId: string,
  message: unknown,
) {
  const user = useUserBindStore.getState();
  if (
    !useSettingsStore.getState().autoRefreshCourses ||
    useCourseStore.getState().manualImportActive ||
    !hasSyncedProfile(user) ||
    user.studentId !== studentId
  )
    return false;

  if (task.type === "course") {
    const result = normalizeCourseImportMessage(task.origin.type, message);
    const store = useCourseStore.getState();
    if (
      !result ||
      store.importOrigin !== task.origin ||
      !canApplyAutoRefresh({
        previousCourses: task.courses,
        currentCourses: store.courses,
        previousTermStart: task.termStart,
        currentTermStart: store.termStart,
        incomingTermStart: result.termStart,
        incomingCourses: result.courses,
      })
    )
      return false;
    store.applyImportedCourses(result.courses, result.termStart, task.origin);
    const now = Date.now();
    useCourseStore.setState({ lastAutoRefreshSuccessAt: now });
    publishNotifications(studentId, "course", () =>
      getCourseNotifications(
        store.courses,
        useCourseStore.getState().courses,
        result.termStart,
        now,
      ),
    );
    return true;
  }

  const source = getExamSource(user);
  if (task.type === "exam") {
    if (source !== task.source) return false;
    const result = isExamRowsMessage(message)
      ? normalizeExamRowsMessage(message, task.source)
      : null;
    const store = useExamStore.getState();
    if (!result || store !== task.snapshot) return false;
    store.setExamData({ ...result, studentId });
    if (
      store.studentId === studentId &&
      store.term &&
      Number.isFinite(Date.parse(store.importedAt))
    ) {
      publishNotifications(studentId, "exam", () =>
        getExamNotifications(store, result, Date.now()),
      );
    }
    return true;
  }

  if (!isBachelorAccount(user)) return false;
  const grades = isGradeRowsMessage(message)
    ? normalizeGradeRowsMessage(message)
    : null;
  const store = useGradeStore.getState();
  if (!grades || store !== task.snapshot) return false;
  store.replaceGrades(studentId, grades);
  if (
    store.studentId === studentId &&
    Number.isFinite(Date.parse(store.syncedAt))
  ) {
    publishNotifications(studentId, "grade", () =>
      getNewGradeNotifications(store.grades, grades, Date.now()),
    );
  }
  return true;
}

function publishNotifications(
  studentId: string,
  type: RefreshTask["type"],
  getNotifications: () => AcademicNotification[],
) {
  try {
    const added = useAcademicNotificationStore
      .getState()
      .publish(studentId, getNotifications());
    if (added.length > 0) {
      void showAcademicLocalNotifications(studentId, added).catch(() => {
        log.warn("local-notification-failed", { type });
      });
    }
  } catch {
    log.warn("notification-failed", { type });
  }
}
