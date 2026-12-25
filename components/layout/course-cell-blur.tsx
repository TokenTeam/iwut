import MaskedView from "@react-native-masked-view/masked-view";
import { Image } from "expo-image";
import { memo, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { CourseCellFill } from "./course-cell-fill";
import type { ScheduleRect } from "@/lib/schedule-grid";

type BlurCell = ScheduleRect & { other?: boolean };

export function CourseCellBlur({
  uri,
  backgroundOpacity,
  backgroundBlur,
  radius,
  currentOpacity,
  otherOpacity,
  rects,
  width,
  height,
  left = 0,
  top = 0,
  dark,
  preview = false,
}: {
  uri: string | null;
  backgroundOpacity: number;
  backgroundBlur: number;
  radius: number;
  currentOpacity: number;
  otherOpacity: number;
  rects: BlurCell[];
  width: number;
  height: number;
  left?: number;
  top?: number;
  dark: boolean;
  preview?: boolean;
}) {
  if (
    !uri ||
    !backgroundOpacity ||
    !radius ||
    !width ||
    !height ||
    !rects.length
  )
    return null;
  const blurRadius = Math.min(
    Platform.OS === "android" ? 25 : 60,
    Math.ceil(Math.hypot(backgroundBlur, radius)),
  );
  if (blurRadius <= backgroundBlur) return null;
  const masks = rects.map(({ other, ...rect }, index) => {
    const opacity = other ? otherOpacity : currentOpacity;
    if (opacity <= 0 || opacity >= 1) return null;
    const strength = Math.min(1, opacity / 0.12) * (other ? 0.6 : 1);
    return (
      <View
        key={index}
        style={{
          position: "absolute",
          ...rect,
          borderWidth: other ? 1 : 0,
          borderColor: "transparent",
          borderRadius: 6,
          overflow: "hidden",
        }}
      >
        <CourseCellFill color="black" opacity={strength} />
      </View>
    );
  });
  if (!masks.some(Boolean)) return null;
  return (
    <MaskedView
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      maskElement={
        <View collapsable={false} style={StyleSheet.absoluteFill}>
          {masks}
        </View>
      }
    >
      <BlurredWallpaper
        key={uri}
        uri={uri}
        blurRadius={blurRadius}
        opacity={backgroundOpacity}
        width={width}
        height={height}
        left={left}
        top={top}
        surface={dark ? (preview ? "#000" : "#151718") : "#fff"}
      />
    </MaskedView>
  );
}

const BlurredWallpaper = memo(function BlurredWallpaper({
  uri,
  blurRadius,
  opacity,
  width,
  height,
  left,
  top,
  surface,
}: ScheduleRect & {
  uri: string;
  blurRadius: number;
  opacity: number;
  surface: string;
}) {
  const [ready, setReady] = useState(false);
  return (
    <View
      style={{
        position: "absolute",
        width,
        height,
        left,
        top,
        backgroundColor: ready ? surface : "transparent",
      }}
    >
      <Image
        source={{ uri }}
        contentFit="cover"
        blurRadius={blurRadius}
        onDisplay={() => setReady(true)}
        style={[StyleSheet.absoluteFill, { opacity }]}
      />
    </View>
  );
});
