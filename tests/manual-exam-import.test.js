import { beforeEach, expect, mock, test } from "bun:test";
import { create } from "zustand";
import { getExamSource } from "../lib/exam-account";

const useUserBindStore = create(() => ({}));
mock.module("@/store/user-bind", () => ({
  useUserBindStore,
  hasSyncedProfile: (user) =>
    user.isBound && !!user.username && !!user.studentId,
}));
mock.module("@/lib/storage", () => ({
  zustandStorage: {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  },
}));
const { useExamStore } = await import("../store/exam");
const { createManualExamImport } =
  await import("../services/manual-exam-import");

const studentId = "sample";
const empty = { term: "2026-2027-1", exams: [], notArranged: [] };
const original = { ...empty, studentId, exams: [{ id: "old" }] };
const source = () => getExamSource(useUserBindStore.getState());

beforeEach(() => {
  useUserBindStore.setState({
    isBound: true,
    studentId,
    username: "login",
    eduLevel: "硕士",
    verifiedExamSource: null,
  });
  useExamStore.getState().setExamData(original);
});

test("取消切换或导入失败不写入来源和数据，成功时一并替换", () => {
  const apply = createManualExamImport(studentId, "bachelor");
  expect(source()).toBe("master");
  expect(useExamStore.getState().exams).toEqual(original.exams);
  expect(apply({ ...empty, exams: [{ id: "new" }] })).toBe("saved");
  expect(source()).toBe("bachelor");
  expect(useExamStore.getState().exams).toEqual([{ id: "new" }]);
  expect(apply(original)).toBe("stale");
});

test("切换到无已安排考试的系统须确认，取消则保留原记录", () => {
  const apply = createManualExamImport(studentId, "bachelor");
  const before = useExamStore.getState();
  expect(apply(empty)).toBe("confirm");
  expect(source()).toBe("master");
  expect(useExamStore.getState()).toBe(before);
  expect(apply(empty, true)).toBe("saved");
  expect(source()).toBe("bachelor");
  expect(useExamStore.getState().exams).toEqual([]);
});

test("切换时也保护已安排与未安排记录之间的覆盖", () => {
  const pending = { ...empty, notArranged: [{ id: "pending" }] };
  expect(createManualExamImport(studentId, "bachelor")(pending)).toBe(
    "confirm",
  );
  useExamStore.getState().setExamData({ ...pending, studentId });
  expect(createManualExamImport(studentId, "bachelor")(empty)).toBe("confirm");
});

test("等待确认时重新绑定或已有更新，拒绝覆盖", () => {
  const stale = createManualExamImport(studentId, "bachelor");
  expect(stale(empty)).toBe("confirm");
  useUserBindStore.setState({ studentId });
  expect(stale(empty, true)).toBe("stale");
  const older = createManualExamImport(studentId, "bachelor");
  useExamStore.getState().setExamData(original);
  expect(older(empty, true)).toBe("stale");
  expect(createManualExamImport("other", "bachelor")(original)).toBe("stale");
  expect(source()).toBe("master");
  expect(useExamStore.getState().exams).toEqual(original.exams);
});

test("同系统正常刷新及无历史记录的首次空结果可直接保存", () => {
  expect(createManualExamImport(studentId, "master")(empty)).toBe("saved");
  useUserBindStore.setState({ eduLevel: "" });
  useExamStore.getState().clearExamData();
  expect(source()).toBeNull();
  expect(createManualExamImport(studentId, "bachelor")(empty)).toBe("saved");
  expect(source()).toBe("bachelor");
});
