import { expect, test } from "bun:test";
import { getExamSource, isExamSource } from "../lib/exam-account";
import { isBachelorAccount } from "../lib/bachelor-account";
import { buildExamScript } from "../services/exam-webview";
import {
  isExamRowsMessage,
  normalizeExamRowsMessage,
} from "../services/exam-import";

const row = {
  GraduateID: "sample",
  Year: "2026-2027",
  Term: "1",
  CourseID: "X1",
  CourseName: "示例课程",
  TeacherName: "教师",
  ExamTime: "2026-12-25[第16周星期五] 19:00-21:00",
  BuildingName: "教学楼",
  ClassRoomName: "教学楼-101",
};

function query(items, count = items.length, ret = 0) {
  const Global = {
    UserInfo: { UserID: "sample" },
    UniversityInfo: { CurrentYear: row.Year, CurrentTerm: row.Term },
  };
  const jQueryHelper = {
    Ajax: {
      Get(_url, params, callback) {
        expect(params).toEqual({
          GraduateID: "sample",
          Year: row.Year,
          Term: row.Term,
        });
        callback({ ret, errcode: 0, data: { items, count } });
      },
    },
  };
  const messages = [];
  const window = {
    Global,
    jQueryHelper,
    ReactNativeWebView: {
      postMessage: (text) => messages.push(JSON.parse(text)),
    },
  };
  const script = buildExamScript("master", "sample", {
    fetchUserFailed: "failed",
    importTimeout: "timeout",
  });
  new Function("window", "Global", "jQueryHelper", script)(
    window,
    Global,
    jQueryHelper,
  );
  expect(messages).toHaveLength(1);
  return messages[0];
}

test("研究生考务转换为现有考试记录", () => {
  const msg = query([row]);
  expect(isExamRowsMessage(msg)).toBe(true);
  expect(JSON.stringify(msg)).not.toContain("sample");
  const result = normalizeExamRowsMessage(msg, "master");
  expect(result.term).toBe("2026-2027-1");
  expect(result.exams[0]).toMatchObject({
    courseName: "示例课程",
    courseCode: "X1",
    teacher: "教师",
    place: "教学楼-101",
    startAt: "2026-12-25T19:00:00+08:00",
    endAt: "2026-12-25T21:00:00+08:00",
    seatNo: "",
  });
  expect(result.notArranged).toEqual([]);
});
test("区分空结果、接口失败、学号或学期错误和不完整记录", () => {
  expect(normalizeExamRowsMessage(query([]), "master").exams).toEqual([]);
  expect(query([], 0, 1).code).toBe("REQUEST_FAILED");
  expect(query([{ ...row, GraduateID: "other" }]).code).toBe(
    "SESSION_UNVERIFIED",
  );
  expect(query([{ ...row, Term: "2" }]).code).toBe("INVALID_RESPONSE");
  expect(query([row], 2).code).toBe("INVALID_RESPONSE");
});

test("研究生考务仅接受与记录数一致的数字或十进制数字串", () => {
  for (const count of [0, "0"]) {
    expect(query([], count)).toMatchObject({ type: "examRows", arranged: [] });
  }
  expect(query([row], "1").type).toBe("examRows");
  for (const count of [null, "", " ", false, [], {}, -1, 0.5, "0.0", "0e0"]) {
    expect(query([], count)).toEqual({
      type: "error",
      source: "exam",
      code: "INVALID_RESPONSE",
      message: "failed",
    });
  }
  for (const count of [true, [1], " 1", "1.0"]) {
    expect(query([row], count).code).toBe("INVALID_RESPONSE");
  }
});

test("研究生考务校验实际日期与完整时间范围，任一异常拒绝整批记录", () => {
  const parse = (ExamTime) =>
    normalizeExamRowsMessage(
      query([row, { ...row, CourseID: "X2", ExamTime }]),
      "master",
    );
  expect(parse("2028-2-29[第1周星期二] 8:00-10:00").exams[1].startAt).toBe(
    "2028-02-29T08:00:00+08:00",
  );
  for (const time of [
    "2027-02-29[第1周星期一] 19:00-21:00",
    "2028-02-30 19:00-21:00",
    "2026-04-31 19:00-21:00",
    "2026-13-01 19:00-21:00",
    "2026-12-25 19:00-21:000",
    "2026-12-25 19:00-24:00",
    "2026-12-25 19:60-21:00",
    "2026-12-25 21:00-19:00",
    "2026-12-25 19:00-19:00",
  ]) {
    expect(parse(time)).toBeNull();
  }
});

test("本科原时间格式和账号分流", () => {
  const user = { studentId: "sample", isBound: true, eduLevel: "本科" };
  expect(getExamSource(user)).toBe("bachelor");
  expect(getExamSource({ ...user, eduLevel: "硕士研究生" })).toBe("master");
  expect(getExamSource({ ...user, isBound: false })).toBeNull();
  for (const KSSJMS of ["2026年12月25日 9:00-11:00", "2026-12-25 9:00-11:00"]) {
    expect(
      normalizeExamRowsMessage({
        term: "1",
        arranged: [{ KCM: "课程", KSSJMS }],
        notArranged: [],
      }).exams[0].startTime,
    ).toBe("09:00");
  }
});

test("缺失学历时仅已绑定且有学号的账号可复用已验证的考试来源", () => {
  const user = { isBound: true, studentId: "sample", eduLevel: "" };
  expect(getExamSource(user)).toBeNull();
  expect(getExamSource({ ...user, verifiedExamSource: null })).toBeNull();
  for (const verifiedExamSource of ["master", "bachelor"]) {
    const verified = { ...user, verifiedExamSource };
    expect(getExamSource(verified)).toBe(verifiedExamSource);
    expect(getExamSource({ ...verified, isBound: false })).toBeNull();
    expect(getExamSource({ ...verified, studentId: "" })).toBeNull();
  }
});

test("手动切换验证成功后优先采用新来源，不改变成绩权限", () => {
  const user = { isBound: true, studentId: "sample" };
  expect(
    getExamSource({ ...user, eduLevel: "本科", verifiedExamSource: "master" }),
  ).toBe("master");
  const graduate = {
    ...user,
    eduLevel: "硕士研究生",
    verifiedExamSource: "bachelor",
  };
  expect(getExamSource(graduate)).toBe("bachelor");
  expect(isBachelorAccount(graduate)).toBe(false);
  expect(isExamSource(["master"])).toBe(false);
  expect(isExamSource("unknown")).toBe(false);
  expect(getExamSource({ ...graduate, verifiedExamSource: "unknown" })).toBe(
    "master",
  );
});

test("研究生考务拒绝含无效时间的整批记录，保留本科原有容错", () => {
  const valid = normalizeExamRowsMessage(query([row]), "master");
  expect(valid.exams[0].startAt).toBe("2026-12-25T19:00:00+08:00");
  expect(normalizeExamRowsMessage(query([]), "master").exams).toEqual([]);

  const msg = query([row, { ...row, CourseID: "X2", ExamTime: "时间待定" }]);
  expect(normalizeExamRowsMessage(msg, "master")).toBeNull();
  for (const source of ["bachelor", undefined]) {
    const result = normalizeExamRowsMessage(msg, source);
    expect(result.exams).toHaveLength(2);
    expect(result.exams[1]).toMatchObject({ courseCode: "X2", startAt: "" });
  }
});
