import type { ExamFetchMessages } from "./webview-import";

export const EXAM_LOGIN_URL =
  "https://zhlgd.whut.edu.cn/tpass/login?service=https%3A%2F%2Fjwxt.whut.edu.cn%2Fjwapp%2Fsys%2Fwdkwapp%2F*default%2Findex.do%3FforceCas%3D1%23%2Fwdks";
export const EXAM_APP_PREFIX = "https://jwxt.whut.edu.cn/jwapp/sys/wdkwapp/";

export function buildBachelorExamFetchScript(
  messages: ExamFetchMessages,
): string {
  return `(async function() {
  var log = function(s){ window.ReactNativeWebView.postMessage(JSON.stringify({type:'debug', message:s})); };
  function post(payload) {
    window.ReactNativeWebView.postMessage(JSON.stringify(payload));
  }
  function waitForReady(timeout) {
    var started = Date.now();
    return new Promise(function(resolve, reject) {
      (function tick() {
        var jq = window.jQuery || window.$;
        if (jq && jq.jwAjax && window.CACHE_DQXNXQ && CACHE_DQXNXQ.XNXQDM) {
          resolve(jq);
          return;
        }
        if (Date.now() - started > timeout) {
          var error = new Error(${JSON.stringify(messages.fetchUserFailed)});
          error.code = 'PAGE_READY_TIMEOUT';
          reject(error);
          return;
        }
        setTimeout(tick, 200);
      })();
    });
  }
  function queryExams($, term) {
    return new Promise(function(resolve, reject) {
      var done = false;
      $.jwAjax({
        url: '/api/wdks/queryMyExamArrangeMent.do',
        data: { XNXQDM: term },
        successMsg: '',
        success: function(resp) {
          done = true;
          resolve(resp || {});
        },
        error: function(err) {
          done = true;
          var error = err instanceof Error ? err : new Error('Request failed');
          if (!error.code) error.code = 'REQUEST_FAILED';
          reject(error);
        }
      });
      setTimeout(function() {
        if (!done) {
          var error = new Error(${JSON.stringify(messages.importTimeout)});
          error.code = 'NETWORK_TIMEOUT';
          reject(error);
        }
      }, 15000);
    });
  }
  try {
    var $ = await waitForReady(12000);
    var term = CACHE_DQXNXQ && CACHE_DQXNXQ.XNXQDM;
    log('exam term=' + term);
    if (!term) {
      post({type:'error', source:'exam', code:'PAGE_DATA_MISSING', message:${JSON.stringify(messages.fetchUserFailed)}});
      return;
    }
    var resp = await queryExams($, term);
    if (!Array.isArray(resp.arranged) || !Array.isArray(resp.notArranged)) {
      post({type:'error', source:'exam', code:'INVALID_RESPONSE', message:${JSON.stringify(messages.fetchUserFailed)}});
      return;
    }
    post({
      type: 'examRows',
      term: String(term),
      arranged: resp.arranged,
      notArranged: resp.notArranged
    });
  } catch(e) {
    post({
      type:'error', source:'exam',
      code: (e && e.code) ? String(e.code) : 'SCRIPT_FAILURE',
      message: (e && e.message) ? String(e.message) : '',
      name: (e && e.name) ? String(e.name) : '',
      stack: (e && e.stack) ? String(e.stack).substring(0, 1000) : '',
      url: (typeof location !== 'undefined' && location.href) ? location.href : ''
    });
  }
})(); true;`;
}
