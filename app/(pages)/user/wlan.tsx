import Feather from "@expo/vector-icons/Feather";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { Stack } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  type TextInputInstance,
  View,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Toast from "react-native-toast-message";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { ConfirmSheet } from "@/components/ui/confirm-sheet";
import { MenuGroup, MenuItem } from "@/components/ui/menu-item";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useHaptics } from "@/hooks/use-haptics";
import { useMarkRouteInteractive } from "@/hooks/use-mark-route-interactive";
import { useT } from "@/lib/i18n";
import { openPermissionSettings } from "@/lib/permission-settings";
import { reportError } from "@/lib/report";
import { login, requestAddTile, requestPinnedShortcut } from "@/modules/wlan";
import { useWlanStore } from "@/store/wlan";

const CONNECT_ICON_LAYER = {
  position: "absolute",
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  alignItems: "center",
  justifyContent: "center",
} as const;

export default function WlanScreen() {
  useMarkRouteInteractive();
  const t = useT();
  const haptic = useHaptics();
  const scheme = useColorScheme();
  const isDark = scheme === "dark";
  const hasSaved = useWlanStore((s) => s.hasSaved);
  const username = useWlanStore((s) => s.username);
  const save = useWlanStore((s) => s.save);
  const clear = useWlanStore((s) => s.clear);
  const syncCredentials = useWlanStore((s) => s.syncCredentials);

  const [sheetVisible, setSheetVisible] = useState(false);
  const [clearVisible, setClearVisible] = useState(false);
  const [shortcutSettingsVisible, setShortcutSettingsVisible] = useState(false);
  const requestingTile = useRef(false);
  const [connecting, setConnecting] = useState(false);
  const connectionProgress = useSharedValue(0);
  const spinnerRotation = useSharedValue(0);

  const [inputUser, setInputUser] = useState("");
  const [inputPass, setInputPass] = useState("");
  const passwordRef = useRef<TextInputInstance>(null);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    syncCredentials().catch((error) => {
      reportError(error, { module: "wlan-credentials" });
    });
  }, [syncCredentials]);

  useEffect(() => {
    connectionProgress.value = withTiming(connecting ? 1 : 0, {
      duration: 180,
    });
    if (connecting) {
      spinnerRotation.value = 0;
      spinnerRotation.value = withRepeat(
        withTiming(360, { duration: 900, easing: Easing.linear }),
        -1,
      );
    } else {
      cancelAnimation(spinnerRotation);
      spinnerRotation.value = 0;
    }
    return () => cancelAnimation(spinnerRotation);
  }, [connecting, connectionProgress, spinnerRotation]);

  const wifiIconStyle = useAnimatedStyle(() => ({
    opacity: 1 - connectionProgress.value,
    transform: [{ scale: 1 - connectionProgress.value * 0.12 }],
  }));
  const spinnerStyle = useAnimatedStyle(() => ({
    opacity: connectionProgress.value,
    transform: [
      { rotate: `${spinnerRotation.value}deg` },
      { scale: 0.88 + connectionProgress.value * 0.12 },
    ],
  }));

  const openSheet = useCallback(() => {
    setInputUser(username);
    setInputPass("");
    setShowPassword(false);
    setSheetVisible(true);
  }, [username]);

  const handleSave = async () => {
    haptic();
    const trimmed = inputUser.trim();
    if (!trimmed || !inputPass) {
      Toast.show({
        type: "error",
        text1: t("wlan.needCreds"),
        position: "bottom",
      });
      return;
    }
    try {
      await save(trimmed, inputPass);
      setSheetVisible(false);
    } catch (error) {
      reportError(error, { module: "wlan-credentials" });
      Toast.show({
        type: "error",
        text1: t("wlan.connectFail"),
        position: "bottom",
      });
    }
  };

  const handleConnect = useCallback(async () => {
    setConnecting(true);

    try {
      await syncCredentials();
      const result = await login();
      if (result.status === "no-credentials") {
        openSheet();
        return;
      }
      if (
        result.status === "authentication-failed" ||
        result.status === "not-on-wifi" ||
        result.status === "network-unavailable"
      ) {
        Toast.show({
          type: "error",
          text1: t("wlan.connectFail"),
          text2:
            result.message ??
            t(
              result.status === "not-on-wifi"
                ? "wlan.errNotCampus"
                : result.status === "network-unavailable"
                  ? "wlan.errNetwork"
                  : "wlan.connectFail",
            ),
          position: "bottom",
        });
        return;
      }
      Toast.show({
        type: "success",
        text1:
          result.message ??
          t(
            result.status === "connected"
              ? "wlan.connectSuccess"
              : "wlan.connectOk",
          ),
        position: "bottom",
      });
    } catch (error) {
      reportError(error, { module: "wlan" });
      Toast.show({
        type: "error",
        text1: t("wlan.connectFail"),
        text2: error instanceof Error ? error.message : String(error),
        position: "bottom",
      });
    } finally {
      setConnecting(false);
    }
  }, [openSheet, syncCredentials, t]);

  const handleClear = async () => {
    try {
      await clear();
      setClearVisible(false);
      Toast.show({
        type: "success",
        text1: t("wlan.accountCleared"),
        position: "bottom",
      });
    } catch (error) {
      reportError(error, { module: "wlan-credentials" });
    }
  };

  const handleAddTile = async () => {
    if (requestingTile.current) return;
    requestingTile.current = true;
    try {
      const result = await requestAddTile();
      if (result === "not-added") return;
      if (result === "added" || result === "already-added") {
        Toast.show({
          type: result === "added" ? "success" : "info",
          text1: t(
            result === "added" ? "wlan.tileAdded" : "wlan.tileAlreadyAdded",
          ),
          position: "bottom",
        });
        return;
      }
    } catch (error) {
      reportError(error, { module: "wlan-tile" });
    } finally {
      requestingTile.current = false;
    }
    Alert.alert(t("wlan.addTile"), t("wlan.tileInstructions"));
  };

  const handleAddShortcut = async () => {
    try {
      const requested = await requestPinnedShortcut();
      if (!requested) {
        setShortcutSettingsVisible(true);
        return;
      }
      Toast.show({
        type: "info",
        text1: t("wlan.shortcutRequested"),
        position: "bottom",
      });
    } catch (error) {
      reportError(error, { module: "wlan-shortcut" });
      setShortcutSettingsVisible(true);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: t("wlan.title") }} />
      <ScrollView
        className="flex-1 bg-neutral-100 dark:bg-neutral-900"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="px-4 pt-4 pb-8"
      >
        <View className="mb-4 items-center rounded-2xl bg-white py-16 dark:bg-neutral-800">
          <Pressable
            className="h-36 w-36 items-center justify-center rounded-full active:opacity-80"
            style={{
              backgroundColor: isDark ? "#2563eb" : "#007AFF",
              shadowColor: isDark ? "#2563eb" : "#007AFF",
              shadowOffset: { width: 0, height: 6 },
              shadowOpacity: 0.35,
              shadowRadius: 16,
              elevation: 12,
            }}
            onPress={handleConnect}
            disabled={connecting}
          >
            <View style={{ height: 56, width: 56 }}>
              <Animated.View
                pointerEvents="none"
                style={[CONNECT_ICON_LAYER, wifiIconStyle]}
              >
                <Feather name="wifi" size={56} color="#fff" />
              </Animated.View>
              <Animated.View
                pointerEvents="none"
                style={[CONNECT_ICON_LAYER, spinnerStyle]}
              >
                <Feather name="loader" size={52} color="#fff" />
              </Animated.View>
            </View>
          </Pressable>
        </View>

        <MenuGroup title={t("wlan.accountGroup")}>
          {hasSaved ? (
            <>
              <MenuItem
                icon="person"
                iconBg="#007AFF"
                label={t("wlan.currentAccount")}
                value={username}
                showArrow={false}
              />
              <MenuItem
                icon="edit"
                iconBg="#FF9500"
                label={t("wlan.editAccount")}
                onPress={openSheet}
              />
              <MenuItem
                icon="delete-outline"
                iconBg="#FF3B30"
                label={t("wlan.clearAccount")}
                onPress={() => setClearVisible(true)}
              />
            </>
          ) : (
            <MenuItem
              icon="person-add"
              iconBg="#34C759"
              label={t("wlan.setupAccount")}
              onPress={openSheet}
            />
          )}
        </MenuGroup>

        {process.env.EXPO_OS === "android" && (
          <MenuGroup title={t("wlan.shortcutGroup")}>
            <MenuItem
              icon="add-to-home-screen"
              iconBg="#007AFF"
              label={t("wlan.addShortcut")}
              onPress={handleAddShortcut}
            />
            <MenuItem
              icon="grid-view"
              iconBg="#34C759"
              label={t("wlan.addTile")}
              onPress={handleAddTile}
            />
            <MenuItem
              icon="settings"
              iconBg="#8E8E93"
              label={t("wlan.shortcutSettings")}
              onPress={() => setShortcutSettingsVisible(true)}
            />
          </MenuGroup>
        )}
      </ScrollView>

      <BottomSheet
        visible={sheetVisible}
        onClose={() => setSheetVisible(false)}
        title={t("wlan.sheetTitle")}
      >
        <Text className="px-5 pb-4 text-sm text-neutral-500 dark:text-neutral-400">
          {t("wlan.sheetHint")}
        </Text>
        <View
          className="mx-5 mb-3 h-11 flex-row items-center rounded-xl px-3"
          style={{ backgroundColor: isDark ? "#333333" : "#f5f5f5" }}
        >
          <MaterialIcons
            name="person"
            size={18}
            color={isDark ? "#737373" : "#a3a3a3"}
          />
          <TextInput
            className="ml-2.5 flex-1 text-sm text-neutral-900 dark:text-neutral-100"
            placeholder={t("wlan.username")}
            placeholderTextColor={isDark ? "#525252" : "#d4d4d4"}
            value={inputUser}
            onChangeText={setInputUser}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
          />
        </View>
        <View
          className="mx-5 mb-4 h-11 flex-row items-center rounded-xl px-3"
          style={{ backgroundColor: isDark ? "#333333" : "#f5f5f5" }}
        >
          <MaterialIcons
            name="lock"
            size={18}
            color={isDark ? "#737373" : "#a3a3a3"}
          />
          <TextInput
            ref={passwordRef}
            className="ml-2.5 flex-1 text-sm text-neutral-900 dark:text-neutral-100"
            placeholder={t("wlan.password")}
            placeholderTextColor={isDark ? "#525252" : "#d4d4d4"}
            value={inputPass}
            onChangeText={setInputPass}
            secureTextEntry={!showPassword}
            returnKeyType="done"
            onSubmitEditing={handleSave}
          />
          <Pressable
            className="p-1"
            onPress={() => setShowPassword(!showPassword)}
          >
            <Feather
              name={showPassword ? "eye" : "eye-off"}
              size={18}
              color={isDark ? "#737373" : "#a3a3a3"}
            />
          </Pressable>
        </View>
        <View className="mx-5 mb-2 flex-row gap-3">
          <Pressable
            className="flex-1 items-center rounded-xl bg-neutral-200 py-3 active:bg-neutral-300 dark:bg-neutral-700 dark:active:bg-neutral-600"
            onPress={() => {
              haptic();
              setSheetVisible(false);
            }}
          >
            <Text className="text-base font-medium text-neutral-600 dark:text-neutral-300">
              {t("wlan.cancel")}
            </Text>
          </Pressable>
          <Pressable
            className="flex-1 items-center rounded-xl bg-blue-500 py-3 active:bg-blue-600"
            onPress={handleSave}
          >
            <Text className="text-base font-medium text-white">
              {t("wlan.save")}
            </Text>
          </Pressable>
        </View>
      </BottomSheet>

      <ConfirmSheet
        visible={shortcutSettingsVisible}
        onClose={() => setShortcutSettingsVisible(false)}
        title={t("wlan.shortcutSettings")}
        description={t("wlan.shortcutSettingsDesc")}
        confirmText={t("notif.permissionDeniedOpenSettings")}
        onConfirm={() => {
          setShortcutSettingsVisible(false);
          void openPermissionSettings();
        }}
      />

      <ConfirmSheet
        visible={clearVisible}
        onClose={() => setClearVisible(false)}
        title={t("wlan.clearTitle")}
        description={t("wlan.clearDesc")}
        confirmText={t("wlan.clearConfirm")}
        destructive
        onConfirm={handleClear}
      />
    </>
  );
}
