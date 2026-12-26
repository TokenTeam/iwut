import { getExamSource, type ExamSource } from "@/lib/exam-account";
import type { ExamImportResult } from "@/services/exam-import";
import { useExamStore } from "@/store/exam";
import { hasSyncedProfile, useUserBindStore } from "@/store/user-bind";

export function createManualExamImport(studentId: string, source: ExamSource) {
  const user = useUserBindStore.getState();
  const previous = useExamStore.getState();
  const switching = getExamSource(user) !== source;

  return (result: ExamImportResult, confirmed = false) => {
    // 等待网络或用户确认时，账号重新绑定、另一笔导入完成都会使这次结果失效。
    if (
      user !== useUserBindStore.getState() ||
      previous !== useExamStore.getState() ||
      !hasSyncedProfile(user) ||
      user.studentId !== studentId
    )
      return "stale";

    if (
      switching &&
      !confirmed &&
      previous.studentId === studentId &&
      !result.exams.length &&
      (previous.exams.length ||
        (previous.notArranged.length && !result.notArranged.length))
    )
      return "confirm";

    if (switching) useUserBindStore.setState({ verifiedExamSource: source });
    previous.setExamData({ ...result, studentId });
    return "saved";
  };
}
