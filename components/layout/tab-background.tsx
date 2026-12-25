import { memo } from "react";
import { courseScrim, courseScrimHeight } from "@/lib/schedule-colors";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet, View } from "react-native";
import {
  useSafeAreaFrame,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

import { useColorScheme } from "@/hooks/use-color-scheme";
import { DEFAULT_SCHEDULE_VISUAL, useScheduleStore } from "@/store/schedule";
import { CourseBackgroundBlur } from "./course-background-blur";

const styles = StyleSheet.create({
  clip: { overflow: "hidden" },
  canvas: { position: "absolute", left: 0, right: 0 },
});

export const TabBackground = memo(function TabBackground({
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
  if (opacity <= 0) return null;
  const headerHeight = insets.top + courseScrimHeight;
  const [start, mid] = isCourseTab ? courseScrim(opacity) : [0.85, 0.35];
  const image = (
    <Image
      source={{ uri: backgroundImageUri }}
      style={[StyleSheet.absoluteFill, { opacity }]}
      contentFit="cover"
      blurRadius={blurRadius}
    />
  );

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
        {isCourseTab && blurRadius < 14 ? (
          <CourseBackgroundBlur
            headerHeight={Math.min(headerHeight, windowHeight)}
            height={windowHeight}
          >
            {image}
          </CourseBackgroundBlur>
        ) : (
          image
        )}
        <LinearGradient
          colors={[
            `rgba(${scrimColor},${start})`,
            `rgba(${scrimColor},${mid})`,
            `rgba(${scrimColor},0)`,
          ]}
          locations={[0, 0.55, 1]}
          style={[styles.canvas, { top: 0, height: headerHeight }]}
        />
      </View>
    </View>
  );
});
