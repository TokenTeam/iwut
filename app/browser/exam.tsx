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
import { t as translate, useT } from "@/lib/i18n";
import { logger } from "@/lib/logger";
import { reportError } from "@/lib/report";
import {
  createWebViewScriptError,
  WebViewHttpStatusError,
  WebViewLoadError,
} from "@/lib/webview-error";
import { isWebViewMessageFromPage } from "@/lib/webview-message-source";
import {
  type AcademicSystem,
  ACADEMIC_LOGIN_TIMEOUT_MS,
} from "@/services/academic-session";
import { disposeAcademicWebView } from "@/services/course-import/session-cleanup";
import type { ExamImportResult } from "@/services/exam-import/parser";
import {
  EXAM_QUERY_TIMEOUT_MS,
  normalizeExamImportMessage,
  buildExamFetchScript,
  getExamImportPage,
} from "@/services/exam-import/webview-import";
import { useExamStore } from "@/store/exam";
import { hasSyncedProfile, useUserBindStore } from "@/store/user-bind";

const log = logger.extend("ExamImport");
const PROGRESS_STRIPES = Array.from({ length: 24 }, (_, i) => i);
const PROGRESS_STRIPE_WIDTH = 12;
const PROGRESS_STRIPE_GAP = 10;
const PROGRESS_STRIPE_PERIOD = PROGRESS_STRIPE_WIDTH + PROGRESS_STRIPE_GAP;

export default function ExamImportScreen() {
  useMarkRouteInteractive();
  const { source } = useLocalSearchParams<{ source?: string }>();
  const studentId = useUserBindStore((user) =>
    hasSyncedProfile(user) ? user.studentId : "",
  );
  if (!studentId) return <Redirect href="/" />;
  if (source !== "bachelor" && source !== "master")
    return <Redirect href="/exam" />;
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
  source: AcademicSystem;
}) {
  const { loginUrl, homePrefix } = getExamImportPage(source);
  const ready = useAcademicManualSession();
  const t = useT();
  const webview = useRef<WebView>(null);
  const injected = useRef(false);
  const finished = useRef(false);
  const pendingUrl = useRef("");
  const injectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [snapshot] = useState(useExamStore.getState);
  const [pending, setPending] = useState<ExamImportResult | null>(null);

  const stopQuery = useCallback((view = webview.current) => {
    if (finished.current) return false;
    finished.current = true;
    if (injectTimer.current) clearTimeout(injectTimer.current);
    if (queryTimer.current) clearTimeout(queryTimer.current);
    disposeAcademicWebView(view);
    return true;
  }, []);

  const handleFailure = useCallback(
    (message?: string | null) => {
      if (!stopQuery()) return;
      if (message !== null) {
        Toast.show({
          type: "error",
          text1: t("exam.importFail"),
          text2: message || t("exam.importFailSub"),
          position: "bottom",
        });
      }
      leaveImport();
    },
    [stopQuery, t],
  );

  const saveResult = useCallback(
    (result: ExamImportResult) => {
      const user = useUserBindStore.getState();
      if (
        !hasSyncedProfile(user) ||
        user.studentId !== studentId ||
        snapshot !== useExamStore.getState()
      ) {
        Toast.show({
          type: "error",
          text1: t("exam.importFail"),
          text2: t("exam.importCancelled"),
          position: "bottom",
        });
        leaveImport();
        return;
      }
      snapshot.setExamData({ ...result, studentId, importSource: source });
      Toast.show({
        type: "success",
        text1: t("exam.importSuccess"),
        text2: t("exam.importSuccessSub", { n: result.exams.length }),
        position: "bottom",
      });
      leaveImport();
    },
    [snapshot, studentId, source, t],
  );

  const handleResult = useCallback(
    (message: unknown) => {
      const result = normalizeExamImportMessage(source, message);
      if (!result) return handleFailure(t("exam.fetchUserFailed"));
      if (!stopQuery()) return;
      if (
        snapshot.studentId === studentId &&
        snapshot.importSource !== source &&
        (snapshot.exams.length || snapshot.notArranged.length) &&
        !result.exams.length &&
        !result.notArranged.length
      ) {
        setPending(result);
        return;
      }
      saveResult(result);
    },
    [handleFailure, saveResult, snapshot, source, stopQuery, studentId, t],
  );

  const {
    onLoadEnd: autoLoginOnLoadEnd,
    onMessage: autoLoginOnMessage,
    sms,
    smsNode,
  } = useZhlgdAutoLogin(webview, {
    onCancel: () => handleFailure(t("course.smsCancelled")),
    onPasswordError: () => handleFailure(null),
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
      if (stopQuery(currentWebView)) {
        Toast.show({
          type: "error",
          text1: translate("exam.importFail"),
          text2: translate("exam.importCancelled"),
          position: "bottom",
        });
      }
    };
  }, [ready, stopQuery]);

  useEffect(() => {
    if (!ready || sms.visible || pending) return;
    const timeout = setTimeout(() => {
      if (!injected.current) {
        handleFailure(t("exam.importTimeout"));
      }
    }, ACADEMIC_LOGIN_TIMEOUT_MS);
    return () => clearTimeout(timeout);
  }, [ready, sms.visible, pending, handleFailure, t]);

  const handleError = useCallback(
    (event: WebViewErrorEvent) => {
      const { code, description, domain, url } = event.nativeEvent;
      reportError(new WebViewLoadError({ code, description, domain, url }), {
        module: "exam-import",
        webviewErrorDomain: domain,
        webviewUrl: url,
        webviewCode: code,
      });
      handleFailure(t("exam.importFailSub"));
    },
    [handleFailure, t],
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
      handleFailure(t("exam.importFailSub"));
    },
    [handleFailure, t],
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
        const script = buildExamFetchScript(source, studentId, {
          fetchUserFailed: t("exam.fetchUserFailed"),
          importTimeout: t("exam.importTimeout"),
        });
        injectTimer.current = setTimeout(() => {
          if (!finished.current && pendingUrl.current.startsWith(homePrefix)) {
            injected.current = true;
            queryTimer.current = setTimeout(
              () => handleFailure(t("exam.importTimeout")),
              EXAM_QUERY_TIMEOUT_MS,
            );
            webview.current?.injectJavaScript(script);
          }
        }, 1500);
      }
    },
    [autoLoginOnLoadEnd, handleFailure, studentId, source, homePrefix, t],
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
          handleFailure(t("exam.unverifiedSource"));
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
        handleFailure(msg.message);
        return;
      }

      if (msg?.type === "examRows") handleResult(msg);
    },
    [autoLoginOnMessage, handleFailure, handleResult, homePrefix, t],
  );

  return (
    <StackScreenContent>
      <Stack.Screen options={{ title: t("exam.importTitle") }} />
      {pending ? (
        <ConfirmSheet
          visible
          destructive
          title={t("exam.emptyImportTitle")}
          description={t("exam.emptyImportDesc")}
          onClose={leaveImport}
          onConfirm={() => saveResult(pending)}
        />
      ) : (
        <View style={{ flex: 1 }}>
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
                  handleFailure(t("exam.importFailSub"));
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
      )}
    </StackScreenContent>
  );
}
