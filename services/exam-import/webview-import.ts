import {
  type AcademicSystem,
  MASTER_LOGIN_URL,
  MASTER_MAIN_PREFIX,
  withBachelorSession,
} from "@/services/academic-session";

import {
  buildBachelorExamFetchScript,
  EXAM_APP_PREFIX,
  EXAM_LOGIN_URL,
} from "./bachelor-import";
import { buildMasterExamFetchScript } from "./master-import";
import {
  type ExamImportResult,
  parseBachelorExams,
  parseMasterExams,
} from "./parser";

export const EXAM_QUERY_TIMEOUT_MS = 45000;

export interface ExamFetchMessages {
  fetchUserFailed: string;
  importTimeout: string;
}

export function getExamImportPage(source: AcademicSystem) {
  return source === "master"
    ? { loginUrl: MASTER_LOGIN_URL, homePrefix: MASTER_MAIN_PREFIX }
    : { loginUrl: EXAM_LOGIN_URL, homePrefix: EXAM_APP_PREFIX };
}

export function buildExamFetchScript(
  source: AcademicSystem,
  studentId: string,
  messages: ExamFetchMessages,
) {
  if (source === "master")
    return buildMasterExamFetchScript(studentId, messages);
  return withBachelorSession(
    buildBachelorExamFetchScript(messages),
    studentId,
    messages.fetchUserFailed,
    "exam",
  );
}

export function normalizeExamImportMessage(
  source: AcademicSystem,
  message: unknown,
): ExamImportResult | null {
  if (
    typeof message !== "object" ||
    !message ||
    !("type" in message) ||
    message.type !== "examRows" ||
    !("term" in message) ||
    typeof message.term !== "string" ||
    !message.term.trim() ||
    !("arranged" in message) ||
    !Array.isArray(message.arranged)
  )
    return null;
  const result =
    source === "master"
      ? parseMasterExams(message.arranged)
      : parseBachelorExams(
          message.arranged,
          "notArranged" in message ? message.notArranged : undefined,
        );
  return result ? { term: message.term.trim(), ...result } : null;
}
