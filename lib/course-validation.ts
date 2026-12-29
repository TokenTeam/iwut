import { MAX_SECTION, MAX_WEEK } from "@/lib/course-weeks";
import type { Course } from "@/store/course";

function isInt(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

function isTime(value: unknown): boolean {
  return (
    value === undefined ||
    (typeof value === "string" && /^([01]?\d|2[0-3]):[0-5]\d$/.test(value))
  );
}

export function isCourse(value: unknown): value is Course {
  if (typeof value !== "object" || value === null) return false;
  const c = value as Record<string, unknown>;
  return (
    typeof c.name === "string" &&
    c.name.trim().length > 0 &&
    typeof c.room === "string" &&
    typeof c.teacher === "string" &&
    isInt(c.day, 1, 7) &&
    isInt(c.weekStart, 1, MAX_WEEK) &&
    isInt(c.weekEnd, c.weekStart, MAX_WEEK) &&
    isInt(c.sectionStart, 1, MAX_SECTION) &&
    isInt(c.sectionEnd, c.sectionStart, MAX_SECTION) &&
    (c.note === undefined || typeof c.note === "string") &&
    (c.seat === undefined ||
      (typeof c.seat === "number" && Number.isFinite(c.seat))) &&
    isTime(c.startTime) &&
    isTime(c.endTime) &&
    (c.source === undefined ||
      c.source === "imported" ||
      c.source === "manual" ||
      c.source === "lab")
  );
}

export function isTermStart(value: unknown): value is string {
  if (value === "") return true;
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (!match) return false;
  const [, year, month, day] = match.map(Number);
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}
