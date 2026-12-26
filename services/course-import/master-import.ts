import { withMasterSession } from "@/services/academic-session";
import {
  parseMasterCourseRows,
  type MasterTimeTableRow,
} from "@/services/course-import/master-parser";
import type { Course } from "@/store/course";

const MASTER_TIME_TABLE_API =
  "TimeTableNewService/GetTimeTableByStudent/{Year}/{Term}/{XH}?IsConti={IsConti}";

export interface MasterRowsMessage {
  type: "masterRows";
  data?: unknown;
  term?: unknown;
  termStart?: unknown;
}

export interface MasterRowsImportResult {
  courses: Course[];
  term: string;
  termStart: string;
}

export function buildMasterFetchScript(
  messages: {
    fetchUserFailed: string;
  },
  studentId?: string,
): string {
  return withMasterSession(
    `
    function formatDate(value) {
      var match = String(value || '').match(/\\/Date\\((\\d+)/);
      if (!match) return '';
      var date = new Date(parseInt(match[1], 10));
      var month = String(date.getMonth() + 1).padStart(2, '0');
      var day = String(date.getDate()).padStart(2, '0');
      return date.getFullYear() + '-' + month + '-' + day;
    }
    var rows = await request(${JSON.stringify(MASTER_TIME_TABLE_API)}, {
      XH: id, Year: year, Term: term, IsConti: 0
    });
    post({
      type:'masterRows',
      data: Array.isArray(rows) ? rows : [],
      term: year + '-' + term,
      termStart: formatDate(school.CurrentTermFrom)
    });
  `,
    { source: "course", studentId, fetchUserFailed: messages.fetchUserFailed },
  );
}

export function isMasterRowsMessage(msg: unknown): msg is MasterRowsMessage {
  return (
    typeof msg === "object" &&
    msg !== null &&
    "type" in msg &&
    msg.type === "masterRows"
  );
}

export function normalizeMasterRowsMessage(
  msg: MasterRowsMessage,
): MasterRowsImportResult {
  const rawRows: MasterTimeTableRow[] = Array.isArray(msg.data) ? msg.data : [];
  const courses = parseMasterCourseRows(rawRows).map((course) => ({
    ...course,
    source: "imported" as const,
  }));

  return {
    courses,
    term: msg.term ? String(msg.term) : "",
    termStart: msg.termStart ? String(msg.termStart) : "",
  };
}
