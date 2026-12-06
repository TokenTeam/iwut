import type { Translator } from "@/lib/i18n";
import type { AppNotification } from "@/lib/notifications";
import type { ExamImportResult } from "@/services/exam-import";
import type { Exam } from "@/store/exam";
import type { Grade } from "@/store/grade";

type ExamArrangement = Pick<
  Exam,
  "date" | "startTime" | "endTime" | "place" | "seatNo"
>;

type AcademicUpdate =
  | { kind: "grade"; course: string }
  | { kind: "examScheduled"; course: string; arrangement: ExamArrangement }
  | {
      kind: "examChanged";
      course: string;
      previous: ExamArrangement;
      arrangement: ExamArrangement;
    }
  | { kind: "examWithdrawn"; course: string; arrangement: ExamArrangement };

export type AcademicNotification = AcademicUpdate & {
  id: string;
  startAt: string;
};

function hasGrade(grade: Grade) {
  const score = grade.totalScore.trim();
  return (
    score.length > 0 &&
    !/^(?:[-—–]+|N\/A|(?:成绩)?(?:暂未|未|待)(?:发布|公布|公示|录入|评定|同步|上报))$/i.test(
      score,
    )
  );
}

export function getNewGradeNotifications(
  previous: readonly Grade[],
  grades: readonly Grade[],
  now: number,
): AcademicNotification[] {
  const known = new Set(previous.filter(hasGrade).map(({ id }) => id));
  const current = new Map(grades.map((grade) => [grade.id, grade]));
  const startAt = new Date(now).toISOString();
  return [...current.values()]
    .filter((grade) => hasGrade(grade) && !known.has(grade.id))
    .map((grade) => ({
      id: `academic:grade:${grade.id}`,
      startAt,
      kind: "grade",
      course: grade.courseName || grade.courseCode,
    }));
}

function getExamIdentity(exam: Exam) {
  return JSON.stringify([exam.courseCode || exam.courseName, exam.sequence]);
}

function getArrangement(exam: Exam): ExamArrangement {
  const { date, startTime, endTime, place, seatNo } = exam;
  return { date, startTime, endTime, place, seatNo };
}

function hasExamTime(exam: Exam) {
  const start = Date.parse(exam.startAt);
  const end = Date.parse(exam.endAt);
  return Number.isFinite(start) && end > start;
}

function groupScheduledExams(exams: readonly Exam[]) {
  const byCourse = new Map<string, Exam[]>();
  for (const exam of exams) {
    if (!hasExamTime(exam)) continue;
    const key = getExamIdentity(exam);
    const group = byCourse.get(key);
    if (group) group.push(exam);
    else byCourse.set(key, [exam]);
  }
  return byCourse;
}

function sameArrangement(a: Exam, b: Exam) {
  return (
    a.startAt === b.startAt &&
    a.endAt === b.endAt &&
    a.place === b.place &&
    a.seatNo === b.seatNo
  );
}

export function getExamNotifications(
  previous: Pick<ExamImportResult, "term" | "exams"> & { importedAt: string },
  incoming: ExamImportResult,
  now: number,
): AcademicNotification[] {
  const sameTerm = previous.term === incoming.term;
  const oldGroups = groupScheduledExams(sameTerm ? previous.exams : []);
  const newGroups = groupScheduledExams(incoming.exams);
  const keys = new Set([...oldGroups.keys(), ...newGroups.keys()]);
  const startAt = new Date(now).toISOString();
  const notifications: AcademicNotification[] = [];

  for (const key of keys) {
    const unmatchedOld = [...(oldGroups.get(key) ?? [])];
    const unmatchedNew = (newGroups.get(key) ?? []).filter((exam) => {
      const match = unmatchedOld.findIndex((old) => sameArrangement(old, exam));
      if (match === -1) return true;
      unmatchedOld.splice(match, 1);
      return false;
    });

    for (const [index, exam] of unmatchedNew.entries()) {
      const old = unmatchedOld[index];
      if (
        Math.max(Date.parse(exam.endAt), old ? Date.parse(old.endAt) : 0) <= now
      )
        continue;
      const course = exam.courseName || exam.courseCode;
      const arrangement = getArrangement(exam);
      const id = `academic:exam:${JSON.stringify([
        incoming.term,
        previous.importedAt,
        key,
        index,
        arrangement,
      ])}`;
      notifications.push(
        old
          ? {
              id,
              startAt,
              kind: "examChanged",
              course,
              previous: getArrangement(old),
              arrangement,
            }
          : { id, startAt, kind: "examScheduled", course, arrangement },
      );
    }

    for (const [index, exam] of unmatchedOld
      .slice(unmatchedNew.length)
      .entries()) {
      if (Date.parse(exam.endAt) <= now) continue;
      const arrangement = getArrangement(exam);
      notifications.push({
        id: `academic:exam-withdrawn:${JSON.stringify([
          incoming.term,
          previous.importedAt,
          key,
          index,
          arrangement,
        ])}`,
        startAt,
        kind: "examWithdrawn",
        course: exam.courseName || exam.courseCode,
        arrangement,
      });
    }
  }
  return notifications;
}

function formatExamTime({ date, startTime, endTime }: ExamArrangement) {
  return `${date} ${startTime}–${endTime}`;
}

export function formatAcademicNotification(
  notification: AcademicNotification,
  t: Translator,
): AppNotification {
  const { id, startAt, course } = notification;

  if (notification.kind === "grade") {
    return {
      id,
      startAt,
      title: t("notifications.newGrade"),
      body: course,
      url: "/grade",
    };
  }

  const { arrangement } = notification;
  const time = formatExamTime(arrangement);
  const details = [course];
  const { place, seatNo } = arrangement;

  if (notification.kind === "examChanged") {
    const { previous } = notification;
    const previousTime = formatExamTime(previous);
    if (previousTime !== time) {
      details.push(
        t("notifications.examTimeChanged", { from: previousTime, to: time }),
      );
    }
    if (previous.place !== place) {
      details.push(
        t("notifications.examPlaceChanged", {
          from: previous.place || t("exam.noPlace"),
          to: place || t("exam.noPlace"),
        }),
      );
    }
    if (previous.seatNo !== seatNo) {
      details.push(
        t("notifications.examSeatChanged", {
          from: previous.seatNo || t("exam.seatPending"),
          to: seatNo || t("exam.seatPending"),
        }),
      );
    }
  } else if (notification.kind === "examWithdrawn") {
    details.push(
      t("notifications.examTimeChanged", {
        from: time,
        to: t("exam.tabNotArranged"),
      }),
    );
  } else {
    details.push(time);
    if (place) details.push(place);
    if (seatNo) details.push(`${t("exam.seatNo")} ${seatNo}`);
  }

  return {
    id,
    startAt,
    title: t(
      notification.kind === "examScheduled"
        ? "notifications.examScheduled"
        : "notifications.examChanged",
    ),
    body: details.join("\n"),
    url: "/exam",
  };
}
