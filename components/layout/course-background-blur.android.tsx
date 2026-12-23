import { Host, RNHostView } from "@expo/ui/jetpack-compose";
import {
  blur,
  BlurRadiusSpec,
  fillMaxSize,
} from "@expo/ui/jetpack-compose/modifiers";
import type { ReactElement } from "react";
import { Platform, StyleSheet, View } from "react-native";

export function CourseBackgroundBlur({
  children,
  headerHeight,
  height,
}: Readonly<{ children: ReactElement; headerHeight: number; height: number }>) {
  if (Platform.OS !== "android" || Platform.Version < 33) return children;

  const radius = BlurRadiusSpec.verticalGradient([
    { fraction: 0, radius: 14 },
    { fraction: 0.35, radius: 8 },
    { fraction: 1, radius: 0 },
  ]);
  return (
    <>
      {/* 两段按同一窗口尺寸裁切，只有顶部进入 Compose 模糊层 */}
      <View
        style={[
          StyleSheet.absoluteFill,
          { top: headerHeight, overflow: "hidden" },
        ]}
      >
        <View style={{ height, top: -headerHeight }}>{children}</View>
      </View>
      <Host
        pointerEvents="none"
        style={{ height: headerHeight, width: "100%" }}
      >
        <RNHostView modifiers={[fillMaxSize(), blur(radius)]}>
          <View
            collapsable={false}
            style={{ height: headerHeight, overflow: "hidden" }}
          >
            <View style={{ height }}>{children}</View>
          </View>
        </RNHostView>
      </Host>
    </>
  );
}
