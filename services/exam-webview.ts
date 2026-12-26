import type { ExamSource } from "@/lib/exam-account";
import { withBachelorSession } from "@/services/academic-session";
import {
  MASTER_LOGIN_URL,
  MASTER_MAIN_PREFIX,
} from "@/services/course-import/master-import";
import {
  buildExamFetchScript,
  EXAM_APP_PREFIX,
  EXAM_LOGIN_URL,
} from "@/services/exam-import";

export function getExamPage(source: ExamSource) {
  return source === "master"
    ? { loginUrl: MASTER_LOGIN_URL, homePrefix: MASTER_MAIN_PREFIX }
    : { loginUrl: EXAM_LOGIN_URL, homePrefix: EXAM_APP_PREFIX };
}

export function buildExamScript(
  source: ExamSource,
  studentId: string,
  messages: Parameters<typeof buildExamFetchScript>[0],
) {
  if (source === "bachelor") {
    return withBachelorSession(
      buildExamFetchScript(messages),
      studentId,
      messages.fetchUserFailed,
      "exam",
    );
  }

  // 使用研究生系统自己的请求封装。仅将考试展示所需字段传出 WebView。
  return `(function() {
    var finished = false;
    var started = Date.now();
    var timer;
    function post(payload) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    }
    function fail(code) {
      post({type:'error',source:'exam',code:code,message:code === 'NETWORK_TIMEOUT'
        ? ${JSON.stringify(messages.importTimeout)} : ${JSON.stringify(messages.fetchUserFailed)}});
    }
    function query() {
      var user = window.Global && Global.UserInfo;
      var school = window.Global && Global.UniversityInfo;
      var ajax = window.jQueryHelper && jQueryHelper.Ajax;
      if (!user || !user.UserID || !school || !school.CurrentYear || !school.CurrentTerm || !ajax || !ajax.Get) {
        if (Date.now() - started >= 10000) return fail('PAGE_READY_TIMEOUT');
        setTimeout(query, 200);
        return;
      }
      var id = String(user.UserID).trim();
      if (id !== ${JSON.stringify(studentId)}) return fail('SESSION_UNVERIFIED');
      var year = String(school.CurrentYear);
      var term = String(school.CurrentTerm);
      timer = setTimeout(function(){ fail('NETWORK_TIMEOUT'); }, 15000);
      try {
        ajax.Get('ArrExamNewService/QueryStuExamList?GraduateID={GraduateID}&Year={Year}&Term={Term}',
          {GraduateID:id, Year:year, Term:term}, function(response) {
            if (!response || response.ret !== 0 || response.errcode !== 0) return fail('REQUEST_FAILED');
            var data = response.data;
            if (!data || !Array.isArray(data.items)) return fail('INVALID_RESPONSE');
            // 只匹配实际条数及其十进制文本，避免把 null、空串等误判为零场。
            if (data.count !== data.items.length && data.count !== String(data.items.length))
              return fail('INVALID_RESPONSE');
            var rows = [];
            for (var row of data.items) {
              if (!row || String(row.GraduateID).trim() !== id) return fail('SESSION_UNVERIFIED');
              if (String(row.Year) !== year || String(row.Term) !== term || !row.ExamTime)
                return fail('INVALID_RESPONSE');
              rows.push({
                KCH:row.CourseID, KCM:row.CourseName, SKJS:row.TeacherName,
                KSSJMS:row.ExamTime, JASMC:row.ClassRoomName || row.BuildingName,
                KSSM:row.Comment
              });
            }
            post({type:'examRows',term:year+'-'+term,arranged:rows,notArranged:[]});
          });
      } catch { fail('REQUEST_FAILED'); }
    }
    query();
  })(); true;`;
}
