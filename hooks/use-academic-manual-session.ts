import { useEffect, useState } from "react";

import { waitForAcademicSession } from "@/services/course-import/session-cleanup";

export function useAcademicManualSession() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    void waitForAcademicSession().then(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  return ready;
}
