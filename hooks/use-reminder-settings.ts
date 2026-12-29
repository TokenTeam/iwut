import { useRef, useState } from "react";
import Toast from "react-native-toast-message";

import { useT } from "@/lib/i18n";
import { reportError } from "@/lib/report";
import {
  getCourseNotificationPermissionIssue,
  type ReminderChange,
  updateReminderSettings,
} from "@/services/course-notification";

export function useReminderSettings(
  onPermissionIssue: (issue: "notification" | "exact-alarm") => void,
) {
  const t = useT();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const showError = (text1: string) =>
    Toast.show({ type: "error", text1, position: "bottom" });

  const update = async (change: ReminderChange) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      if (
        ("courseReminder" in change && change.courseReminder) ||
        ("examReminder" in change && change.examReminder)
      ) {
        const issue = await getCourseNotificationPermissionIssue();
        if (issue) {
          return onPermissionIssue(issue);
        }
      }
      const result = await updateReminderSettings(change);
      if (result === "restoreFailed") showError(t("notif.restoreFailed"));
      if (result === "backgroundFailed") showError(t("notif.backgroundFailed"));
    } catch (error) {
      reportError(error, { module: "course-notification", action: "settings" });
      showError(t("notif.scheduleFailed"));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  return { busy, update };
}
