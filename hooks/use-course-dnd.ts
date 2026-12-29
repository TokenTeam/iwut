import { useEffect } from "react";
import { AppState, Platform } from "react-native";

import { reportError } from "@/lib/report";
import { syncCourseDnd } from "@/services/course-dnd";
import { useCourseStore } from "@/store/course";
import { useSettingsStore } from "@/store/settings";

export function useCourseDnd() {
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const sync = () => {
      void syncCourseDnd().catch((error) =>
        reportError(error, { module: "course-dnd", action: "sync" }),
      );
    };
    sync();
    const unsubscribeCourse = useCourseStore.subscribe((state, previous) => {
      if (
        state.courses !== previous.courses ||
        state.termStart !== previous.termStart
      )
        sync();
    });
    const unsubscribeSettings = useSettingsStore.subscribe(
      (state, previous) => {
        if (
          state.courseDnd !== previous.courseDnd ||
          state.language !== previous.language
        )
          sync();
      },
    );
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") sync();
    });
    return () => {
      unsubscribeCourse();
      unsubscribeSettings();
      subscription.remove();
    };
  }, []);
}
