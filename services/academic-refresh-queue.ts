import { AppState } from "react-native";

import { logger } from "@/lib/logger";
import { isWebViewMessageFromPage } from "@/lib/webview-message-source";
import {
  applyAcademicRefreshResult,
  buildAcademicRefreshScript,
  type AcademicRefreshRun,
  type RefreshTask,
} from "@/services/academic-refresh";
import { ACADEMIC_LOGIN_TIMEOUT_MS } from "@/services/academic-session";

const log = logger.extend("AcademicAutoRefresh");

type AuthenticationFailure =
  "password-rejected" | "interaction-required" | "credentials-unavailable";

export type TaskResult = {
  reason: string;
  authenticationFailure?: AuthenticationFailure;
};

export type ScheduledRun = AcademicRefreshRun & {
  authenticationBlock?: AuthenticationFailure;
};

interface QueueOptions {
  navigate: (url: string) => void;
  inject: (script: string) => void;
  stopLoading: () => void;
  onResult: (type: RefreshTask["type"], result: TaskResult) => void;
  onFinish: () => void;
}

export function startAcademicRefreshQueue(
  run: ScheduledRun,
  { navigate, inject, stopLoading, onResult, onFinish }: QueueOptions,
) {
  let index = 0;
  let task = run.tasks[index];
  let blocked = run.authenticationBlock;
  let currentUrl = "";
  let loginPageLoaded = false;
  let phase: "login" | "query" | "apply" = "login";
  let startedAt = 0;
  let stopped = false;
  let phaseTimer: ReturnType<typeof setTimeout>;
  let injectTimer: ReturnType<typeof setTimeout> | undefined;

  function clearTimers() {
    clearTimeout(phaseTimer);
    clearTimeout(injectTimer);
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimers();
    stopLoading();
  }

  function startTask(reusePage: boolean) {
    startedAt = Date.now();
    log.info("started", { type: task.type, reusePage });
    if (reusePage) {
      query();
      return;
    }
    phase = "login";
    currentUrl = "";
    loginPageLoaded = false;
    phaseTimer = setTimeout(
      () => complete("login-timeout"),
      ACADEMIC_LOGIN_TIMEOUT_MS,
    );
    if (index > 0) navigate(task.loginUrl);
  }

  function complete(
    reason: string,
    authenticationFailure?: AuthenticationFailure,
  ) {
    if (stopped) return;
    clearTimers();
    log.info("finished", {
      type: task.type,
      phase,
      reason,
      elapsedMs: Date.now() - startedAt,
    });
    onResult(task.type, { reason, authenticationFailure });
    const next = run.tasks[index + 1];
    const sameEntry = next?.loginUrl === task.loginUrl;
    const reusePage =
      sameEntry && phase === "apply" && currentUrl.startsWith(next.homePrefix);
    const processGone =
      reason === "content-process-terminated" ||
      reason === "render-process-gone";
    // 同一入口加载失败后 source 不变，未执行的任务交给下一轮
    if (!next || (sameEntry && !reusePage) || processGone) {
      stop();
      onFinish();
      return;
    }
    if (!reusePage) stopLoading();
    index += 1;
    task = next;
    startTask(reusePage);
  }

  function query() {
    if (stopped || !currentUrl.startsWith(task.homePrefix)) return;
    clearTimers();
    phase = "query";
    phaseTimer = setTimeout(
      () => complete("query-timeout"),
      task.queryTimeoutMs,
    );
    try {
      const script = buildAcademicRefreshScript(task, run.studentId);
      inject(`if (location.href.startsWith(${JSON.stringify(task.homePrefix)})) {
        ${script}
      } true;`);
    } catch {
      complete("inject-failed");
    }
  }

  function blockAuthentication(reason: AuthenticationFailure) {
    blocked = reason;
    if (loginPageLoaded) complete(reason, reason);
  }

  function onLoadStart(url: string) {
    if (stopped) return;
    loginPageLoaded = false;
    currentUrl = url;
    if (url.startsWith(task.homePrefix)) return;
    clearTimeout(injectTimer);
    if (phase === "query") {
      complete("left-query-page");
    }
  }

  function onLoad(url: string, isLogin: boolean) {
    if (stopped || phase !== "login") return false;
    if (!isLogin && !url.startsWith(task.homePrefix)) return false;
    if (isLogin) {
      const service = new URL(url).searchParams.get("service");
      if (
        service &&
        service !== new URL(task.loginUrl).searchParams.get("service")
      )
        return false;
    }
    currentUrl = url;
    loginPageLoaded = isLogin;
    clearTimeout(injectTimer);
    if (isLogin && blocked) {
      complete(blocked, blocked);
      return false;
    }
    if (!isLogin) injectTimer = setTimeout(query, 1500);
    return true;
  }

  function onMessage(url: string, data: string) {
    if (
      stopped ||
      phase !== "query" ||
      !currentUrl.startsWith(task.homePrefix) ||
      !isWebViewMessageFromPage(url, task.homePrefix)
    )
      return;

    let message: unknown;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (!message || typeof message !== "object" || !("type" in message)) return;
    if (
      message.type === "error" &&
      "source" in message &&
      message.source === task.type
    ) {
      complete(
        "code" in message && typeof message.code === "string"
          ? message.code
          : "script-error",
      );
      return;
    }
    if (
      (task.type === "course" &&
        (message.type === "courses" || message.type === "masterRows")) ||
      (task.type === "exam" && message.type === "examRows") ||
      (task.type === "grade" && message.type === "gradeRows")
    ) {
      phase = "apply";
      let applied: boolean;
      try {
        applied =
          AppState.currentState === "active" &&
          applyAcademicRefreshResult(task, run.studentId, message);
      } catch {
        complete("apply-failed");
        return;
      }
      complete(applied ? "success" : "result-discarded");
    }
  }

  function onLoadError(url: string, reason: "load-error" | "http-error") {
    if (url === (currentUrl || task.loginUrl)) complete(reason);
  }

  startTask(false);
  return {
    stop,
    onLoadStart,
    onLoad,
    onMessage,
    onLoadError,
    blockAuthentication,
    isLoginPage: () => !stopped && loginPageLoaded,
    onProcessGone: () => complete("render-process-gone"),
    onContentTerminated: () => complete("content-process-terminated"),
  };
}
