export function isBachelorAccount(user: {
  isBound: boolean;
  studentId: string;
  eduLevel: string;
}): boolean {
  return user.isBound && !!user.studentId && user.eduLevel.trim() === "本科";
}
