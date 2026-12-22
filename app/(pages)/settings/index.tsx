import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { File } from "expo-file-system";
import { Image } from "expo-image";
import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  type TextInputInstance,
  View,
} from "react-native";
import { FileLogger } from "react-native-file-logger";
import Toast from "react-native-toast-message";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { ConfirmSheet } from "@/components/ui/confirm-sheet";
import { MenuGroup, MenuItem } from "@/components/ui/menu-item";
import { PermissionSettingsSheet } from "@/components/ui/permission-settings-sheet";
import { useHaptics } from "@/hooks/use-haptics";
import { useMarkRouteInteractive } from "@/hooks/use-mark-route-interactive";
import { buildCourseDndIntervals } from "@/lib/course-dnd";
import { useT } from "@/lib/i18n";
import { openPermissionSettings } from "@/lib/permission-settings";
import { reportError } from "@/lib/report";
import {
  cleanExpiredExports,
  expiredExportBytes,
  shareExport,
} from "@/lib/sharing";
import {
  clearWebViewCache,
  collectDiagnostics,
  formatDiagnostics,
  getResourceCacheBytes,
} from "@/modules/diagnostics";
import { getCourseDndStatus } from "@/modules/notification";
import { setCourseDndEnabled } from "@/services/course-dnd";
import {
  getCourseNotificationPermissionIssue,
  registerBackgroundRefresh,
  scheduleWeeklyReminders,
  unregisterBackgroundRefresh,
} from "@/services/course-notification";
import { useCourseStore } from "@/store/course";
import { useSettingsStore } from "@/store/settings";
import { useTelemetryStore } from "@/store/telemetry";

const REMINDER_PRESETS = [15, 30, 60];

async function cacheSizeLabel() {
  const [resources, paths] = await Promise.all([
    getResourceCacheBytes(),
    FileLogger.getLogFilePaths(),
  ]);
  const logs = paths.reduce((total, path) => {
    const file = new File(path.startsWith("file://") ? path : "file://" + path);
    return total + file.size;
  }, 0);
  const bytes = resources + logs + expiredExportBytes();
  if (bytes === 0) return "≈ 0 KB";
  if (bytes < 1024 * 1024) return "≈ " + Math.ceil(bytes / 1024) + " KB";
  return "≈ " + (bytes / 1024 / 1024).toFixed(1) + " MB";
}

export default function SettingsScreen() {
  useMarkRouteInteractive();
  const t = useT();
  const haptic = useHaptics();
  const { highlight } = useLocalSearchParams<{ highlight?: string }>();
  const predictiveBackEnabled = useSettingsStore(
    (s) => s.predictiveBackEnabled,
  );
  const setPredictiveBackEnabled = useSettingsStore(
    (s) => s.setPredictiveBackEnabled,
  );
  const hapticFeedback = useSettingsStore((s) => s.hapticFeedback);
  const setHapticFeedback = useSettingsStore((s) => s.setHapticFeedback);
  const openCourseOnLaunch = useSettingsStore((s) => s.openCourseOnLaunch);
  const setOpenCourseOnLaunch = useSettingsStore(
    (s) => s.setOpenCourseOnLaunch,
  );
  const courseDnd = useSettingsStore((s) => s.courseDnd);
  const courseReminder = useSettingsStore((s) => s.courseReminder);
  const setCourseReminder = useSettingsStore((s) => s.setCourseReminder);
  const examReminder = useSettingsStore((s) => s.examReminder);
  const setExamReminder = useSettingsStore((s) => s.setExamReminder);
  const reminderMinutes = useSettingsStore((s) => s.reminderMinutes);
  const setReminderMinutes = useSettingsStore((s) => s.setReminderMinutes);
  const telemetryEnabled = useTelemetryStore((s) => s.enabled);
  const telemetryUpdating = useTelemetryStore((s) => s.updating);
  const setTelemetryEnabled = useTelemetryStore((s) => s.setEnabled);
  const [telemetryConfirmVisible, setTelemetryConfirmVisible] = useState(false);

  const applyTelemetryChange = async (value: boolean) => {
    try {
      await setTelemetryEnabled(value);
    } catch {
      Toast.show({
        type: "error",
        text1: t("settings.telemetryFailed"),
        position: "bottom",
      });
    }
  };

  const handleTelemetryChange = (value: boolean) => {
    if (telemetryUpdating) return;
    if (value) {
      void applyTelemetryChange(true);
    } else {
      setTelemetryConfirmVisible(true);
    }
  };

  const courseDndBusyRef = useRef(false);
  const [courseDndSheet, setCourseDndSheet] = useState<
    "policy" | "alarm" | "empty" | null
  >(null);
  const [clearVisible, setClearVisible] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const exportingRef = useRef(false);
  const [reminderSheetVisible, setReminderSheetVisible] = useState(false);
  const [permissionIssue, setPermissionIssue] = useState<
    "notification" | "exact-alarm" | null
  >(null);
  const [customMinutes, setCustomMinutes] = useState("");
  const customInputRef = useRef<TextInputInstance>(null);

  const handleCourseDndChange = async (value: boolean) => {
    if (courseDndBusyRef.current) return;
    courseDndBusyRef.current = true;
    try {
      if (value) {
        const status = await getCourseDndStatus();
        if (!status.policyAccess) {
          setCourseDndSheet("policy");
          return;
        }
        if (!status.exactAlarmAccess) {
          setCourseDndSheet("alarm");
          return;
        }
        const { courses, termStart } = useCourseStore.getState();
        if (!buildCourseDndIntervals(courses, termStart).length) {
          setCourseDndSheet("empty");
          return;
        }
      }
      await setCourseDndEnabled(value);
    } catch (error) {
      reportError(error, { module: "course-dnd", action: "toggle" });
      Toast.show({
        type: "error",
        text1: t("settings.courseDndFailed"),
        position: "bottom",
      });
    } finally {
      courseDndBusyRef.current = false;
    }
  };

  const handleCourseDndSettings = async (exactAlarm: boolean) => {
    setCourseDndSheet(null);
    await openPermissionSettings(exactAlarm ? "exact-alarm" : "policy");
  };

  const [cacheSize, setCacheSize] = useState<string>();
  const refreshCacheAfter = useRef(0);
  useFocusEffect(
    useCallback(() => {
      if (clearing) return;
      let active = true;
      const timer = setTimeout(
        async () => {
          const size = await cacheSizeLabel().catch(() => undefined);
          if (active) setCacheSize(size);
        },
        Math.max(0, refreshCacheAfter.current - Date.now()),
      );
      return () => {
        active = false;
        clearTimeout(timer);
      };
    }, [clearing]),
  );

  const syncBackgroundRefresh = async () => {
    const { courseReminder: cr, examReminder: er } =
      useSettingsStore.getState();
    if (cr || er) {
      await registerBackgroundRefresh();
    } else {
      await unregisterBackgroundRefresh();
    }
  };

  const showReminderError = (error: unknown) => {
    reportError(error, { module: "course-notification", action: "settings" });
    Toast.show({
      type: "error",
      text1: t("notif.scheduleFailed"),
      position: "bottom",
    });
  };

  const handleCourseReminderChange = async (value: boolean) => {
    try {
      if (value) {
        const issue = await getCourseNotificationPermissionIssue();
        if (issue) {
          setPermissionIssue(issue);
          return;
        }
      }

      setCourseReminder(value);
      await scheduleWeeklyReminders();
      await syncBackgroundRefresh();
    } catch (error) {
      showReminderError(error);
    }
  };

  const handleExamReminderChange = async (value: boolean) => {
    try {
      if (value) {
        const issue = await getCourseNotificationPermissionIssue();
        if (issue) {
          setPermissionIssue(issue);
          return;
        }
      }

      setExamReminder(value);
      await scheduleWeeklyReminders();
      await syncBackgroundRefresh();
    } catch (error) {
      showReminderError(error);
    }
  };

  const handleReminderMinutesChange = async (value: number) => {
    if (value < 1 || value > 120) return;
    setReminderMinutes(value);
    setCustomMinutes("");
    setReminderSheetVisible(false);
    if (courseReminder) {
      try {
        await scheduleWeeklyReminders();
      } catch (error) {
        showReminderError(error);
      }
    }
  };

  const handleCustomMinutesSubmit = () => {
    haptic();
    const val = parseInt(customMinutes, 10);
    if (!val || val < 1 || val > 120) {
      Toast.show({
        type: "error",
        text1: t("settings.reminderRangeError"),
        position: "bottom",
      });
      return;
    }
    handleReminderMinutesChange(val);
  };

  const handleClearCache = async () => {
    setClearVisible(false);
    setClearing(true);
    try {
      await FileLogger.deleteLogFiles();
      cleanExpiredExports();
      if (!(await Image.clearDiskCache())) {
        throw new Error("Image cache clear failed");
      }
      await clearWebViewCache();
      if (Platform.OS === "android")
        refreshCacheAfter.current = Date.now() + 1500;
      setCacheSize(undefined);

      Toast.show({
        type: "success",
        text1: t(
          Platform.OS === "android"
            ? "settings.cacheClearRequested"
            : "settings.cacheCleared",
        ),
        position: "bottom",
      });
    } catch (e) {
      reportError(e, { module: "settings", action: "clear-cache" });
      Toast.show({
        type: "error",
        text1: t("settings.clearCacheFailed"),
        position: "bottom",
      });
    } finally {
      setClearing(false);
    }
  };

  const handleExportLogs = async () => {
    if (exportingRef.current) return;
    exportingRef.current = true;
    setExporting(true);

    try {
      const paths = await FileLogger.getLogFilePaths();

      const diagnostics = await collectDiagnostics();
      const info = formatDiagnostics(diagnostics);

      const { default: JSZip } = await import("jszip");
      const archive = new JSZip();
      archive.file("info.txt", info);
      archive.file("info.json", JSON.stringify(diagnostics, null, 2));

      for (const p of paths) {
        const uri = p.startsWith("file://") ? p : `file://${p}`;
        const src = new File(uri);
        if (src.exists) {
          const content = await src.text();
          archive.file(src.name, content);
        }
      }

      const zipData = await archive.generateAsync({ type: "uint8array" });
      const zipName = `dev.tokenteam.iwut_logs_${Date.now()}.zip`;
      await shareExport(zipName, zipData, {
        UTI: "public.zip-archive",
        mimeType: "application/zip",
        dialogTitle: t("settings.exportDialogTitle"),
      });
    } catch (e) {
      reportError(e, { module: "settings", action: "export-logs" });
      Toast.show({
        type: "error",
        text1: t("settings.exportFailed"),
        position: "bottom",
      });
    } finally {
      exportingRef.current = false;
      setExporting(false);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: t("settings.generalTitle") }} />
      <ScrollView
        className="flex-1 bg-neutral-100 dark:bg-neutral-900"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="px-4 pt-4"
      >
        <MenuGroup title={t("settings.interaction")}>
          {Platform.OS === "android" && Platform.Version >= 33 && (
            <MenuItem
              icon="arrow-back"
              iconBg="#007AFF"
              label={t("settings.predictiveBack")}
              showArrow={false}
              right={
                <Switch
                  value={predictiveBackEnabled}
                  onValueChange={setPredictiveBackEnabled}
                />
              }
            />
          )}
          <MenuItem
            icon="vibration"
            iconBg="#AF52DE"
            label={t("settings.haptic")}
            showArrow={false}
            right={
              <Switch
                value={hapticFeedback}
                onValueChange={setHapticFeedback}
              />
            }
          />
          <MenuItem
            icon="open-in-new"
            iconBg="#34C759"
            label={t("settings.openCourseOnLaunch")}
            showArrow={false}
            right={
              <Switch
                value={openCourseOnLaunch}
                onValueChange={setOpenCourseOnLaunch}
              />
            }
          />
        </MenuGroup>

        <MenuGroup title={t("settings.notification")}>
          <MenuItem
            icon="notifications-active"
            iconBg="#FF9500"
            label={t("settings.courseReminder")}
            showArrow={false}
            right={
              <Switch
                value={courseReminder}
                onValueChange={handleCourseReminderChange}
              />
            }
          />
          {courseReminder && (
            <MenuItem
              icon="schedule"
              iconBg="#5856D6"
              label={t("settings.reminderTime")}
              showArrow
              right={
                <Text className="text-sm text-neutral-500">
                  {t("settings.reminderTimeMins", { n: reminderMinutes })}
                </Text>
              }
              onPress={() => setReminderSheetVisible(true)}
            />
          )}
          <MenuItem
            icon="event-note"
            iconBg="#FF2D55"
            label={t("settings.examReminder")}
            showArrow={false}
            highlight={highlight === "examReminder"}
            right={
              <Switch
                value={examReminder}
                onValueChange={handleExamReminderChange}
              />
            }
          />
          {Platform.OS === "android" && (
            <MenuItem
              icon="do-not-disturb-on"
              iconBg="#5856D6"
              label={t("settings.courseDnd")}
              showArrow={false}
              right={
                <Switch
                  value={courseDnd}
                  onValueChange={handleCourseDndChange}
                />
              }
            />
          )}
        </MenuGroup>

        <MenuGroup title={t("settings.privacy")}>
          <MenuItem
            icon="bug-report"
            iconBg="#5856D6"
            label={t("settings.telemetry")}
            showArrow={false}
            onPress={() => handleTelemetryChange(!telemetryEnabled)}
            right={
              <Switch
                accessibilityLabel={t("settings.telemetry")}
                value={telemetryEnabled}
                disabled={telemetryUpdating}
                onValueChange={handleTelemetryChange}
              />
            }
          />
        </MenuGroup>

        <MenuGroup title={t("settings.storage")}>
          <MenuItem
            icon="delete-outline"
            iconBg="#FF3B30"
            label={t("settings.clearCache")}
            value={clearing ? undefined : cacheSize}
            disabled={clearing || exporting}
            showArrow={false}
            right={clearing ? <ActivityIndicator size="small" /> : undefined}
            onPress={() => setClearVisible(true)}
          />
          <MenuItem
            icon="description"
            iconBg="#007AFF"
            label={t("settings.exportLogs")}
            disabled={clearing || exporting}
            showArrow={false}
            right={exporting ? <ActivityIndicator size="small" /> : undefined}
            onPress={handleExportLogs}
          />
        </MenuGroup>
      </ScrollView>

      <ConfirmSheet
        visible={telemetryConfirmVisible}
        onClose={() => setTelemetryConfirmVisible(false)}
        title={t("settings.telemetryDisableTitle")}
        description={t("settings.telemetryDisableDesc")}
        confirmText={t("settings.telemetryKeepEnabled")}
        cancelText={t("settings.telemetryDisableConfirm")}
        onConfirm={() => setTelemetryConfirmVisible(false)}
        onCancel={() => {
          setTelemetryConfirmVisible(false);
          void applyTelemetryChange(false);
        }}
      />

      {Platform.OS === "android" && (
        <ConfirmSheet
          visible={courseDndSheet !== null}
          onClose={() => setCourseDndSheet(null)}
          title={t("settings.courseDnd")}
          description={
            courseDndSheet === "policy"
              ? t("settings.courseDndPolicyDesc")
              : courseDndSheet === "alarm"
                ? t("settings.courseDndAlarmDesc")
                : t("settings.courseDndEmptyDesc")
          }
          confirmText={
            courseDndSheet === "empty"
              ? t("common.confirm")
              : t("settings.courseDndOpenSettings")
          }
          onConfirm={() => {
            if (courseDndSheet === "policy" || courseDndSheet === "alarm")
              void handleCourseDndSettings(courseDndSheet === "alarm");
            else setCourseDndSheet(null);
          }}
        />
      )}

      <ConfirmSheet
        visible={clearVisible}
        onClose={() => setClearVisible(false)}
        title={t("settings.clearCacheTitle")}
        description={t("settings.clearCacheDesc")}
        confirmText={t("settings.clearCacheConfirm")}
        destructive
        onConfirm={handleClearCache}
      />

      <PermissionSettingsSheet
        target={permissionIssue}
        onClose={() => setPermissionIssue(null)}
      />

      <BottomSheet
        visible={reminderSheetVisible}
        onClose={() => setReminderSheetVisible(false)}
        title={t("settings.reminderTime")}
      >
        {REMINDER_PRESETS.map((mins) => (
          <MenuItem
            key={mins}
            icon={reminderMinutes === mins ? "check" : "radio-button-unchecked"}
            iconBg={reminderMinutes === mins ? "#34C759" : "#C7C7CC"}
            label={t("settings.reminderTimeMins", { n: mins })}
            showArrow={false}
            onPress={() => handleReminderMinutesChange(mins)}
          />
        ))}
        <View className="flex-row items-center px-4 py-3">
          <Text className="text-base text-neutral-900 dark:text-neutral-100">
            {t("settings.custom")}
          </Text>
          <TextInput
            ref={customInputRef}
            style={{
              marginHorizontal: 12,
              height: 34,
              flex: 1,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: "#D4D4D4",
              paddingHorizontal: 12,
              paddingVertical: 0,
              textAlign: "center",
              fontSize: 14,
            }}
            keyboardType="number-pad"
            maxLength={3}
            placeholder={t("settings.customPlaceholder")}
            placeholderTextColor="#9CA3AF"
            value={customMinutes}
            onChangeText={setCustomMinutes}
            onSubmitEditing={handleCustomMinutesSubmit}
            returnKeyType="done"
          />
          <Text className="text-base text-neutral-500">
            {t("common.minutes")}
          </Text>
          <Pressable
            style={{
              marginLeft: 8,
              height: 34,
              width: 34,
              borderRadius: 8,
              backgroundColor: "#3b82f6",
              alignItems: "center",
              justifyContent: "center",
            }}
            onPress={handleCustomMinutesSubmit}
          >
            <MaterialIcons name="check" size={20} color="white" />
          </Pressable>
        </View>
      </BottomSheet>
    </View>
  );
}
