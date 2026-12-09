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
