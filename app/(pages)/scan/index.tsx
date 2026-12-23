import Ionicons from "@expo/vector-icons/Ionicons";
import {
  type BarcodeScanningResult,
  CameraView,
  useCameraPermissions,
} from "expo-camera";
import {
  Redirect,
  router,
  useIsFocused,
  useLocalSearchParams,
} from "expo-router";
import { Stack } from "expo-router/stack";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  Text,
  View,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useHaptics } from "@/hooks/use-haptics";
import { useT } from "@/lib/i18n";
import { logger } from "@/lib/logger";
import { openPermissionSettings } from "@/lib/permission-settings";
import { reportError } from "@/lib/report";

const log = logger.extend("Scan");

export default function ScanRoute() {
  const params = useLocalSearchParams<{ data?: string | string[] }>();
  const data = getFirstParam(params.data);

  if (data !== null) {
    return <Redirect href={{ pathname: "/share", params: { data } }} />;
  }

  return <ScanScreen />;
}

function ScanScreen() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const focused = useIsFocused();

  useEffect(() => {
    if (!permission) {
      void requestPermission().catch((error) => {
        reportError(error, { module: "scan", stage: "permission" });
      });
    }
  }, [permission, requestPermission]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void getPermission().catch((error) => {
          reportError(error, { module: "scan", stage: "refresh-permission" });
        });
      }
    });
    return () => subscription.remove();
  }, [getPermission]);

  return (
    <View style={{ flex: 1, backgroundColor: "black" }}>
      <Stack.Screen options={{ headerShown: false, statusBarStyle: "light" }} />
      {permission?.granted ? (
        focused && <ScanCamera />
      ) : (
        <PermissionState
          loading={!permission}
          denied={!!permission && !permission.granted}
          canAskAgain={permission?.canAskAgain ?? true}
          onRequest={requestPermission}
        />
      )}

      <View
        pointerEvents="box-none"
        className="absolute inset-x-0 flex-row items-center justify-between"
        style={{
          top: insets.top + 8,
          paddingLeft: insets.left + 16,
          paddingRight: insets.right + 16,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("scan.back")}
          className="h-11 w-11 items-center justify-center rounded-full bg-black/45 active:bg-black/60"
          onPress={leaveScan}
        >
          <Ionicons name="chevron-back" size={24} color="white" />
        </Pressable>
        <Text
          className="text-lg font-semibold text-white"
          style={styles.shadow}
        >
          {t("scan.title")}
        </Text>
        <View pointerEvents="none" className="h-11 w-11" />
      </View>
    </View>
  );
}

function ScanGuide() {
  const t = useT();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const top = insets.top + 64;
  const available = height - top - insets.bottom - 56;
  const size = Math.max(
    48,
    Math.floor(
      Math.min(320, (width - insets.left - insets.right) * 0.72, available),
    ),
  );
  const x = (width - size) / 2;
  const y = top + (available - size) * 0.45;
  const cutout = `M${x + 20} ${y} h${size - 40} q20 0 20 20 v${size - 40} q0 20 -20 20 h-${size - 40} q-20 0 -20 -20 v-${size - 40} q0 -20 20 -20 Z`;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={width} height={height}>
        <Path
          fill="rgba(0,0,0,0.52)"
          fillRule="evenodd"
          d={`M0 0 H${width} V${height} H0 Z ${cutout}`}
        />
        <Path d={cutout} stroke="rgba(255,255,255,0.28)" fill="none" />
        {[0, 90, 180, 270].map((angle) => (
          <Path
            key={angle}
            transform={`rotate(${angle} ${width / 2} ${y + size / 2})`}
            d={`M${x} ${y + 34} v-14 q0 -20 20 -20 h14`}
            fill="none"
            stroke="white"
            strokeWidth={4}
            strokeLinecap="round"
          />
        ))}
      </Svg>
      <Text
        className="absolute inset-x-4 text-center text-sm font-medium text-white"
        style={[styles.shadow, { top: y + size + 20 }]}
      >
        {t("scan.hint")}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  shadow: {
    textShadowColor: "rgba(0,0,0,0.65)",
    textShadowRadius: 4,
    textShadowOffset: { width: 0, height: 1 },
  },
});

function ScanCamera() {
  const [torch, setTorch] = useState(false);
  const t = useT();
  const insets = useSafeAreaInsets();
  const haptic = useHaptics();
  const scanLockedRef = useRef(false);
  const invalidEventReportedRef = useRef(false);

  useEffect(() => {
    scanLockedRef.current = false;
    log.debug("Camera mounted");
    return () => {
      scanLockedRef.current = true;
      log.debug("Camera unmounted");
    };
  }, []);

  const handleScanned = useCallback(
    (scan: BarcodeScanningResult) => {
      if (scanLockedRef.current) return;
      if (!scan.data) {
        if (!invalidEventReportedRef.current) {
          invalidEventReportedRef.current = true;
          reportError(new Error("Barcode event has no data"), {
            module: "scan",
            stage: "barcode-event",
            keys: Object.keys(scan),
          });
        }
        return;
      }
      scanLockedRef.current = true;
      log.debug("Barcode received");
      router.push({
        pathname: "/share",
        params: { data: scan.data },
      });
      haptic();
    },
    [haptic],
  );

  return (
    <>
      <CameraView
        enableTorch={torch}
        style={{ flex: 1 }}
        facing="back"
        mode="picture"
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        onBarcodeScanned={handleScanned}
        onCameraReady={() => log.debug("Camera ready")}
        onMountError={({ message }) => {
          reportError(new Error(message), {
            module: "scan",
            stage: "camera-mount",
          });
        }}
      />
      <ScanGuide />
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel={t("scan.torch")}
        accessibilityState={{ checked: torch }}
        onPress={() => {
          setTorch((v) => !v);
          haptic();
        }}
        className="absolute h-11 w-11 items-center justify-center rounded-full active:opacity-70"
        style={{
          top: insets.top + 8,
          right: insets.right + 16,
          backgroundColor: torch ? "white" : "rgba(0,0,0,0.45)",
        }}
      >
        <Ionicons
          name={torch ? "flashlight" : "flashlight-outline"}
          size={22}
          color={torch ? "#171717" : "white"}
        />
      </Pressable>
    </>
  );
}

function leaveScan() {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace("/");
  }
}

function getFirstParam(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function PermissionState({
  loading,
  denied,
  canAskAgain,
  onRequest,
}: {
  loading: boolean;
  denied: boolean;
  canAskAgain: boolean;
  onRequest: () => void;
}) {
  const t = useT();

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator color="white" />
      </View>
    );
  }

  return (
    <View className="flex-1 items-center justify-center px-8">
      <View className="h-20 w-20 items-center justify-center rounded-full bg-white/10">
        <Ionicons name="camera-outline" size={36} color="white" />
      </View>
      <Text className="mt-4 text-center text-lg font-semibold text-white">
        {t("scan.permissionTitle")}
      </Text>
      <Text className="mt-2 text-center text-sm leading-5 text-white/70">
        {denied && !canAskAgain
          ? t("scan.permissionDenied")
          : t("scan.permissionDesc")}
      </Text>
      <Pressable
        className="mt-6 rounded-full bg-blue-500 px-6 py-3 active:bg-blue-600"
        onPress={() => {
          if (denied && !canAskAgain) {
            void openPermissionSettings();
            return;
          }
          onRequest();
        }}
      >
        <Text className="font-semibold text-white">
          {denied && !canAskAgain
            ? t("scan.openSettings")
            : t("scan.grantPermission")}
        </Text>
      </Pressable>
    </View>
  );
}
