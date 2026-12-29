import { router } from "expo-router";
import { useEffect } from "react";

import { useCourseStore } from "@/store/course";
import { useOnboardingStore } from "@/store/onboarding";
import { useUserBindStore } from "@/store/user-bind";

export function useOnboardingRedirect(firstSegment: string | undefined) {
  const completed = useOnboardingStore((s) => s.completed);
  const complete = useOnboardingStore((s) => s.complete);
  const isBound = useUserBindStore((s) => s.isBound);
  const hasCourses = useCourseStore((s) => s.courses.length > 0);
  const needsOnboarding = !completed && !isBound && !hasCourses;

  useEffect(() => {
    if (firstSegment === "onboarding") {
      if (completed) router.replace("/");
      return;
    }
    if (completed || firstSegment === "browser" || firstSegment === "(pages)") {
      return;
    }
    if (needsOnboarding) router.replace("/onboarding");
    else complete();
  }, [firstSegment, completed, needsOnboarding, complete]);

  return needsOnboarding;
}
