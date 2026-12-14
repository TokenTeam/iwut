import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet, View } from "react-native";
import {
  useSafeAreaFrame,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

import { useColorScheme } from "@/hooks/use-color-scheme";
import { DEFAULT_SCHEDULE_VISUAL, useScheduleStore } from "@/store/schedule";

const styles = StyleSheet.create({
  clip: { overflow: "hidden" },
  canvas: { position: "absolute", left: 0, right: 0 },
});

export function TabBackground({
  windowAnchor = "top",
  isCourseTab = false,
}: {
  windowAnchor?: "top" | "bottom";
  isCourseTab?: boolean;
}) {
  const backgroundImageUri = useScheduleStore((s) => s.backgroundImageUri);
  const backgroundImageOpacity = useScheduleStore(
    (s) => s.backgroundImageOpacity,
  );
  const backgroundImageBlurRadius = useScheduleStore(
    (s) => s.backgroundImageBlurRadius,
  );
  const isDark = useColorScheme() === "dark";
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useSafeAreaFrame();

  if (!backgroundImageUri) return null;

  const scrimColor = isDark ? "21,23,24" : "255,255,255";
  const opacity = isCourseTab
    ? backgroundImageOpacity
    : DEFAULT_SCHEDULE_VISUAL.backgroundImageOpacity;
  const blurRadius = isCourseTab
    ? backgroundImageBlurRadius
    : DEFAULT_SCHEDULE_VISUAL.backgroundImageBlurRadius;

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clip]}>
      <View
        style={{
          position: "absolute",
          left: 0,
          width: windowWidth,
          height: windowHeight,
          [windowAnchor]: 0,
        }}
      >
        <Image
          source={{ uri: backgroundImageUri }}
          style={[StyleSheet.absoluteFill, { opacity }]}
          contentFit="cover"
          blurRadius={blurRadius}
        />
        <LinearGradient
          colors={[
            `rgba(${scrimColor},0.85)`,
            `rgba(${scrimColor},0.35)`,
            `rgba(${scrimColor},0)`,
          ]}
          locations={[0, 0.55, 1]}
          style={[styles.canvas, { top: 0, height: insets.top + 150 }]}
        />
      </View>
    </View>
  );
}
