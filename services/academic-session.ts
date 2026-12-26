export type AcademicSystem = "bachelor" | "master";

export const ACADEMIC_LOGIN_TIMEOUT_MS = 30000;

export function withBachelorSession(
  script: string,
  studentId: string,
  errorMessage: string,
  source: "exam" | "grade",
): string {
  return `(async function() {
  var controller = new AbortController();
  var timer = setTimeout(function() { controller.abort(); }, 10000);
  try {
    var response = await fetch('/jwapp/sys/homeapp/api/home/currentUser.do', {
      credentials: 'include',
      headers: { 'Fetch-Api': 'true' },
      signal: controller.signal
    });
    if (!response.ok) throw new Error();
    var result = await response.json();
    var userId = result && result.datas && result.datas.userId;
    if (String(userId || '').trim() !== ${JSON.stringify(studentId)}) throw new Error();
  } catch {
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'error',
      source: ${JSON.stringify(source)},
      code: 'SESSION_UNVERIFIED',
      message: ${JSON.stringify(errorMessage)}
    }));
    return;
  } finally {
    clearTimeout(timer);
  }
  ${script}
})(); true;`;
}

export const MASTER_LOGIN_URL =
  "https://zhlgd.whut.edu.cn/tpass/login?service=https%3a%2f%2fyjsgl.whut.edu.cn%2fcas%2fCasLogin.ashx%3fredirectUrl%3d";
export const MASTER_MAIN_PREFIX = "https://yjsgl.whut.edu.cn/MainFrame.htm";

export function withMasterSession(
  script: string,
  options:
    | {
        source: "exam";
        studentId: string;
        fetchUserFailed: string;
        importTimeout: string;
      }
    | { source: "course"; studentId?: string; fetchUserFailed: string },
): string {
  const { source, studentId, fetchUserFailed } = options;
  const timeoutMessage =
    source === "exam" ? options.importTimeout : "Request timed out";
  return `(async function() {
    function post(payload) {
      window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    }
    function failure(code) {
      var error = new Error(code === 'NETWORK_TIMEOUT'
        ? ${JSON.stringify(timeoutMessage)} : ${JSON.stringify(fetchUserFailed)});
      error.code = code;
      return error;
    }
    async function waitForReady() {
      var started = Date.now();
      while (true) {
        var user = window.Global && Global.UserInfo;
        var school = window.Global && Global.UniversityInfo;
        var ajax = window.jQueryHelper && jQueryHelper.Ajax;
        if (user && user.UserID && school && school.CurrentYear && school.CurrentTerm && ajax && ajax.Get) return;
        if (Date.now() - started >= 10000) throw failure('PAGE_READY_TIMEOUT');
        await new Promise(function(resolve) { setTimeout(resolve, 200); });
      }
    }
    function request(url, params) {
      return new Promise(function(resolve, reject) {
        var timer = setTimeout(function() { reject(failure('NETWORK_TIMEOUT')); }, 15000);
        try {
          jQueryHelper.Ajax.Get(url, params, function(data) {
            clearTimeout(timer);
            resolve(data);
          });
        } catch (error) {
          clearTimeout(timer);
          reject(failure('REQUEST_FAILED'));
        }
      });
    }
    try {
      await waitForReady();
      var id = String(Global.UserInfo.UserID).trim();
      var expected = ${JSON.stringify(studentId ?? null)};
      if (!id || (expected !== null && id !== expected)) throw failure('SESSION_UNVERIFIED');
      var school = Global.UniversityInfo;
      var year = school.CurrentYear;
      var term = school.CurrentTerm;
      ${script}
    } catch (e) {
      post({
        type:'error', source:${JSON.stringify(source)},
        code: (e && e.code) ? String(e.code) : 'SCRIPT_FAILURE',
        message: (e && e.message) ? String(e.message) : ${JSON.stringify(fetchUserFailed)},
        name: (e && e.name) ? String(e.name) : '',
        stack: (e && e.stack) ? String(e.stack).substring(0, 1000) : '',
        url: (typeof location !== 'undefined' && location.href) ? location.href : ''
      });
    }
  })(); true;`;
}
