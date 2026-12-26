import { withMasterSession } from "@/services/academic-session";

import type { ExamFetchMessages } from "./webview-import";

export function buildMasterExamFetchScript(
  studentId: string,
  messages: ExamFetchMessages,
) {
  return withMasterSession(
    `
    var response = await request('ArrExamNewService/QueryStuExamList?GraduateID={GraduateID}&Year={Year}&Term={Term}',
      {GraduateID:id, Year:String(year), Term:String(term)});
    if (!response || response.ret !== 0 || response.errcode !== 0) throw failure('REQUEST_FAILED');
    var data = response.data;
    if (!data || !Array.isArray(data.items)) throw failure('INVALID_RESPONSE');
    if (data.count !== data.items.length && data.count !== String(data.items.length))
      throw failure('INVALID_RESPONSE');
    var rows = [];
    for (var row of data.items) {
      if (!row || String(row.GraduateID).trim() !== id) throw failure('SESSION_UNVERIFIED');
      if (String(row.Year) !== String(year) || String(row.Term) !== String(term) || !row.ExamTime)
        throw failure('INVALID_RESPONSE');
      rows.push({
        CourseID:row.CourseID, CourseName:row.CourseName, TeacherName:row.TeacherName,
        ExamTime:row.ExamTime, ClassRoomName:row.ClassRoomName, BuildingName:row.BuildingName,
        Comment:row.Comment
      });
    }
    post({type:'examRows',term:year+'-'+term,arranged:rows});
  `,
    { source: "exam", studentId, ...messages },
  );
}
