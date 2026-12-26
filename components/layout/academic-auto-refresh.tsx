import { useSegments } from "expo-router";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { AppState, Platform, StyleSheet, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";

import { IS_DEV } from "@/constants/is-dev";
import {
  LOGIN_URL_PREFIX,
  useZhlgdAutoLogin,
} from "@/hooks/use-zhlgd-autologin";
import { isBachelorAccount } from "@/lib/bachelor-account";
import { logger } from "@/lib/logger";
import { isWebViewMessageFromPage } from "@/lib/webview-message-source";
import {
  applyAcademicRefreshResult,
  buildAcademicRefreshScript,
  getAcademicRefreshRun,
  type AcademicRefreshRun,
  type RefreshTask,
} from "@/services/academic-refresh";
import { ACADEMIC_LOGIN_TIMEOUT_MS } from "@/services/academic-session";
import {
  clearAcademicCache,
  clearCourseImportSession,
  registerAcademicAutoRefresh,
  stopAcademicWebView,
  waitForAcademicSession,
} from "@/services/course-import/session-cleanup";
import { useCourseStore } from "@/store/course";
import { useExamStore } from "@/store/exam";
import { useSettingsStore } from "@/store/settings";
import { useStartupStore } from "@/store/startup";
import { hasSyncedProfile, useUserBindStore } from "@/store/user-bind";

const log = logger.extend("AcademicAutoRefresh");
const RETRY_MINUTES = [2, 5, 15, 30];
const traceCache = Platform.OS === "android" && (__DEV__ || IS_DEV);

async function logCacheSizes(phase: "before" | "before-clear" | "after-clear") {
  try {
    const { getAndroidCacheSizes } = await import("@/modules/diagnostics");
    const bytes = await getAndroidCacheSizes();
    if (bytes) log.debug("cache-bytes", { phase, ...bytes });
  } catch {
    log.debug("cache-snapshot-unavailable", { phase });
  }
}

type AuthenticationFailure =
  "password-rejected" | "interaction-required" | "credentials-unavailable";

type TaskResult = {
  reason: string;
  authenticationFailure?: AuthenticationFailure;
};

type ScheduledRun = AcademicRefreshRun & {
  authenticationBlock?: AuthenticationFailure;
};

export function AcademicAutoRefresh() {
  const [section] = useSegments();
  const warmAllTabs = useStartupStore((state) => state.warmAllTabs);
  const enabled = useSettingsStore((s) => s.autoRefreshCourses);
  const profileReady = useUserBindStore(hasSyncedProfile);
  const studentId = useUserBindStore((s) => s.studentId);
  const bachelor = useUserBindStore(isBachelorAccount);
  const examSource = useExamStore((s) =>
    s.studentId === studentId ? s.importSource : null,
  );
  const origin = useCourseStore((s) => s.importOrigin);
  const termStart = useCourseStore((s) => s.termStart);
  const manualImportActive = useCourseStore((s) => s.manualImportActive);
  const [appState, setAppState] = useState(AppState.currentState);
  const [run, setRun] = useState<ScheduledRun | null>(null);
  const retries = useRef(
    new Map<RefreshTask["type"], { at: number; failures: number }>(),
  );
  const authenticationBlock = useRef<AuthenticationFailure | undefined>(
    undefined,
  );
  const allowed =
    section !== "browser" &&
    appState === "active" &&
    enabled &&
    profileReady &&
    !manualImportActive;

  useEffect(() => {
    retries.current.clear();
    authenticationBlock.current = undefined;
  }, [studentId, enabled]);

  const resetAuthentication = useCallback(() => {
    authenticationBlock.current = undefined;
    for (const [type, { at }] of retries.current) {
      if (at === Infinity) retries.current.delete(type);
    }
  }, []);

  useEffect(() => {
    if (section === "browser") resetAuthentication();
  }, [resetAuthentication, section]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") {
        resetAuthentication();
        void waitForAcademicSession("background");
      }
      setAppState(state);
    });
    return () => sub.remove();
  }, [resetAuthentication]);

  useEffect(() => {
    if (!warmAllTabs || !allowed || section !== "(tabs)" || run) return;
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const start = async () => {
      await waitForAcademicSession();
      if (!active || AppState.currentState !== "active") return;
      const nextRun = getAcademicRefreshRun();
      if (!nextRun) return;
      const now = Date.now();
      const tasks = nextRun.tasks.filter(
        ({ type }) => (retries.current.get(type)?.at ?? 0) <= now,
      );
      if (tasks.length) {
        if (traceCache) {
          await logCacheSizes("before");
          if (!active || AppState.currentState !== "active") return;
        }
        setRun({
          ...nextRun,
          tasks,
          authenticationBlock: authenticationBlock.current,
        });
        return;
      }
      const nextRetry = Math.min(
        ...nextRun.tasks.map(
          ({ type }) => retries.current.get(type)?.at ?? now,
        ),
      );
      if (Number.isFinite(nextRetry)) {
        retryTimer = setTimeout(() => void start(), nextRetry - now);
      }
    };
    // Tab 预载提交后再让出一帧，避免 WebView 与首屏同时初始化
    let idle: number | undefined;
    const frame = requestAnimationFrame(() => {
      idle = requestIdleCallback(() => void start(), { timeout: 3000 });
    });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      if (idle !== undefined) cancelIdleCallback(idle);
      clearTimeout(retryTimer);
    };
  }, [
    allowed,
    bachelor,
    examSource,
    origin,
    run,
    section,
    studentId,
    termStart,
    warmAllTabs,
  ]);

  const finish = useCallback(() => setRun(null), []);
  const recordResult = useCallback(
    (type: RefreshTask["type"], result: TaskResult) => {
      if (result.reason === "success") {
        retries.current.delete(type);
      } else if (result.authenticationFailure) {
        authenticationBlock.current = result.authenticationFailure;
        retries.current.set(type, { at: Infinity, failures: 0 });
      } else {
        const failures = retries.current.get(type)?.failures ?? 0;
        const minutes =
          RETRY_MINUTES[Math.min(failures, RETRY_MINUTES.length - 1)];
        retries.current.set(type, {
          at: Date.now() + minutes * 60_000,
          failures: failures + 1,
        });
      }
    },
    [],
  );
  const canContinue =
    allowed &&
    run !== null &&
    run.studentId === studentId &&
    run.tasks.every(
      (task) =>
        task.type === "course" ||
        (task.type === "exam" ? task.source === examSource : bachelor),
    );

  if (run && !canContinue) {
    setRun(null);
    return null;
  }

  return run ? (
    <RefreshQueue run={run} onResult={recordResult} onFinish={finish} />
  ) : null;
}

function RefreshQueue({
  run,
  onResult,
  onFinish,
}: {
  run: ScheduledRun;
  onResult: (type: RefreshTask["type"], result: TaskResult) => void;
  onFinish: () => void;
}) {
  const closed = useRef<Promise<void> | null>(null);
  const mounted = useRef(false);
  const stopTask = useRef<(() => void) | null>(null);
  const [{ index, authenticationBlock }, setCurrent] = useState({
    index: 0,
    authenticationBlock: run.authenticationBlock,
  });
  const task = run.tasks[index];

  const registerStopTask = useCallback((stop: (() => void) | null) => {
    stopTask.current = stop;
  }, []);

  const stop = useCallback(() => {
    if (closed.current) return closed.current;
    stopTask.current?.();
    closed.current = clearCourseImportSession();
    // clearCache 没有完成回调，使用延迟采来样观察磁盘变化
    if (traceCache) setTimeout(() => void logCacheSizes("after-clear"), 1500);
    return closed.current;
  }, []);

  const finish = useCallback(() => {
    void stop().then(() => {
      if (mounted.current) onFinish();
    });
  }, [onFinish, stop]);

  useLayoutEffect(() => {
    mounted.current = true;
    const unregister = registerAcademicAutoRefresh((reason) => {
      if (!closed.current) log.info("run-cancelled", { reason });
      finish();
      return stop();
    });
    return () => {
      mounted.current = false;
      unregister();
      if (!closed.current) log.info("run-cancelled", { reason: "unmounted" });
      void stop();
    };
  }, [finish, stop]);

  const completeTask = useCallback(
    (result: TaskResult) => {
      if (closed.current) return;
      onResult(task.type, result);
      if (index + 1 === run.tasks.length) {
        if (traceCache) void logCacheSizes("before-clear").then(finish);
        else finish();
      } else {
        setCurrent({
          index: index + 1,
          authenticationBlock:
            result.authenticationFailure ?? authenticationBlock,
        });
      }
    },
    [authenticationBlock, finish, index, onResult, run.tasks.length, task.type],
  );

  return (
    <RefreshWebView
      key={task.type}
      task={task}
      studentId={run.studentId}
      authenticationBlock={authenticationBlock}
      registerStopTask={registerStopTask}
      onComplete={completeTask}
    />
  );
}

function RefreshWebView({
  task,
  studentId,
  authenticationBlock,
  registerStopTask,
  onComplete,
}: {
  task: RefreshTask;
  studentId: string;
  authenticationBlock?: AuthenticationFailure;
  registerStopTask: (stop: (() => void) | null) => void;
  onComplete: (result: TaskResult) => void;
}) {
  const webview = useRef<WebView>(null);
  const stopped = useRef(false);
  const currentUrl = useRef("");
  const loginPageLoaded = useRef(false);
  const credentialsUnavailable = useRef(false);
  const injected = useRef(false);
  const startedAt = useRef(0);
  const injectTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const phaseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  const stop = useCallback(() => {
    if (stopped.current) return;
    stopped.current = true;
    clearTimeout(injectTimer.current);
    clearTimeout(phaseTimer.current);
    stopAcademicWebView(webview.current);
  }, []);

  useLayoutEffect(() => {
    registerStopTask(() => {
      stop();
      clearAcademicCache(webview.current);
    });
    return () => {
      registerStopTask(null);
      stop();
    };
  }, [registerStopTask, stop]);

  const complete = useCallback(
    (
      reason: string,
      phase: "login" | "query" | "apply",
      authenticationFailure?: AuthenticationFailure,
    ) => {
      if (stopped.current) return;
      stop();
      log.info("finished", {
        type: task.type,
        phase,
        reason,
        elapsedMs: Date.now() - startedAt.current,
      });
      onComplete({ reason, authenticationFailure });
    },
    [onComplete, stop, task.type],
  );

  const failAuthentication = useCallback(
    (reason: AuthenticationFailure) => complete(reason, "login", reason),
    [complete],
  );
  const onPasswordError = useCallback(
    () => failAuthentication("password-rejected"),
    [failAuthentication],
  );
  const onInteractionRequired = useCallback(
    () => failAuthentication("interaction-required"),
    [failAuthentication],
  );
  const onCredentialsUnavailable = useCallback(() => {
    credentialsUnavailable.current = true;
    if (loginPageLoaded.current) failAuthentication("credentials-unavailable");
  }, [failAuthentication]);

  const { onLoadEnd: autoLoginOnLoadEnd, onMessage: autoLoginOnMessage } =
    useZhlgdAutoLogin(webview, {
      silent: true,
      onPasswordError,
      onInteractionRequired,
      onCredentialsUnavailable,
    });

  useLayoutEffect(() => {
    startedAt.current = Date.now();
    log.info("started", { type: task.type });
    const timer = setTimeout(
      () => complete("login-timeout", "login"),
      ACADEMIC_LOGIN_TIMEOUT_MS,
    );
    phaseTimer.current = timer;
    return () => clearTimeout(timer);
  }, [complete, task.type]);

  const onLoadEnd = (event: { nativeEvent: { url: string } }) => {
    const { url } = event.nativeEvent;
    if (stopped.current) return;
    currentUrl.current = url;
    loginPageLoaded.current = url.startsWith(LOGIN_URL_PREFIX);
    if (loginPageLoaded.current) {
      if (authenticationBlock) {
        failAuthentication(authenticationBlock);
        return;
      }
      if (credentialsUnavailable.current) {
        failAuthentication("credentials-unavailable");
        return;
      }
    }
    autoLoginOnLoadEnd(event);
    if (injected.current || !url.startsWith(task.homePrefix)) return;
    clearTimeout(injectTimer.current);
    injectTimer.current = setTimeout(() => {
      if (stopped.current || injected.current || currentUrl.current !== url)
        return;
      injected.current = true;
      clearTimeout(phaseTimer.current);
      phaseTimer.current = setTimeout(
        () => complete("query-timeout", "query"),
        task.queryTimeoutMs,
      );
      try {
        webview.current?.injectJavaScript(
          buildAcademicRefreshScript(task, studentId),
        );
      } catch {
        complete("inject-failed", "query");
      }
    }, 1500);
  };

  const onMessage = (event: WebViewMessageEvent) => {
    if (stopped.current) return;
    if (loginPageLoaded.current && autoLoginOnMessage(event)) return;
    if (
      !injected.current ||
      !currentUrl.current.startsWith(task.homePrefix) ||
      !isWebViewMessageFromPage(event.nativeEvent.url, task.homePrefix)
    )
      return;

    let message: unknown;
    try {
      message = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (!message || typeof message !== "object" || !("type" in message)) return;
    if (
      message.type === "error" &&
      "source" in message &&
      message.source === task.type
    ) {
      const code =
        "code" in message && typeof message.code === "string"
          ? message.code
          : "script-error";
      complete(code, "query");
      return;
    }
    if (
      (task.type === "course" &&
        (message.type === "courses" || message.type === "masterRows")) ||
      (task.type === "exam" && message.type === "examRows") ||
      (task.type === "grade" && message.type === "gradeRows")
    ) {
      try {
        const applied =
          AppState.currentState === "active" &&
          applyAcademicRefreshResult(task, studentId, message);
        complete(applied ? "success" : "result-discarded", "apply");
      } catch {
        complete("apply-failed", "apply");
      }
    }
  };

  const failWebView = (reason: string) =>
    complete(reason, injected.current ? "query" : "login");

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      collapsable={false}
      style={StyleSheet.absoluteFill}
    >
      {/* 保持 WKWebView 全尺寸挂载，用不透明内容遮挡 */}
      <WebView
        ref={webview}
        source={{ uri: task.loginUrl }}
        style={{ flex: 1 }}
        automaticallyAdjustContentInsets={false}
        contentInsetAdjustmentBehavior="never"
        javaScriptEnabled
        domStorageEnabled
        thirdPartyCookiesEnabled
        sharedCookiesEnabled
        cacheEnabled={false}
        originWhitelist={["*"]}
        webviewDebuggingEnabled={IS_DEV}
        onLoadStart={(event) => {
          if (stopped.current) return;
          loginPageLoaded.current = false;
          currentUrl.current = event.nativeEvent.url;
          clearTimeout(injectTimer.current);
          if (
            injected.current &&
            !currentUrl.current.startsWith(task.homePrefix)
          ) {
            failWebView("left-query-page");
          }
        }}
        onLoadEnd={onLoadEnd}
        onMessage={onMessage}
        onError={(event) => {
          if (
            !currentUrl.current ||
            event.nativeEvent.url === currentUrl.current
          )
            failWebView("load-error");
        }}
        onHttpError={(event) => {
          if (event.nativeEvent.url === currentUrl.current)
            failWebView("http-error");
        }}
        onContentProcessDidTerminate={() =>
          failWebView("content-process-terminated")
        }
        onRenderProcessGone={() => failWebView("render-process-gone")}
        onShouldStartLoadWithRequest={(request) => {
          if (request.url === "about:blank") return true;
          try {
            const url = new URL(request.url);
            return (
              url.protocol === "https:" && url.hostname.endsWith(".whut.edu.cn")
            );
          } catch {
            return false;
          }
        }}
      />
    </View>
  );
}
