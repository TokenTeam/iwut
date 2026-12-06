import * as SecureStore from "expo-secure-store";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { zustandStorage } from "@/lib/storage";
import {
  clearCourseImportSession,
  waitForAcademicSession,
} from "@/services/course-import/session-cleanup";
import { useAcademicNotificationStore } from "@/store/academic-notifications";
import { useCourseStore } from "@/store/course";
import { useExamStore } from "@/store/exam";
import { useGradeStore } from "@/store/grade";

interface UserBindStore {
  isBound: boolean;
  studentId: string;
  studentName: string;
  cardId: string;
  college: string;
  eduLevel: string;
  bind: (
    studentId: string,
    studentName: string,
    password: string,
    cardId: string,
    college: string,
    eduLevel: string,
  ) => Promise<void>;
  unbind: () => Promise<void>;
  getCredentials: () => Promise<{
    username: string;
    password: string;
  } | null>;
}

export const useUserBindStore = create<UserBindStore>()(
  persist(
    (set, get) => ({
      isBound: false,
      studentId: "",
      studentName: "",
      cardId: "",
      college: "",
      eduLevel: "",

      bind: async (
        studentId,
        studentName,
        password,
        cardId,
        college,
        eduLevel,
      ) => {
        // 密码写入成功后再标记绑定
        await SecureStore.setItemAsync("zhlgd_password", password);
        if (get().studentId !== studentId) {
          useAcademicNotificationStore.getState().clear();
        }
        set({
          isBound: true,
          studentId,
          studentName,
          cardId,
          college,
          eduLevel,
        });
      },

      unbind: async () => {
        useCourseStore.getState().clearImportOrigin();
        set({
          isBound: false,
          studentId: "",
          studentName: "",
          cardId: "",
          college: "",
          eduLevel: "",
        });
        useGradeStore.getState().clearGrades();
        useExamStore.getState().clearExamData();
        useAcademicNotificationStore.getState().clear();
        void waitForAcademicSession();
        await Promise.all([
          SecureStore.deleteItemAsync("zhlgd_password"),
          clearCourseImportSession(),
        ]);
      },

      getCredentials: async () => {
        const { isBound, studentId } = get();
        if (!isBound || !studentId) return null;
        const password = await SecureStore.getItemAsync("zhlgd_password");
        if (!password) return null;
        return { username: studentId, password };
      },
    }),
    {
      name: "user-bind",
      storage: zustandStorage,
      partialize: (state) => ({
        isBound: state.isBound,
        studentId: state.studentId,
        studentName: state.studentName,
        cardId: state.cardId,
        college: state.college,
        eduLevel: state.eduLevel,
      }),
    },
  ),
);
