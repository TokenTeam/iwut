import * as Sentry from "@sentry/react-native";

import { SENTRY_DSN } from "@/constants/api";
import { isNetworkError } from "@/lib/network-error";
import { useTelemetryStore } from "@/store/telemetry";

Sentry.init({
  dsn: SENTRY_DSN,
  enableAutoSessionTracking: false,
  tracesSampleRate: 0,
  enabled: !__DEV__ && useTelemetryStore.getState().enabled,
  autoInitializeNativeSdk: false,
  enableNative: !__DEV__,
  enableNativeCrashHandling: !__DEV__,
  enableNdk: !__DEV__,
  enableTombstone: !__DEV__,
  environment: Updates.channel ?? "development",
  integrations: [
    Sentry.feedbackIntegration({
      showBranding: true,
      showName: false,
      showEmail: true,
      isEmailRequired: false,
      shouldValidateEmail: true,
      enableScreenshot: false,
      formTitle: t("feedback.formTitle"),
      emailLabel: t("feedback.emailLabel"),
      emailPlaceholder: t("feedback.emailPlaceholder"),
      messageLabel: t("feedback.messageLabel"),
      messagePlaceholder: t("feedback.messagePlaceholder"),
      isRequiredLabel: t("feedback.required"),
      submitButtonLabel: t("feedback.submit"),
      cancelButtonLabel: t("common.cancel"),
      successMessageText: t("feedback.success"),
      errorTitle: t("feedback.errorTitle"),
      formError: t("feedback.formError"),
      emailError: t("feedback.emailError"),
      genericError: t("feedback.genericError"),
    }),
  ],
  beforeSend(event, hint) {
    if (!useTelemetryStore.getState().enabled) return null;
    if (isNetworkError(hint.originalException)) return null;

    const isNetworkException = event.exception?.values?.some((exception) =>
      isNetworkError({ name: exception.type, message: exception.value }),
    );

    return isNetworkException ? null : event;
  },
  beforeBreadcrumb(breadcrumb) {
    return useTelemetryStore.getState().enabled ? breadcrumb : null;
  },
});

/* eslint-disable import/first */
import "@/lib/i18n/bootstrap";
import Feather from "@expo/vector-icons/Feather";
import Ionicons from "@expo/vector-icons/Ionicons";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useFonts } from "expo-font";
import { Observe, ObserveRoot } from "expo-observe";
import { ThemeProvider, router, useCanGoBack, useSegments } from "expo-router";
import { Stack } from "expo-router/stack";
import { StatusBar } from "expo-status-bar";
import * as Updates from "expo-updates";
import { useEffect, useLayoutEffect, useRef } from "react";
import { AppState, Appearance, Platform, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import "react-native-reanimated";
import {
  SafeAreaProvider,
  initialWindowMetrics,
} from "react-native-safe-area-context";
import Toast from "react-native-toast-message";

import { AcademicAutoRefresh } from "@/components/layout/academic-auto-refresh";
import { NotificationNavigation } from "@/components/layout/notification-navigation";
import { SplashReveal } from "@/components/layout/splash-reveal";
import { AppBlurTargetProvider } from "@/components/ui/app-blur-target";
import { UpdateModal } from "@/components/ui/update-modal";
import { Colors, Themes } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useStartup } from "@/hooks/use-startup";
import { refreshSystemLocale, t } from "@/lib/i18n";
import { logger } from "@/lib/logger";
import { reportError } from "@/lib/report";
import { cleanExpiredExports } from "@/lib/sharing";
import { predictiveBack } from "@/modules/predictive-back";
import {
  clearSyncedCalendarData,
  syncCoursesToCalendar,
} from "@/services/calendar-sync";
import { syncCourseDnd } from "@/services/course-dnd";
import {
  scheduleWeeklyReminders,
  showUpcomingLiveActivity,
  syncBackgroundRefresh,
} from "@/services/course-notification";
import { syncWidgetData } from "@/services/widget-sync";
import { useAnnouncementStore } from "@/store/announcements";
import { useCourseStore } from "@/store/course";
import { useExamStore } from "@/store/exam";
import { useOnboardingStore } from "@/store/onboarding";
import { useSettingsStore } from "@/store/settings";
import { useThemeStore } from "@/store/theme";
import { useUpdateStore } from "@/store/update";
import { useUserBindStore } from "@/store/user-bind";

import "../global.css";
/* eslint-enable import/first */

export const unstable_settings = {
  anchor: "(tabs)",
};

Observe.configure({
  environment: Updates.channel ?? "development",
  dispatchingEnabled: !__DEV__,
  integrations: {
    "expo-router": true,
  },
});

function RootLayout() {
  const colorScheme = useColorScheme();
  const themeMode = useThemeStore((s) => s.themeMode);
  const [firstSegment, activeTab] = useSegments();
  const canGoBack = useCanGoBack();
  const predictiveBackEnabled = useSettingsStore(
    (s) => s.predictiveBackEnabled,
  );
  const rootBack =
    firstSegment === "(tabs)" && !canGoBack ? predictiveBackEnabled : null;
  const previewBack =
    predictiveBackEnabled && canGoBack && firstSegment === "(pages)";

  useLayoutEffect(() => {
    if (predictiveBack?.configure) {
      void predictiveBack.configure(rootBack === true, previewBack);
    } else {
      void predictiveBack?.setRootEnabled(rootBack);
    }
  }, [rootBack, previewBack]);

  const onboardingCompleted = useOnboardingStore((s) => s.completed);
  const completeOnboarding = useOnboardingStore((s) => s.complete);
  const isBound = useUserBindStore((s) => s.isBound);
  const courseCount = useCourseStore((s) => s.courses.length);
  const isFirstMount = useRef(true);
  const [fontsLoaded, fontError] = useFonts({
    ...Ionicons.font,
    ...MaterialIcons.font,
    ...Feather.font,
  });
  const { onRootLayout, released, ready, reveal } = useStartup({
    assetsReady: fontsLoaded || !!fontError,
    routeReady: firstSegment !== undefined,
    inTabs: firstSegment === "(tabs)",
    activeTab: activeTab ?? "index",
    needsOnboarding: !onboardingCompleted && !isBound && courseCount === 0,
  });

  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false;
      if (themeMode === "system") return;
    }
    Appearance.setColorScheme(
      themeMode === "system" ? "unspecified" : themeMode,
    );
  }, [themeMode]);

  useEffect(() => {
    if (!released) return;
    void useAnnouncementStore.getState().fetch();
    void useUpdateStore.getState().check();
  }, [released]);

  const widgetChanged = useRef(false);
  useEffect(() => {
    if (!ready) return;
    const idle = requestIdleCallback(
      () => {
        // 启动期间的课程变更交给后续的订阅同步
        if (!widgetChanged.current) void syncWidgetData().catch(() => {});
        cleanExpiredExports();
      },
      { timeout: 3000 },
    );
    return () => cancelIdleCallback(idle);
  }, [ready]);

  useEffect(() => {
    const inOnboarding = firstSegment === "onboarding";
    const isSetupSideRoute =
      firstSegment === "browser" || firstSegment === "(pages)";

    if (
      !onboardingCompleted &&
      (isBound || courseCount > 0) &&
      !inOnboarding &&
      !isSetupSideRoute
    ) {
      completeOnboarding();
      return;
    }

    if (!onboardingCompleted && !inOnboarding && !isSetupSideRoute) {
      router.replace("/onboarding");
      return;
    }

    if (onboardingCompleted && inOnboarding) {
      router.replace("/");
    }
  }, [
    completeOnboarding,
    courseCount,
    isBound,
    onboardingCompleted,
    firstSegment,
  ]);

  useEffect(() => {
    scheduleWeeklyReminders().catch(() => {});
    void syncBackgroundRefresh();
  }, []);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    const sync = () => {
      void syncCourseDnd().catch((error) =>
        reportError(error, { module: "course-dnd", action: "sync" }),
      );
    };
    sync();
    const unsubscribeCourse = useCourseStore.subscribe((state, previous) => {
      if (
        state.courses !== previous.courses ||
        state.termStart !== previous.termStart
      )
        sync();
    });
    const unsubscribeSettings = useSettingsStore.subscribe(
      (state, previous) => {
        if (
          state.courseDnd !== previous.courseDnd ||
          state.language !== previous.language
        )
          sync();
      },
    );
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") sync();
    });
    return () => {
      unsubscribeCourse();
      unsubscribeSettings();
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    let previousState = AppState.currentState;
    const sub = AppState.addEventListener("change", (state) => {
      logger.debug("AppState changed", { from: previousState, to: state });
      const resumed = previousState !== "active" && state === "active";
      previousState = state;
      if (!resumed) return;
      void syncBackgroundRefresh({ retryOnly: true });
      if (Platform.OS === "ios") {
        showUpcomingLiveActivity().catch(() => {});
      }
      if (Platform.OS === "android") {
        refreshSystemLocale();
      }
      if (!released) return;
      void useAnnouncementStore.getState().fetch();
      void useUpdateStore.getState().check();
    });
    return () => sub.remove();
  }, [released]);

  useEffect(() => {
    let reminderTimer: ReturnType<typeof setTimeout> | null = null;
    let changes = { course: false, exam: false };
    const refreshReminders = (source: keyof typeof changes) => {
      changes[source] = true;
      if (reminderTimer) clearTimeout(reminderTimer);
      reminderTimer = setTimeout(() => {
        reminderTimer = null;
        void scheduleWeeklyReminders(changes).catch(() => {});
        changes = { course: false, exam: false };
      }, 400);
    };

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const unsub = useCourseStore.subscribe((state, prev) => {
      if (
        state.courses !== prev.courses ||
        state.termStart !== prev.termStart
      ) {
        refreshReminders("course");
        widgetChanged.current = true;
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          debounceTimer = null;
          syncWidgetData().catch(() => {});
          if (useSettingsStore.getState().calendarSync) {
            const ids = useSettingsStore.getState().syncedCalendarIds;
            if (!state.termStart || state.courses.length === 0) {
              clearSyncedCalendarData().catch(() => {});
            } else {
              syncCoursesToCalendar(ids.length > 0 ? ids : undefined).catch(
                () => {},
              );
            }
          }
        }, 400);
      }
    });
    const unsubExam = useExamStore.subscribe((state, prev) => {
      if (state.exams !== prev.exams) refreshReminders("exam");
    });
    return () => {
      if (reminderTimer) clearTimeout(reminderTimer);
      if (debounceTimer) clearTimeout(debounceTimer);
      unsub();
      unsubExam();
    };
  }, []);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <AppBlurTargetProvider>
        <GestureHandlerRootView
          style={{
            flex: 1,
            backgroundColor:
              Colors[colorScheme === "dark" ? "dark" : "light"].background,
          }}
          onLayout={onRootLayout}
        >
          <AcademicAutoRefresh />
          <NotificationNavigation />
          <View
            style={{
              flex: 1,
              backgroundColor:
                Colors[colorScheme === "dark" ? "dark" : "light"].background,
            }}
          >
            <ThemeProvider
              value={Themes[colorScheme === "dark" ? "dark" : "default"]}
            >
              <Stack
                screenOptions={{
                  headerBackButtonDisplayMode: "minimal",
                }}
              >
                <Stack.Screen
                  name="onboarding"
                  options={{ headerShown: false }}
                />
                <Stack.Screen
                  name="(tabs)"
                  options={{
                    headerShown: false,
                    contentStyle: { backgroundColor: "transparent" },
                  }}
                />
              </Stack>
              <StatusBar style="auto" />
              <Toast />
              {ready && <UpdateModal />}
            </ThemeProvider>
          </View>
          {reveal && <SplashReveal {...reveal} />}
        </GestureHandlerRootView>
      </AppBlurTargetProvider>
    </SafeAreaProvider>
  );
}

const ObservedRootLayout = ObserveRoot.wrap(RootLayout);

export default __DEV__ ? ObservedRootLayout : Sentry.wrap(ObservedRootLayout);
