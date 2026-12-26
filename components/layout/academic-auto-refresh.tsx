import { useSegments } from "expo-router";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { AppState, Platform, StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";

import { IS_DEV } from "@/constants/is-dev";
import {
  LOGIN_URL_PREFIX,
  useZhlgdAutoLogin,
} from "@/hooks/use-zhlgd-autologin";
import { isBachelorAccount } from "@/lib/bachelor-account";
import { logger } from "@/lib/logger";
import {
  getAcademicRefreshRun,
  type RefreshTask,
} from "@/services/academic-refresh";
import {
  startAcademicRefreshQueue,
  type ScheduledRun,
  type TaskResult,
} from "@/services/academic-refresh-queue";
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
  const authenticationBlock =
    useRef<ScheduledRun["authenticationBlock"]>(undefined);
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
  const webview = useRef<WebView>(null);
  const queue = useRef<ReturnType<typeof startAcademicRefreshQueue> | null>(
    null,
  );
  const [loginUrl, setLoginUrl] = useState(run.tasks[0].loginUrl);
  const onCredentialsUnavailable = useCallback(() => {
    queue.current?.blockAuthentication("credentials-unavailable");
  }, []);
  const {
    onLoadEnd: loginOnLoad,
    onMessage: loginOnMessage,
    resetLoginPage,
  } = useZhlgdAutoLogin(webview, {
    silent: true,
    onPasswordError: () =>
      queue.current?.blockAuthentication("password-rejected"),
    onInteractionRequired: () =>
      queue.current?.blockAuthentication("interaction-required"),
    onCredentialsUnavailable,
  });

  useLayoutEffect(() => {
    let mounted = true;
    let cleanup: Promise<void> | undefined;
    const view = webview.current;
    const close = () => {
      if (cleanup) return cleanup;
      queue.current?.stop();
      queue.current = null;
      clearAcademicCache(view);
      cleanup = clearCourseImportSession().then(() => {
        if (mounted) onFinish();
      });
      if (traceCache) setTimeout(() => void logCacheSizes("after-clear"), 1500);
      return cleanup;
    };

    queue.current = startAcademicRefreshQueue(run, {
      navigate: setLoginUrl,
      inject: (script) => {
        if (!view) throw new Error("WebView unavailable");
        view.injectJavaScript(script);
      },
      stopLoading: () => {
        resetLoginPage();
        stopAcademicWebView(view);
      },
      onResult,
      onFinish: () => {
        if (traceCache) void logCacheSizes("before-clear").then(close);
        else void close();
      },
    });
    const unregister = registerAcademicAutoRefresh((reason) => {
      if (!cleanup) log.info("run-cancelled", { reason });
      return close();
    });
    return () => {
      mounted = false;
      unregister();
      if (!cleanup) log.info("run-cancelled", { reason: "unmounted" });
      void close();
    };
  }, [onFinish, onResult, resetLoginPage, run]);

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
        source={{ uri: loginUrl }}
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
        onLoadStart={({ nativeEvent }) => {
          resetLoginPage();
          queue.current?.onLoadStart(nativeEvent.url);
        }}
        onLoad={(event) => {
          const { url } = event.nativeEvent;
          if (queue.current?.onLoad(url, url.startsWith(LOGIN_URL_PREFIX))) {
            loginOnLoad(event);
          }
        }}
        onMessage={(event) => {
          if (queue.current?.isLoginPage() && loginOnMessage(event)) return;
          const { url, data } = event.nativeEvent;
          queue.current?.onMessage(url, data);
        }}
        onError={(event) => {
          event.preventDefault();
          queue.current?.onLoadError(event.nativeEvent.url, "load-error");
        }}
        onHttpError={({ nativeEvent }) =>
          queue.current?.onLoadError(nativeEvent.url, "http-error")
        }
        onContentProcessDidTerminate={() =>
          queue.current?.onContentTerminated()
        }
        onRenderProcessGone={() => queue.current?.onProcessGone()}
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
