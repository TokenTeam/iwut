import * as Sentry from "@sentry/react-native";

import { SENTRY_DSN } from "@/constants/api";
import { isNetworkError } from "@/lib/network-error";
import { syncObserveConsent, useTelemetryStore } from "@/store/telemetry";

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
import { ThemeProvider, useCanGoBack, useSegments } from "expo-router";
import { Stack } from "expo-router/stack";
import { StatusBar } from "expo-status-bar";
import * as Updates from "expo-updates";
import { useEffect, useLayoutEffect, useRef } from "react";
import { Appearance, View } from "react-native";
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
import { useAppRefresh } from "@/hooks/use-app-refresh";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useCourseDnd } from "@/hooks/use-course-dnd";
import { useCourseSync } from "@/hooks/use-course-sync";
import { useOnboardingRedirect } from "@/hooks/use-onboarding-redirect";
import { useStartup } from "@/hooks/use-startup";
import { t } from "@/lib/i18n";
import { logLocalInfo } from "@/lib/logger";
import { predictiveBack } from "@/modules/predictive-back";
import { useSettingsStore } from "@/store/settings";
import { useThemeStore } from "@/store/theme";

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
void syncObserveConsent(useTelemetryStore.getState().enabled).catch(() => {
  logLocalInfo("Telemetry", "Failed to sync Observe consent on startup");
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

  const needsOnboarding = useOnboardingRedirect(firstSegment);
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
    needsOnboarding,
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

  useAppRefresh(released);
  useCourseSync(ready);
  useCourseDnd();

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
