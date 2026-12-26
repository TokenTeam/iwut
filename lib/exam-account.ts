import { isBachelorAccount } from "./bachelor-account";

export type ExamSource = "bachelor" | "master";

const graduateLevels = ["研究生", "硕士", "博士", "硕士研究生", "博士研究生"];

export function isExamSource(value: unknown): value is ExamSource {
  return value === "bachelor" || value === "master";
}

export function getExamSource(
  user: Parameters<typeof isBachelorAccount>[0] & {
    verifiedExamSource?: ExamSource | null;
  },
): ExamSource | null {
  if (!user.isBound || !user.studentId) return null;
  // 学历只决定默认值。手动切换通过教务系统的学号校验后，优先沿用新来源。
  if (isExamSource(user.verifiedExamSource)) return user.verifiedExamSource;
  if (isBachelorAccount(user)) return "bachelor";
  if (graduateLevels.includes(user.eduLevel.trim())) return "master";
  return null;
}
