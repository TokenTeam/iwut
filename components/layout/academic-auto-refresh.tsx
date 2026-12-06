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
import { useZhlgdAutoLogin } from "@/hooks/use-zhlgd-autologin";
import { isBachelorAccount } from "@/lib/bachelor-account";
import { logger } from "@/lib/logger";
import { isWebViewMessageFromPage } from "@/lib/webview-message-source";
import {
  applyAcademicRefreshResult,
  buildAcademicRefreshScript,
  getAcademicRefreshRun,
  type AcademicRefreshRun,
} from "@/services/academic-refresh";
import {
  clearCourseImportSession,
  registerAcademicAutoRefresh,
  waitForAcademicSession,
} from "@/services/course-import/session-cleanup";
import { useCourseStore } from "@/store/course";
import { useSettingsStore } from "@/store/settings";
import { useUserBindStore } from "@/store/user-bind";

const log = logger.extend("AcademicAutoRefresh");

export function AcademicAutoRefresh() {
  const [section] = useSegments();
  const enabled = useSettingsStore((s) => s.autoRefreshCourses);
  const isBound = useUserBindStore((s) => s.isBound);
  const studentId = useUserBindStore((s) => s.studentId);
  const bachelor = useUserBindStore(isBachelorAccount);
  const origin = useCourseStore((s) => s.importOrigin);
  const termStart = useCourseStore((s) => s.termStart);
  const manualImportActive = useCourseStore((s) => s.manualImportActive);
  const [appState, setAppState] = useState(AppState.currentState);
  const [run, setRun] = useState<AcademicRefreshRun | null>(null);
  const attempted = useRef(false);
  const allowed =
    Platform.OS !== "web" &&
    section === "(tabs)" &&
    appState === "active" &&
    enabled &&
    isBound &&
    !manualImportActive;

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") {
        attempted.current = false;
        void waitForAcademicSession();
      }
      setAppState(state);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!allowed || run || attempted.current) return;
    let active = true;
    void waitForAcademicSession().then(() => {
      if (!active || attempted.current || AppState.currentState !== "active")
        return;
      const nextRun = getAcademicRefreshRun();
      if (!nextRun) return;
      attempted.current = true;
      setRun(nextRun);
    });
    return () => {
      active = false;
    };
  }, [allowed, bachelor, origin, run, studentId, termStart]);

  const finish = useCallback(() => setRun(null), []);
  if (
    run &&
    (!allowed ||
      run.studentId !== studentId ||
      (!bachelor && run.tasks.some((task) => task.type !== "course")))
  ) {
    setRun(null);
    return null;
  }
  return run ? <RefreshWebView run={run} onFinish={finish} /> : null;
}

function RefreshWebView({
  run,
  onFinish,
}: {
  run: AcademicRefreshRun;
  onFinish: () => void;
}) {
  const webview = useRef<WebView>(null);
  const closed = useRef<Promise<void> | null>(null);
  const mounted = useRef(false);
  const currentUrl = useRef("");
  const injectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const injected = useRef(-1);
  const completed = useRef(-1);
  const [index, setIndex] = useState(0);
  const task = run.tasks[index];

  const stop = useCallback(() => {
    if (closed.current) return closed.current;
    if (injectTimer.current) clearTimeout(injectTimer.current);
    webview.current?.stopLoading();
    webview.current?.clearCache(true);
    closed.current = clearCourseImportSession();
    return closed.current;
  }, []);

  const finish = useCallback(() => {
    void stop().then(() => {
      if (mounted.current) onFinish();
    });
  }, [onFinish, stop]);

  useLayoutEffect(() => {
    mounted.current = true;
    const unregister = registerAcademicAutoRefresh(() => {
      finish();
      return stop();
    });
    return () => {
      mounted.current = false;
      unregister();
      void stop();
    };
  }, [finish, stop]);

  const { onLoadEnd: autoLoginOnLoadEnd, onMessage: autoLoginOnMessage } =
    useZhlgdAutoLogin(webview, {
      silent: true,
      onPasswordError: finish,
      onInteractionRequired: finish,
      onCredentialsUnavailable: finish,
    });

  const completeTask = useCallback(
    (reason: string) => {
      if (closed.current || completed.current === index) return;
      completed.current = index;
      if (injectTimer.current) clearTimeout(injectTimer.current);
      log.info("finished", { type: task.type, reason });
      if (index + 1 === run.tasks.length) {
        finish();
      } else {
        currentUrl.current = "";
        setIndex(index + 1);
      }
    },
    [finish, index, run.tasks.length, task.type],
  );

  useEffect(() => {
    const timer = setTimeout(() => completeTask("timeout"), task.timeoutMs);
    return () => clearTimeout(timer);
  }, [completeTask, task.timeoutMs]);

  const onLoadEnd = (event: { nativeEvent: { url: string } }) => {
    const { url } = event.nativeEvent;
    if (closed.current || completed.current === index) return;
    currentUrl.current = url;
    autoLoginOnLoadEnd(event);
    if (injected.current === index || !url.startsWith(task.homePrefix)) return;
    if (injectTimer.current) clearTimeout(injectTimer.current);
    injectTimer.current = setTimeout(() => {
      if (
        closed.current ||
        completed.current === index ||
        !currentUrl.current.startsWith(task.homePrefix)
      )
        return;
      injected.current = index;
      webview.current?.injectJavaScript(
        buildAcademicRefreshScript(task, run.studentId),
      );
    }, 1500);
  };

  const onMessage = (event: WebViewMessageEvent) => {
    if (
      closed.current ||
      completed.current === index ||
      autoLoginOnMessage(event)
    )
      return;
    if (
      injected.current !== index ||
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
      completeTask(code);
      return;
    }
    if (
      (task.type === "course" &&
        (message.type === "courses" || message.type === "masterRows")) ||
      (task.type === "exam" && message.type === "examRows") ||
      (task.type === "grade" && message.type === "gradeRows")
    )
      completeTask(
        AppState.currentState === "active" &&
          applyAcademicRefreshResult(task, run.studentId, message)
          ? "success"
          : "result-discarded",
      );
  };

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
          currentUrl.current = event.nativeEvent.url;
          if (
            !currentUrl.current.startsWith(task.homePrefix) &&
            injectTimer.current
          )
            clearTimeout(injectTimer.current);
        }}
        onLoadEnd={onLoadEnd}
        onMessage={onMessage}
        onError={(event) => {
          if (event.nativeEvent.url === currentUrl.current)
            completeTask("load-error");
        }}
        onHttpError={(event) => {
          if (event.nativeEvent.url === currentUrl.current)
            completeTask("http-error");
        }}
        onContentProcessDidTerminate={finish}
        onRenderProcessGone={finish}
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
