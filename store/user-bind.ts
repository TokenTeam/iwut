import * as SecureStore from "expo-secure-store";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { ExamSource } from "@/lib/exam-account";
import { zustandStorage } from "@/lib/storage";
import {
  clearCourseImportSession,
  waitForAcademicSession,
} from "@/services/course-import/session-cleanup";
import { useAcademicNotificationStore } from "@/store/academic-notifications";
import { useCourseStore } from "@/store/course";
import { useExamStore } from "@/store/exam";
import { useGradeStore } from "@/store/grade";

export interface StudentProfile {
  studentId: string;
  studentName: string;
  cardId: string;
  college: string;
  eduLevel: string;
}

interface UserBindStore extends StudentProfile {
  verifiedExamSource: ExamSource | null;
  isBound: boolean;
  username: string;
  bind: (
    username: string,
    password: string,
    profile: StudentProfile,
  ) => Promise<void>;
  verifyStudentId: (username: string, profile: StudentProfile) => boolean;
  unbind: () => Promise<void>;
  getCredentials: () => Promise<{
    username: string;
    password: string;
  } | null>;
}

export function needsProfileSync(user: UserBindStore) {
  return user.isBound && !user.username;
}

export function hasSyncedProfile(user: UserBindStore) {
  return user.isBound && !!user.username && !!user.studentId;
}

export const useUserBindStore = create<UserBindStore>()(
  persist(
    (set, get) => ({
      isBound: false,
      verifiedExamSource: null,
      username: "",
      studentId: "",
      studentName: "",
      cardId: "",
      college: "",
      eduLevel: "",

      bind: async (username, password, profile) => {
        // 密码写入成功后再标记绑定
        await SecureStore.setItemAsync("zhlgd_password", password);
        if (get().studentId !== profile.studentId) {
          useAcademicNotificationStore.getState().clear();
        }
        set({ isBound: true, username, ...profile, verifiedExamSource: null });
      },

      verifyStudentId: (username, { studentId, studentName, cardId }) => {
        const user = get();
        if (
          !needsProfileSync(user) ||
          user.studentId !== username ||
          studentName !== user.studentName ||
          (user.cardId && cardId !== user.cardId)
        )
          return false;
        const { importOrigin } = useCourseStore.getState();
        if (studentId !== username && importOrigin?.studentId === username) {
          useCourseStore.setState({
            importOrigin: { ...importOrigin, studentId },
          });
        }
        set({ username, studentId });
        return true;
      },

      unbind: async () => {
        useCourseStore.getState().clearImportOrigin();
        set({
          isBound: false,
          verifiedExamSource: null,
          username: "",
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
        const { isBound, username, studentId } = get();
        if (!isBound || !studentId) return null;
        const password = await SecureStore.getItemAsync("zhlgd_password");
        if (!password) return null;
        // v0.3.36 以前版本把登录账号保存在 studentId，此处需要兼容旧版
        return { username: username || studentId, password };
      },
    }),
    {
      name: "user-bind",
      storage: zustandStorage,
      partialize: (state) => ({
        isBound: state.isBound,
        verifiedExamSource: state.verifiedExamSource,
        username: state.username,
        studentId: state.studentId,
        studentName: state.studentName,
        cardId: state.cardId,
        college: state.college,
        eduLevel: state.eduLevel,
      }),
    },
  ),
);
