import { create } from "zustand";
import { persist } from "zustand/middleware";

import { zustandStorage } from "@/lib/storage";

export interface Grade {
  id: string;
  term: string;
  courseName: string;
  courseCode: string;
  courseNature: string;
  totalScore: string;
  credits: string;
  retakeLabel: string;
}

function compareGrades(a: Grade, b: Grade): number {
  return (
    b.term.localeCompare(a.term) ||
    a.courseCode.localeCompare(b.courseCode) ||
    a.courseName.localeCompare(b.courseName)
  );
}

function prepareGrades(grades: Grade[]): Grade[] {
  const byId = new Map(grades.map((grade) => [grade.id, grade]));
  return Array.from(byId.values()).sort(compareGrades);
}

interface GradeStore {
  studentId: string;
  grades: Grade[];
  syncedAt: string;
  replaceGrades: (studentId: string, grades: Grade[]) => void;
  clearGrades: () => void;
}

export const useGradeStore = create<GradeStore>()(
  persist(
    (set) => ({
      studentId: "",
      grades: [],
      syncedAt: "",
      replaceGrades: (studentId, grades) =>
        set({
          studentId,
          grades: prepareGrades(grades),
          syncedAt: new Date().toISOString(),
        }),
      clearGrades: () => set({ studentId: "", grades: [], syncedAt: "" }),
    }),
    {
      name: "grade",
      storage: zustandStorage,
    },
  ),
);
