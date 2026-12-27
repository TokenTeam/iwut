import * as Sentry from "@sentry/react-native";
import * as Application from "expo-application";
import * as Clipboard from "expo-clipboard";
import Constants from "expo-constants";
import { Image } from "expo-image";
import { router, Stack } from "expo-router";
import { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import Toast from "react-native-toast-message";

import { ConfirmSheet } from "@/components/ui/confirm-sheet";
import { MenuGroup, MenuItem } from "@/components/ui/menu-item";
import { IWUT_WEB_URL } from "@/constants/api";
import { IS_DEV } from "@/constants/is-dev";
import { Colors } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useHaptics } from "@/hooks/use-haptics";
import { useMarkRouteInteractive } from "@/hooks/use-mark-route-interactive";
import { useT } from "@/lib/i18n";
import {
  buildAndroidDownloadUrl,
  openUpdateDownload,
} from "@/lib/update-download";
import { useDeveloperOptionsStore } from "@/store/developer-options";
import { useTelemetryStore } from "@/store/telemetry";
import { useUpdateStore } from "@/store/update";

const icon = require("@/assets/images/icon.png");
const uniLabel = require("@/assets/images/icon_uni_label.svg");
const isAndroid = Platform.OS === "android";

export default function AboutScreen() {
  useMarkRouteInteractive();
  const t = useT();
  const haptic = useHaptics();
  const scheme = useColorScheme();
  const isDark = scheme === "dark";
  const version = Application.nativeApplicationVersion ?? "N/A";
  const commit = Constants.expoConfig?.extra?.commit ?? "unknown";
  const hasUpdate = useUpdateStore((s) => s.hasUpdate);
  const latestVersion = useUpdateStore((s) => s.latestVersion);
  const checking = useUpdateStore((s) => s.checking);
  const check = useUpdateStore((s) => s.check);
  const openUpdateModal = useUpdateStore((s) => s.openModal);
  const [downloadConfirmVisible, setDownloadConfirmVisible] = useState(false);
  const versionTaps = useRef({ count: 0, lastTapAt: 0 });

  const copyToClipboard = useCallback(
    async (label: string, value: string) => {
      await Clipboard.setStringAsync(value);
      Toast.show({
        type: "success",
        text1: t("about.copied", { label }),
        position: "bottom",
      });
    },
    [t],
  );

  const handleVersionPress = () => {
    if (!IS_DEV) {
      setDownloadConfirmVisible(true);
      return;
    }

    const { enabled, setEnabled } = useDeveloperOptionsStore.getState();
    if (enabled) {
      Toast.show({
        type: "info",
        text1: t("developer.enabled"),
        position: "bottom",
      });
      return;
    }

    const now = Date.now();
    const taps = versionTaps.current;
    taps.count = now - taps.lastTapAt <= 1500 ? taps.count + 1 : 1;
    taps.lastTapAt = now;

    if (taps.count >= 5) {
      taps.count = 0;
      setEnabled(true);
      Toast.show({
        type: "success",
        text1: t("developer.enabled"),
        position: "bottom",
      });
    }
  };

  const handleCheckUpdate = useCallback(async () => {
    const result = await check({ force: true });
    if (result.status === "failed") {
      Toast.show({
        type: "error",
        text1: t("about.updateCheckFailed"),
        position: "bottom",
      });
      return;
    }
    if (result.status !== "success") return;
    if (result.hasUpdate) {
      openUpdateModal();
    } else {
      Toast.show({
        type: "success",
        text1: t("about.upToDate"),
        position: "bottom",
      });
    }
  }, [check, openUpdateModal, t]);

  const handleFeedback = useCallback(() => {
    if (!useTelemetryStore.getState().enabled) {
      Toast.show({
        type: "info",
        text1: t("settings.telemetryDisabled"),
        position: "bottom",
      });
      return;
    }
    if (__DEV__ || !Sentry.getClient()) {
      Toast.show({
        type: "info",
        text1: t("about.feedbackUnavailable"),
        position: "bottom",
      });
      return;
    }

    Sentry.showFeedbackWidget();
  }, [t]);

  return (
    <>
      <Stack.Screen options={{ title: t("about.title") }} />
      <ScrollView
        className="flex-1 bg-neutral-100 dark:bg-neutral-900"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="grow px-4 pt-4 pb-8"
      >
        <View className="mb-4 items-center rounded-2xl bg-white py-10 dark:bg-neutral-800">
          <Image
            source={icon}
            style={{
              width: 80,
              height: 80,
              borderRadius: 18,
              backgroundColor: "#fff",
            }}
          />
          <Text className="mt-4 text-xl font-semibold text-neutral-900 dark:text-neutral-100">
            {t("about.appName")}
          </Text>
          <Pressable
            disabled={!IS_DEV && !isAndroid}
            onPress={handleVersionPress}
            accessibilityRole="button"
            accessibilityLabel={t("about.version")}
            hitSlop={8}
          >
            <Text className="mt-1.5 text-sm text-neutral-400 dark:text-neutral-500">
              {version}
              {IS_DEV ? " (Dev)" : ""}
            </Text>
          </Pressable>
        </View>

        <MenuGroup title={t("about.infoGroup")}>
          <MenuItem
            icon="info-outline"
            label={t("about.version")}
            value={version}
            showArrow={false}
            onPress={() => copyToClipboard(t("about.version"), version)}
          />
          <MenuItem
            icon="commit"
            label={t("about.commit")}
            value={commit}
            showArrow={false}
            onPress={() => copyToClipboard(t("about.commit"), commit)}
          />
        </MenuGroup>

        <MenuGroup title={t("about.updateGroup")}>
          <MenuItem
            icon="system-update"
            iconBg="#34C759"
            label={t("about.checkUpdate")}
            value={
              hasUpdate && latestVersion
                ? t("about.newVersionAvailable", { v: latestVersion })
                : undefined
            }
            badge={hasUpdate}
            showArrow={false}
            right={checking ? <ActivityIndicator size="small" /> : undefined}
            onPress={checking ? undefined : handleCheckUpdate}
          />
          {IS_DEV && isAndroid && (
            <MenuItem
              icon="cloud-download"
              iconBg="#5856D6"
              label={t("about.returnToStable")}
              onPress={() => setDownloadConfirmVisible(true)}
            />
          )}
        </MenuGroup>

        <MenuGroup title={t("about.linksGroup")}>
          <MenuItem
            icon="language"
            iconBg="#007AFF"
            label={t("about.website")}
            onPress={() => Linking.openURL(IWUT_WEB_URL)}
          />
          <MenuItem
            icon="code"
            iconBg="#333"
            label={t("about.github")}
            onPress={() => Linking.openURL("https://github.com/tokenteam/iwut")}
          />
        </MenuGroup>

        <MenuGroup title={t("about.feedbackGroup")}>
          <MenuItem
            icon="bug-report"
            iconBg="#24292F"
            label={t("about.githubIssues")}
            value={t("about.recommended")}
            onPress={() =>
              Linking.openURL(
                "https://github.com/tokenteam/iwut/issues/new/choose",
              )
            }
          />
          <MenuItem
            icon="feedback"
            iconBg="#6C5FC7"
            label={t("about.inAppFeedback")}
            onPress={handleFeedback}
          />
        </MenuGroup>

        <Text className="-mt-2 mb-4 px-4 text-xs leading-5 text-neutral-400 dark:text-neutral-500">
          {t("about.feedbackHint")}
        </Text>

        <View className="mt-auto items-center pt-6">
          <Image
            source={uniLabel}
            style={{
              width: 77,
              height: 18,
              tintColor: Colors[isDark ? "dark" : "light"].icon,
            }}
          />
          <View className="mt-3 flex-row items-center">
            <Pressable
              hitSlop={8}
              onPress={() => {
                haptic();
                router.push("/legal/user-agreement");
              }}
            >
              <Text className="text-xs leading-4 text-neutral-400 dark:text-neutral-500">
                {t("about.userAgreement")}
              </Text>
            </Pressable>
            <Text className="px-1.5 text-xs leading-4 text-neutral-300 dark:text-neutral-600">
              ·
            </Text>
            <Pressable
              hitSlop={8}
              onPress={() => {
                haptic();
                router.push("/legal/privacy-policy");
              }}
            >
              <Text className="text-xs leading-4 text-neutral-400 dark:text-neutral-500">
                {t("about.privacyPolicy")}
              </Text>
            </Pressable>
          </View>
          <Pressable
            className="mt-2"
            hitSlop={8}
            onPress={() => {
              haptic();
              Linking.openURL("https://beian.miit.gov.cn/").catch(() => {});
            }}
          >
            <Text className="text-xs leading-4 text-neutral-400 dark:text-neutral-500">
              {t("about.icp")}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
      {isAndroid && (
        <ConfirmSheet
          visible={downloadConfirmVisible}
          onClose={() => setDownloadConfirmVisible(false)}
          title={IS_DEV ? t("about.returnToStable") : t("about.tryPreview")}
          description={
            IS_DEV ? t("about.returnToStableDesc") : t("about.tryPreviewDesc")
          }
          confirmText={
            IS_DEV ? t("about.downloadStable") : t("about.downloadPreview")
          }
          confirmDelaySeconds={IS_DEV ? 0 : 5}
          onConfirm={() => {
            setDownloadConfirmVisible(false);
            openUpdateDownload(
              buildAndroidDownloadUrl(
                "latest",
                IS_DEV ? "production" : "preview",
              ),
            );
          }}
        />
      )}
    </>
  );
}
