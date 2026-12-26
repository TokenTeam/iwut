import type { AcademicSystem } from "@/services/academic-session";
import { isValidCourseTimeRange } from "@/services/course-time";
import type { Exam, NotArrangedExamCourse } from "@/store/exam";

export interface ExamImportResult {
  term: string;
  exams: Exam[];
  notArranged: NotArrangedExamCourse[];
}

type RawExamRow = Record<string, unknown>;

function clean(value: unknown): string {
  const text = value == null ? "" : String(value).trim();
  if (!text || text === "null" || text === "-") return "";
  return text;
}

function normalizeExamClock(value: string): string {
  return value.replace(/^(\d):/, "0$1:");
}

const EMPTY_EXAM_TIME = {
  date: "",
  startTime: "",
  endTime: "",
  startAt: "",
  endAt: "",
};

function parseExamTime(
  value: unknown,
  source: AcademicSystem,
): Pick<Exam, "date" | "startTime" | "endTime" | "startAt" | "endAt"> {
  const text = clean(value);
  const match =
    /^(\d{4})年(\d{1,2})月(\d{1,2})日\s+(\d{1,2}:\d{2})-(\d{1,2}:\d{2})/.exec(
      text,
    ) ??
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:\[[^\]]+\])?\s+(\d{1,2}:\d{2})-(\d{1,2}:\d{2})/.exec(
      text,
    );
  if (!match) return EMPTY_EXAM_TIME;

  const year = match[1];
  const month = match[2].padStart(2, "0");
  const day = match[3].padStart(2, "0");
  const startTime = normalizeExamClock(match[4]);
  const endTime = normalizeExamClock(match[5]);
  const date = `${year}-${month}-${day}`;
  if (source === "master") {
    const dayUtc = new Date(`${date}T00:00:00Z`);
    if (
      match[0] !== text ||
      !Number.isFinite(dayUtc.getTime()) ||
      dayUtc.toISOString().slice(0, 10) !== date ||
      !isValidCourseTimeRange(startTime, endTime)
    )
      return EMPTY_EXAM_TIME;
  }
  return {
    date,
    startTime,
    endTime,
    startAt: `${date}T${startTime}:00+08:00`,
    endAt: `${date}T${endTime}:00+08:00`,
  };
}

function normalizeBachelorExam(row: RawExamRow, index: number): Exam {
  const courseCode = clean(row.KCH);
  const courseName = clean(row.KCM);
  const sequence = clean(row.KXH);
  return {
    id: [courseCode, sequence, courseName, String(index)]
      .filter(Boolean)
      .join("-"),
    courseCode,
    courseName,
    sequence,
    rawStatus: clean(row.KSZT),
    ...parseExamTime(row.KSSJMS, "bachelor"),
    place: clean(row.JASMC),
    seatNo: clean(row.ZWH),
    teacher: clean(row.SKJS),
    description: clean(row.KSSM),
  };
}

function normalizeMasterExam(row: RawExamRow, index: number): Exam {
  const courseCode = clean(row.CourseID);
  const courseName = clean(row.CourseName);
  return {
    id: [courseCode, courseName, String(index)].filter(Boolean).join("-"),
    courseCode,
    courseName,
    sequence: "",
    rawStatus: "",
    ...parseExamTime(row.ExamTime, "master"),
    place: clean(row.ClassRoomName) || clean(row.BuildingName),
    seatNo: "",
    teacher: clean(row.TeacherName),
    description: clean(row.Comment),
  };
}

function normalizeNotArranged(
  row: RawExamRow,
  index: number,
): NotArrangedExamCourse {
  const courseCode = clean(row.KCH);
  const courseName = clean(row.KCM);
  return {
    id: [courseCode, courseName, String(index)].filter(Boolean).join("-"),
    courseName,
    courseCode,
    teacher: clean(row.SKJS),
  };
}

function isRow(value: unknown): value is RawExamRow {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBachelorRow(row: unknown): row is RawExamRow {
  return isRow(row) && !!(clean(row.KCH) || clean(row.KCM));
}

type ParsedExams = Pick<ExamImportResult, "exams" | "notArranged">;

export function parseMasterExams(rows: unknown[]): ParsedExams | null {
  if (!rows.every(isRow)) return null;
  const exams = rows.map(normalizeMasterExam);
  if (
    exams.some(
      (exam) => !exam.startAt || (!exam.courseCode && !exam.courseName),
    )
  )
    return null;
  return { exams: exams.sort(compareExamTime), notArranged: [] };
}

export function parseBachelorExams(
  arranged: unknown[],
  notArranged: unknown,
): ParsedExams | null {
  if (
    !arranged.every(isBachelorRow) ||
    !Array.isArray(notArranged) ||
    !notArranged.every(isBachelorRow)
  )
    return null;
  return {
    exams: arranged.map(normalizeBachelorExam).sort(compareExamTime),
    notArranged: notArranged.map(normalizeNotArranged),
  };
}

function compareExamTime(a: Exam, b: Exam) {
  const aTime = Date.parse(a.startAt);
  const bTime = Date.parse(b.startAt);
  if (Number.isNaN(aTime)) return Number.isNaN(bTime) ? 0 : 1;
  return Number.isNaN(bTime) ? -1 : aTime - bTime;
}
