import { MAX_WEEK } from "@/lib/course-weeks";
import { getTermClassTimeMs } from "@/lib/date";
import type { AcademicNotification } from "@/services/academic-notifications";
import { SECTION_TIMES } from "@/services/course-time";
import type { Course } from "@/store/course";

export type CourseMeeting = Pick<
  Course,
  | "day"
  | "sectionStart"
  | "sectionEnd"
  | "startTime"
  | "endTime"
  | "room"
  | "teacher"
>;

export interface CourseChange {
  previous?: CourseMeeting;
  current?: CourseMeeting;
  previousWeeks: number[];
  currentWeeks: number[];
}

interface Occurrence {
  week: number;
  meeting: CourseMeeting;
  slot: string;
}

function upcomingByCourse(
  courses: readonly Course[],
  termStart: string,
  now: number,
) {
  const byCourse = new Map<string, Map<string, Occurrence>>();
  for (const course of courses) {
    if (course.source === "manual" || course.source === "lab") continue;
    const { day, sectionStart, sectionEnd, room, teacher } = course;
    const startTime = course.startTime?.padStart(5, "0");
    const endTime = course.endTime?.padStart(5, "0");
    const clock = startTime || SECTION_TIMES[sectionStart]?.[0];
    if (!clock) continue;
    const meeting = {
      day,
      sectionStart,
      sectionEnd,
      startTime,
      endTime,
      room,
      teacher,
    };
    const slot = JSON.stringify([
      day,
      sectionStart,
      sectionEnd,
      startTime,
      endTime,
    ]);
    for (
      let week = Math.max(1, course.weekStart);
      week <= Math.min(course.weekEnd, MAX_WEEK);
      week++
    ) {
      const startsAt = getTermClassTimeMs(termStart, week, day, clock);
      if (startsAt === null || startsAt <= now) continue;
      let occurrences = byCourse.get(course.name);
      if (!occurrences) {
        occurrences = new Map();
        byCourse.set(course.name, occurrences);
      }
      occurrences.set(JSON.stringify([week, meeting]), { week, meeting, slot });
    }
  }
  return byCourse;
}

function matchUnique(
  previous: Set<Occurrence>,
  current: Set<Occurrence>,
  matches: (from: Occurrence, to: Occurrence) => boolean,
  addChange: (from: Occurrence, to: Occurrence) => void,
) {
  for (const from of previous) {
    const candidates = [...current].filter((to) => matches(from, to));
    if (candidates.length !== 1) continue;
    const [to] = candidates;
    if ([...previous].filter((other) => matches(other, to)).length !== 1)
      continue;
    previous.delete(from);
    current.delete(to);
    addChange(from, to);
  }
}

export function getCourseNotifications(
  previous: readonly Course[],
  current: readonly Course[],
  termStart: string,
  now: number,
): AcademicNotification[] {
  const before = upcomingByCourse(previous, termStart, now);
  const after = upcomingByCourse(current, termStart, now);
  const notifications: AcademicNotification[] = [];
  const startAt = new Date(now).toISOString();
  for (const course of new Set([...before.keys(), ...after.keys()])) {
    const oldOccurrences = before.get(course) ?? new Map<string, Occurrence>();
    const newOccurrences = after.get(course) ?? new Map<string, Occurrence>();
    const removed = new Set<Occurrence>();
    for (const [key, occurrence] of oldOccurrences) {
      if (!newOccurrences.delete(key)) removed.add(occurrence);
    }
    const added = new Set(newOccurrences.values());
    const changes = new Map<string, CourseChange>();
    const addChange = (from?: Occurrence, to?: Occurrence) => {
      const key = JSON.stringify([from?.meeting, to?.meeting]);
      let change = changes.get(key);
      if (!change) {
        change = {
          previous: from?.meeting,
          current: to?.meeting,
          previousWeeks: [],
          currentWeeks: [],
        };
        changes.set(key, change);
      }
      if (from) change.previousWeeks.push(from.week);
      if (to) change.currentWeeks.push(to.week);
    };

    matchUnique(
      removed,
      added,
      (from, to) => from.week === to.week && from.slot === to.slot,
      addChange,
    );
    matchUnique(removed, added, (from, to) => from.week === to.week, addChange);
    matchUnique(
      removed,
      added,
      (from, to) =>
        from.slot === to.slot &&
        from.meeting.room === to.meeting.room &&
        from.meeting.teacher === to.meeting.teacher,
      addChange,
    );
    for (const from of removed) addChange(from);
    for (const to of added) addChange(undefined, to);

    if (changes.size) {
      notifications.push({
        id: `academic:course:${JSON.stringify([termStart, now, course])}`,
        kind: "course",
        course,
        startAt,
        changes: [...changes.values()],
      });
    }
  }
  return notifications;
}
