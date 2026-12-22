import { StackScreenContent } from "@/components/layout/stack-screen-content";
import { IS_DEV } from "@/constants/is-dev";
import { useAcademicManualSession } from "@/hooks/use-academic-manual-session";
import { useMarkRouteInteractive } from "@/hooks/use-mark-route-interactive";
import { useZhlgdAutoLogin } from "@/hooks/use-zhlgd-autologin";
import { useT } from "@/lib/i18n";
import { logger } from "@/lib/logger";
import { reportError } from "@/lib/report";
import { isWebViewMessageFromPage } from "@/lib/webview-message-source";
import { disposeAcademicWebView } from "@/services/course-import/session-cleanup";
import {
  isRecoverableTalentRootError,
  TALENT_APP_URL,
  TALENT_CAS_URL,
  TALENT_HOST,
  TALENT_ROOT_URL,
  TALENT_SCRIPT,
  type TalentLoginFailure,
} from "@/services/talent";
import { useOnboardingStore } from "@/store/onboarding";
import {
  needsProfileSync,
  type StudentProfile,
  useUserBindStore,
} from "@/store/user-bind";
import CookieManager from "@preeternal/react-native-cookie-manager";
import { router, Stack } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import Toast from "react-native-toast-message";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import type {
  WebViewErrorEvent,
  WebViewHttpErrorEvent,
} from "react-native-webview/lib/WebViewTypes";

const DIAGNOSTIC_ENDPOINTS = [
  "loginUser",
  "studentInfo",
  "colleges",
  "education",
  "talentPage",
  "casPage",
] as const;
const DIAGNOSTIC_KINDS = [
  "http",
  "invalid-json",
  "invalid-response",
  "network",
  "load",
] as const;
const DIAGNOSTIC_REASONS = [
  "session-timeout",
  "student-response",
  "expand-field",
  "student-fields",
  "student-parsing",
] as const;
const RESPONSE_TYPES = [
  "undefined",
  "null",
  "array",
  "object",
  "string",
  "number",
  "boolean",
] as const;

function createBindErrorReporter(
  report: (error: Error, context: Record<string, unknown>) => void,
) {
  const reported = new Set<string>();
  return (raw: unknown) => {
    if (!raw || typeof raw !== "object") return;
    const candidate = raw as Record<string, unknown>;
    const endpoint = DIAGNOSTIC_ENDPOINTS.find(
      (value) => value === candidate.endpoint,
    );
    const kind = DIAGNOSTIC_KINDS.find((value) => value === candidate.kind);
    if (!endpoint || !kind) return;
    const key = kind === "network" ? `${endpoint}:network` : endpoint;
    if (reported.has(key)) return;
    reported.add(key);

    const context: Record<string, unknown> = { module: "bind", endpoint, kind };
    for (const key of ["statusCode", "attempt", "code"]) {
      const value = candidate[key];
      if (typeof value === "number" && Number.isSafeInteger(value)) {
        context[key] = value;
      }
    }
    const reason = DIAGNOSTIC_REASONS.find(
      (value) => value === candidate.reason,
    );
    if (reason) context.reason = reason;
    for (const key of ["responseType", "dataType", "expandFieldType"]) {
      const value = RESPONSE_TYPES.find((value) => value === candidate[key]);
      if (value) context[key] = value;
    }
    if (typeof candidate.status === "boolean")
      context.status = candidate.status;
    const error = new Error(`Bind ${endpoint}: ${kind}`);
    if (kind === "network") {
      Object.assign(error, { code: "NETWORK_FAILURE" });
    } else if (kind === "load") {
      error.name = "WebViewLoadError";
      Object.assign(error, { code: context.code });
      if (candidate.domain === "NSURLErrorDomain") {
        Object.assign(error, { domain: "NSURLErrorDomain" });
        context.domain = "NSURLErrorDomain";
      }
    }
    report(error, context);
  };
}

function getLoginPage(url?: string) {
  if (!url) return;
  try {
    const host = new URL(url).hostname;
    if (host === TALENT_HOST) return "talentPage";
    if (host === "zhlgd.whut.edu.cn") return "casPage";
  } catch {}
}

function parseProfile(msg: Record<string, unknown>): StudentProfile | null {
  const { studentId, name, cardId, college, eduLevel } = msg;
  if (
    typeof studentId !== "string" ||
    !studentId.trim() ||
    typeof name !== "string" ||
    typeof cardId !== "string" ||
    typeof college !== "string" ||
    typeof eduLevel !== "string"
  )
    return null;
  return {
    studentId: studentId.trim(),
    studentName: name,
    cardId,
    college,
    eduLevel,
  };
}

export default function BindScreen() {
  useMarkRouteInteractive();
  const t = useT();
  const webview = useRef<WebView>(null);
  const [legacyUsername] = useState(() => {
    const user = useUserBindStore.getState();
    return needsProfileSync(user) ? user.studentId : "";
  });
  const ready = useAcademicManualSession({ clearCookies: !!legacyUsername });
  const autoLogin = useZhlgdAutoLogin(webview, {
    onCancel: () => router.back(),
  });
  const [webviewAttempt, setWebviewAttempt] = useState({
    id: 0,
    uri: TALENT_CAS_URL,
  });
  const activeAttemptId = useRef(0);
  const pendingCredentials = useRef<{
    username: string;
    password: string;
  } | null>(null);
  const flowFinished = useRef(false);
  const preserveSession = useRef(false);
  const screenActive = useRef(true);
  const reportBindError = useRef(createBindErrorReporter(reportError)).current;

  const setWebviewRef = useCallback((view: WebView | null) => {
    if (!view) disposeAcademicWebView(webview.current);
    webview.current = view;
  }, []);

  const handleLoadEnd = useCallback(
    (event: { nativeEvent: { url: string } }) => {
      if (
        !screenActive.current ||
        webviewAttempt.id !== activeAttemptId.current ||
        flowFinished.current
      )
        return;
      if (legacyUsername) autoLogin.onLoadEnd(event);
      if (!legacyUsername || event.nativeEvent.url.startsWith(TALENT_ROOT_URL))
        webview.current?.injectJavaScript(TALENT_SCRIPT);
    },
    [webviewAttempt.id, legacyUsername, autoLogin],
  );

  useEffect(() => {
    screenActive.current = true;
    return () => {
      screenActive.current = false;
      if (!preserveSession.current) {
        CookieManager.clearAll(true).catch(() => {});
      }
    };
  }, []);

  const handleFailure = () => {
    if (flowFinished.current) return;
    flowFinished.current = true;
    Toast.show({
      type: "error",
      text1: t("user.bindFailed"),
      text2: t("user.bindFailedSub"),
      position: "bottom",
    });
    if (router.canGoBack()) router.back();
  };

  const recoverAppEntry = (failure: TalentLoginFailure) => {
    // 忽略旧 WebView 的延迟回调
    if (
      !screenActive.current ||
      webviewAttempt.id !== activeAttemptId.current ||
      flowFinished.current
    )
      return true;
    if (webviewAttempt.id !== 0 || !isRecoverableTalentRootError(failure))
      return false;

    // 重建 WebView，清除内置错误页
    activeAttemptId.current += 1;
    logger.extend("Bind").info("Recovering talent root 404", {
      attempt: activeAttemptId.current,
    });
    setWebviewAttempt({
      id: activeAttemptId.current,
      uri: TALENT_APP_URL,
    });
    return true;
  };

  const onError = (event: WebViewErrorEvent) => {
    if (recoverAppEntry(event.nativeEvent)) {
      event.preventDefault();
      return;
    }
    const { url } = event.nativeEvent;
    const endpoint = getLoginPage(url);
    if (endpoint) {
      reportBindError({
        endpoint,
        kind: "load",
        code: event.nativeEvent.code,
        domain: event.nativeEvent.domain,
        attempt: webviewAttempt.id,
      });
      handleFailure();
    }
  };

  const onHttpError = (event: WebViewHttpErrorEvent) => {
    if (recoverAppEntry(event.nativeEvent)) return;
    const { url, statusCode } = event.nativeEvent;
    const endpoint = getLoginPage(url);
    if (endpoint && statusCode >= 400) {
      reportBindError({
        endpoint,
        kind: "http",
        statusCode,
        attempt: webviewAttempt.id,
      });
      handleFailure();
    }
  };

  const onMessage = async (event: WebViewMessageEvent) => {
    if (!screenActive.current || webviewAttempt.id !== activeAttemptId.current)
      return;
    if (legacyUsername && autoLogin.onMessage(event)) return;
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === "diagnostic") {
        reportBindError(msg);
      } else if (flowFinished.current) {
        return;
      } else if (msg.type === "bindingFailed") {
        handleFailure();
      } else if (msg.type === "credentials") {
        pendingCredentials.current = {
          username: msg.username,
          password: msg.password,
        };
      } else if (msg.type === "profileUnavailable") {
        if (legacyUsername) return handleFailure();
        flowFinished.current = true;
        preserveSession.current = true;
        useOnboardingStore.getState().reset();
        Toast.show({
          type: "info",
          text1: t("user.bindProfileUnavailable"),
          text2: t("user.bindProfileUnavailableSub"),
          position: "bottom",
        });
        router.replace({
          pathname: "/onboarding",
          params: { step: "setup" },
        });
      } else if (msg.type === "info") {
        const profile = parseProfile(msg);
        if (
          !profile ||
          !isWebViewMessageFromPage(event.nativeEvent.url, TALENT_ROOT_URL)
        )
          return handleFailure();
        if (legacyUsername) {
          if (
            !useUserBindStore
              .getState()
              .verifyStudentId(legacyUsername, profile)
          )
            return handleFailure();
          flowFinished.current = true;
          router.back();
          return;
        }
        if (!pendingCredentials.current) {
          reportError(new Error("Bind credentials unavailable"), {
            module: "bind",
          });
          handleFailure();
          return;
        }
        flowFinished.current = true;
        // 保存完成前保留会话，避免页面卸载时提前清除 Cookie
        preserveSession.current = true;
        const { username, password } = pendingCredentials.current;

        try {
          await useUserBindStore.getState().bind(username, password, profile);
        } catch (error) {
          reportError(error, { module: "bind" });
          if (!screenActive.current) {
            CookieManager.clearAll(true).catch(() => {});
            return;
          }
          preserveSession.current = false;
          flowFinished.current = false;
          handleFailure();
          return;
        }
        if (!screenActive.current) return;

        Toast.show({
          type: "success",
          text1: t("user.bindSuccess"),
          text2: t("user.bindSuccessSub", { username }),
          position: "bottom",
        });

        router.back();
      }
    } catch (e) {
      reportError(e, { module: "bind" });
    }
  };

  return (
    <StackScreenContent>
      <View style={{ flex: 1 }}>
        <Stack.Screen
          options={{
            title: legacyUsername
              ? t("user.profileSyncTitle")
              : t("user.bindScreenTitle"),
          }}
        />

        {ready && (
          <WebView
            key={webviewAttempt.id}
            ref={setWebviewRef}
            source={{ uri: webviewAttempt.uri }}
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
            onLoadEnd={handleLoadEnd}
            onMessage={onMessage}
            onError={onError}
            onHttpError={onHttpError}
          />
        )}
        {legacyUsername ? autoLogin.smsNode : null}
      </View>
    </StackScreenContent>
  );
}
