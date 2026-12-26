import { Redirect, router, Stack, useLocalSearchParams } from "expo-router";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ActivityIndicator, Text, View } from "react-native";
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Toast from "react-native-toast-message";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import type {
  WebViewErrorEvent,
  WebViewHttpErrorEvent,
} from "react-native-webview/lib/WebViewTypes";

import { StackScreenContent } from "@/components/layout/stack-screen-content";
import { ConfirmSheet } from "@/components/ui/confirm-sheet";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { IS_DEV } from "@/constants/is-dev";
import { useAcademicManualSession } from "@/hooks/use-academic-manual-session";
import { useMarkRouteInteractive } from "@/hooks/use-mark-route-interactive";
import { useZhlgdAutoLogin } from "@/hooks/use-zhlgd-autologin";
import {
  getExamSource,
  isExamSource,
  type ExamSource,
} from "@/lib/exam-account";
import { t as translate, useT } from "@/lib/i18n";
import { logger } from "@/lib/logger";
import { reportError } from "@/lib/report";
import {
  createWebViewScriptError,
  WebViewHttpStatusError,
  WebViewLoadError,
} from "@/lib/webview-error";
import { isWebViewMessageFromPage } from "@/lib/webview-message-source";
import { ACADEMIC_LOGIN_TIMEOUT_MS } from "@/services/academic-session";
import { disposeAcademicWebView } from "@/services/course-import/session-cleanup";
import {
  EXAM_QUERY_TIMEOUT_MS,
  type ExamImportResult,
  isExamRowsMessage,
  normalizeExamRowsMessage,
} from "@/services/exam-import";
import { buildExamScript, getExamPage } from "@/services/exam-webview";
import { createManualExamImport } from "@/services/manual-exam-import";
import { hasSyncedProfile, useUserBindStore } from "@/store/user-bind";

const log = logger.extend("ExamImport");
const PROGRESS_STRIPES = Array.from({ length: 24 }, (_, i) => i);
const PROGRESS_STRIPE_WIDTH = 12;
const PROGRESS_STRIPE_GAP = 10;
const PROGRESS_STRIPE_PERIOD = PROGRESS_STRIPE_WIDTH + PROGRESS_STRIPE_GAP;

export default function ExamImportScreen() {
  useMarkRouteInteractive();
  const params = useLocalSearchParams<{ source?: string }>();
  const detected = useUserBindStore(getExamSource);
  const studentId = useUserBindStore((user) =>
    hasSyncedProfile(user) ? user.studentId : "",
  );
  const source = isExamSource(params.source) ? params.source : detected;
  if (!studentId) return <Redirect href="/" />;
  if (!source) return <Redirect href="/exam" />;
  return (
    <ExamImport
      key={source + studentId}
      studentId={studentId}
      source={source}
    />
  );
}

function leaveImport() {
  if (router.canGoBack()) router.back();
  else router.replace("/exam");
}

function ExamImport({
  studentId,
  source,
}: {
  studentId: string;
  source: ExamSource;
}) {
  const { loginUrl, homePrefix } = getExamPage(source);
  const ready = useAcademicManualSession();
  const t = useT();
  const sourceName = t(
    source === "master" ? "exam.sourceMaster" : "exam.sourceBachelor",
  );
  const webview = useRef<WebView>(null);
  const injected = useRef(false);
  const finished = useRef(false);
  const pendingUrl = useRef("");
  const injectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [applyResult] = useState(() =>
    createManualExamImport(studentId, source),
  );
  const [pending, setPending] = useState<ExamImportResult | null>(null);

  const complete = useCallback(
    (result: ExamImportResult, confirmed = false) => {
      const status = applyResult(result, confirmed);
      if (status === "confirm") {
        setPending(result);
        return;
      }
      Toast.show(
        status === "saved"
          ? {
              type: "success",
              text1: t("exam.importSuccess"),
              text2: t("exam.importSuccessSub", { n: result.exams.length }),
              position: "bottom",
            }
          : {
              type: "error",
              text1: t("exam.importFail"),
              text2: t("exam.fetchUserFailed"),
              position: "bottom",
            },
      );
      leaveImport();
    },
    [applyResult, t],
  );

  const finish = useCallback(
    (result: ExamImportResult | null, message?: string, notify = true) => {
      if (finished.current) return;
      finished.current = true;
      if (injectTimer.current) clearTimeout(injectTimer.current);
      if (queryTimer.current) clearTimeout(queryTimer.current);
      disposeAcademicWebView(webview.current);
      injected.current = false;

      if (result) return complete(result);
      if (notify) {
        Toast.show({
          type: "error",
          text1: t("exam.importFail"),
          text2: message || t("exam.importFailSub"),
          position: "bottom",
        });
      }
      leaveImport();
    },
    [complete, t],
  );

  const {
    onLoadEnd: autoLoginOnLoadEnd,
    onMessage: autoLoginOnMessage,
    sms,
    smsNode,
  } = useZhlgdAutoLogin(webview, {
    onCancel: () => finish(null, t("course.smsCancelled")),
    onPasswordError: () => finish(null, undefined, false),
  });

  const stripeProgress = useSharedValue(0);

  useEffect(() => {
    stripeProgress.value = withRepeat(
      withTiming(1, { duration: 650, easing: Easing.linear }),
      -1,
      false,
    );
  }, [stripeProgress]);

  const stripeStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateX: interpolate(
          stripeProgress.value,
          [0, 1],
          [-PROGRESS_STRIPE_PERIOD, 0],
        ),
      },
    ],
  }));

  useLayoutEffect(() => {
    if (!ready) return;
    const currentWebView = webview.current;
    return () => {
      if (injectTimer.current) clearTimeout(injectTimer.current);
      if (queryTimer.current) clearTimeout(queryTimer.current);
      if (!finished.current) {
        finished.current = true;
        disposeAcademicWebView(currentWebView);
        Toast.show({
          type: "error",
          text1: translate("exam.importFail"),
          text2: translate("exam.importCancelled"),
          position: "bottom",
        });
      }
    };
  }, [ready]);

  useEffect(() => {
    if (!ready || sms.visible) return;
    const timeout = setTimeout(() => {
      if (!injected.current) {
        finish(null, t("exam.importTimeout"));
      }
    }, ACADEMIC_LOGIN_TIMEOUT_MS);
    return () => clearTimeout(timeout);
  }, [ready, sms.visible, finish, t]);

  const handleError = useCallback(
    (event: WebViewErrorEvent) => {
      const { code, description, domain, url } = event.nativeEvent;
      reportError(new WebViewLoadError({ code, description, domain, url }), {
        module: "exam-import",
        webviewErrorDomain: domain,
        webviewUrl: url,
        webviewCode: code,
      });
      finish(null, t("exam.importFailSub"));
    },
    [finish, t],
  );

  const handleHttpError = useCallback(
    (event: WebViewHttpErrorEvent) => {
      const { description, statusCode, url } = event.nativeEvent;
      if (statusCode >= 500) {
        reportError(
          new WebViewHttpStatusError({ description, statusCode, url }),
          {
            module: "exam-import",
            webviewUrl: url,
            webviewStatusCode: statusCode,
          },
        );
      }
      finish(null, t("exam.importFailSub"));
    },
    [finish, t],
  );

  const handleLoadEnd = useCallback(
    (e: { nativeEvent: { url: string } }) => {
      if (finished.current) return;
      autoLoginOnLoadEnd(e);
      if (injected.current) return;

      const url = e.nativeEvent.url;
      if (url.startsWith(homePrefix)) {
        if (injectTimer.current) clearTimeout(injectTimer.current);
        pendingUrl.current = url;
        const script = buildExamScript(source, studentId, {
          fetchUserFailed: t("exam.fetchUserFailed"),
          importTimeout: t("exam.importTimeout"),
        });
        injectTimer.current = setTimeout(() => {
          if (!finished.current && pendingUrl.current.startsWith(homePrefix)) {
            injected.current = true;
            queryTimer.current = setTimeout(
              () => finish(null, t("exam.importTimeout")),
              EXAM_QUERY_TIMEOUT_MS,
            );
            webview.current?.injectJavaScript(script);
          }
        }, 1500);
      }
    },
    [autoLoginOnLoadEnd, finish, studentId, source, homePrefix, t],
  );

  const handleMessage = useCallback(
    (event: WebViewMessageEvent) => {
      if (finished.current || autoLoginOnMessage(event)) return;
      if (
        !injected.current ||
        !pendingUrl.current.startsWith(homePrefix) ||
        !isWebViewMessageFromPage(event.nativeEvent.url, homePrefix)
      )
        return;

      let msg: any;
      try {
        msg = JSON.parse(event.nativeEvent.data);
      } catch {
        return;
      }

      if (msg?.type === "debug") {
        log.debug(msg.message);
        return;
      }

      if (msg?.type === "error") {
        if (msg.code === "SESSION_UNVERIFIED") {
          finish(null, t("exam.unverifiedSource", { source: sourceName }));
          return;
        }
        const err = createWebViewScriptError(msg);
        reportError(err, {
          module: "exam-import",
          webviewErrorCode: msg.code,
          webviewErrorName: msg.name,
          webviewErrorMessage: msg.message,
          webviewErrorStack: msg.stack,
          webviewUrl: msg.url,
        });
        finish(null, msg.message);
        return;
      }

      if (msg?.type === "examRows") {
        const result = isExamRowsMessage(msg)
          ? normalizeExamRowsMessage(msg, source)
          : null;
        finish(result, t("exam.fetchUserFailed"));
      }
    },
    [autoLoginOnMessage, finish, source, sourceName, homePrefix, t],
  );

  if (pending) {
    return (
      <StackScreenContent>
        <Stack.Screen options={{ title: t("exam.importTitle") }} />
        <ConfirmSheet
          visible
          title={t("exam.emptySwitchTitle", { source: sourceName })}
          description={t("exam.emptySwitchDesc")}
          confirmText={t("exam.switchAnyway")}
          onClose={leaveImport}
          onConfirm={() => complete(pending, true)}
        />
      </StackScreenContent>
    );
  }

  return (
    <StackScreenContent>
      <View style={{ flex: 1 }}>
        <Stack.Screen options={{ title: t("exam.importTitle") }} />
        {ready && (
          <WebView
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
            onLoadStart={(event) => {
              pendingUrl.current = event.nativeEvent.url;
              if (pendingUrl.current.startsWith(homePrefix)) return;
              if (injected.current) {
                finish(null, t("exam.importFailSub"));
              } else if (injectTimer.current) {
                clearTimeout(injectTimer.current);
              }
            }}
            onLoadEnd={handleLoadEnd}
            onError={handleError}
            onHttpError={handleHttpError}
            onMessage={handleMessage}
            ref={webview}
          />
        )}
        <View
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            backgroundColor: "rgba(0,0,0,0.72)",
          }}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
        >
          <View
            style={{
              flex: 1,
              justifyContent: "center",
              alignItems: "center",
              paddingHorizontal: 28,
            }}
          >
            <View
              style={{
                width: "100%",
                maxWidth: 320,
                borderRadius: 8,
                backgroundColor: "white",
                paddingHorizontal: 18,
                paddingBottom: 12,
                paddingTop: 28,
                alignItems: "center",
                shadowColor: "#000",
                shadowOffset: { width: 0, height: 8 },
                shadowOpacity: 0.22,
                shadowRadius: 18,
                elevation: 10,
              }}
            >
              <View
                style={{
                  position: "absolute",
                  top: -28,
                  width: 56,
                  height: 56,
                  borderRadius: 28,
                  backgroundColor: "white",
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <IconSymbol name="assignment" size={30} color="#111827" />
              </View>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 10,
                  marginBottom: 10,
                }}
              >
                <ActivityIndicator size="small" color="#178f8b" />
                <Text
                  style={{
                    fontSize: 16,
                    fontWeight: "500",
                    color: "#111827",
                  }}
                >
                  {t("exam.importingWait")}
                </Text>
              </View>
              <View
                style={{
                  width: "100%",
                  height: 6,
                  overflow: "hidden",
                  backgroundColor: "#4b5563",
                }}
              >
                <Animated.View
                  style={[
                    {
                      position: "absolute",
                      top: -9,
                      left: 0,
                      height: 24,
                      flexDirection: "row",
                    },
                    stripeStyle,
                  ]}
                >
                  {PROGRESS_STRIPES.map((stripe) => (
                    <View
                      key={stripe}
                      style={{
                        width: PROGRESS_STRIPE_WIDTH,
                        height: 28,
                        marginRight: PROGRESS_STRIPE_GAP,
                        backgroundColor: "#111827",
                        opacity: 0.5,
                        transform: [{ rotate: "30deg" }],
                      }}
                    />
                  ))}
                </Animated.View>
              </View>
            </View>
          </View>
        </View>
        {smsNode}
      </View>
    </StackScreenContent>
  );
}
