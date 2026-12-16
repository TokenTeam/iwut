import { useEffect, useState } from "react";

import {
  clearCourseImportSession,
  waitForAcademicSession,
} from "@/services/course-import/session-cleanup";

export function useAcademicManualSession({ clearCookies = false } = {}) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    void waitForAcademicSession().then(async () => {
      if (active && clearCookies) await clearCourseImportSession();
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
  }, [clearCookies]);

  return ready;
}
