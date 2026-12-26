import { create } from "zustand";
import { persist } from "zustand/middleware";

import { zustandStorage } from "@/lib/storage";
import type { AcademicSystem } from "@/services/academic-session";

export type ExamStatus = "upcoming" | "ongoing" | "finished" | "unknown";

export interface Exam {
  id: string;
  courseName: string;
  courseCode: string;
  sequence: string;
  rawStatus: string;
  date: string;
  startTime: string;
  endTime: string;
  startAt: string;
  endAt: string;
  place: string;
  seatNo: string;
  teacher: string;
  description: string;
}

export interface NotArrangedExamCourse {
  id: string;
  courseName: string;
  courseCode: string;
  teacher: string;
}

interface ExamStore {
  importSource: AcademicSystem | null;
  studentId: string;
  term: string;
  exams: Exam[];
  notArranged: NotArrangedExamCourse[];
  importedAt: string;
  setExamData: (data: {
    importSource: AcademicSystem;
    studentId: string;
    term: string;
    exams: Exam[];
    notArranged: NotArrangedExamCourse[];
  }) => void;
  clearExamData: () => void;
}

export const useExamStore = create<ExamStore>()(
  persist(
    (set) => ({
      studentId: "",
      importSource: null,
      term: "",
      exams: [],
      notArranged: [],
      importedAt: "",
      setExamData: ({ importSource, studentId, term, exams, notArranged }) =>
        set((state) => ({
          importSource,
          studentId,
          term,
          exams:
            state.studentId === studentId &&
            state.term === term &&
            JSON.stringify(state.exams) === JSON.stringify(exams)
              ? state.exams
              : exams,
          notArranged,
          importedAt: new Date().toISOString(),
        })),
      clearExamData: () =>
        set({
          studentId: "",
          importSource: null,
          term: "",
          exams: [],
          notArranged: [],
          importedAt: "",
        }),
    }),
    {
      name: "exam",
      storage: zustandStorage,
      version: 1,
      migrate: (persisted) => {
        const previous = persisted as Omit<
          ExamStore,
          "importSource" | "setExamData" | "clearExamData"
        >;
        return {
          ...previous,
          importSource:
            previous.studentId && previous.importedAt
              ? ("bachelor" as const)
              : null,
        };
      },
    },
  ),
);
