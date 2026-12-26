import Ionicons from "@expo/vector-icons/Ionicons";
import { useTheme } from "expo-router";
import type { BottomTabBarButtonProps } from "expo-router/js-tabs";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, {
  type DerivedValue,
  Easing,
  interpolate,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { Colors } from "@/constants/theme";

export type TabIcon = "home" | "calendar" | "grid" | "person";

const SIZE = 24;
const HALF = SIZE / 2;
const PRESS_EASING = Easing.out(Easing.sin);
const FILL_TIMING = { duration: 240, easing: Easing.out(Easing.sin) };
const GRID_TIMING = { duration: FILL_TIMING.duration, easing: Easing.linear };
const TILE_STAGGER = 0.2;
const TILE_SPAN = 1 - 3 * TILE_STAGGER;
const LABEL_TIMING = { duration: 160, easing: Easing.out(Easing.sin) };

type LayerProps = {
  progress: DerivedValue<number>;
  color: string;
  outline?: boolean;
};

function GridTile({
  index,
  progress,
  color,
  outline,
}: LayerProps & { index: number }) {
  const left = index === 0 || index === 3 ? 0 : HALF;
  const top = index < 2 ? 0 : HALF;
  const start = index * TILE_STAGGER;
  const tileStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      progress.get(),
      [start, start + TILE_SPAN],
      outline ? [1, 0] : [0, 1],
      "clamp",
    ),
  }));

  return (
    <Animated.View style={[styles.tile, { left, top }, tileStyle]}>
      <View style={[styles.glyph, { left: -left, top: -top }]}>
        <Ionicons
          name={outline ? "grid-outline" : "grid"}
          size={SIZE}
          color={color}
        />
      </View>
    </Animated.View>
  );
}

function VerticalLayer({
  icon,
  progress,
  color,
  outline,
}: LayerProps & { icon: Exclude<TabIcon, "grid"> }) {
  const distance = icon === "home" ? SIZE : -SIZE;
  const offset = useDerivedValue(
    () => distance * ((outline ? 0 : 1) - progress.get()),
  );
  const clipStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: offset.get() }],
  }));
  const glyphStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -offset.get() }],
  }));

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.clip, clipStyle]}>
      <Animated.View style={[styles.glyph, glyphStyle]}>
        <Ionicons
          name={outline ? `${icon}-outline` : icon}
          size={SIZE}
          color={color}
        />
      </Animated.View>
    </Animated.View>
  );
}

function IconLayer({ icon, ...props }: LayerProps & { icon: TabIcon }) {
  if (icon === "grid") {
    return [0, 1, 2, 3].map((index) => (
      <GridTile key={index} index={index} {...props} />
    ));
  }
  return <VerticalLayer icon={icon} {...props} />;
}

export function TabButton({
  ref,
  icon,
  label,
  activeColor,
  ...props
}: BottomTabBarButtonProps & {
  icon: TabIcon;
  label: string;
  activeColor: string;
}) {
  const { dark, fonts } = useTheme();
  const inactiveColor = `${Colors[dark ? "dark" : "light"].text}80`;
  const selected = props["aria-selected"] === true;
  const horizontal = StyleSheet.flatten(props.style)?.flexDirection === "row";
  const reducedMotion = useReducedMotion();
  const press = useSharedValue(0);
  const fill = useDerivedValue<number>(() =>
    withTiming(selected ? 1 : 0, icon === "grid" ? GRID_TIMING : FILL_TIMING),
  );

  const iconStyle = useAnimatedStyle(() => {
    const progress = press.get();
    return {
      opacity: 1 - 0.24 * progress,
      transform: [{ scale: reducedMotion ? 1 : 1 - 0.06 * progress }],
    };
  });
  const labelStyle = useAnimatedStyle(() => ({
    color: withTiming(selected ? activeColor : inactiveColor, LABEL_TIMING),
  }));

  return (
    <Pressable
      ref={ref}
      role={props.role}
      aria-label={props["aria-label"] ?? label}
      aria-selected={selected}
      disabled={props.disabled}
      testID={props.testID}
      style={props.style}
      onPress={props.onPress}
      onLongPress={props.onLongPress}
      onPressIn={(event) => {
        press.set(withTiming(1, { duration: 130, easing: PRESS_EASING }));
        props.onPressIn?.(event);
      }}
      onPressOut={(event) => {
        press.set(withTiming(0, { duration: 160, easing: PRESS_EASING }));
        props.onPressOut?.(event);
      }}
    >
      <Animated.View
        importantForAccessibility="no-hide-descendants"
        style={[styles.icon, iconStyle]}
      >
        <View style={styles.canvas}>
          <IconLayer
            icon={icon}
            progress={fill}
            color={inactiveColor}
            outline
          />
          <IconLayer icon={icon} progress={fill} color={activeColor} />
        </View>
      </Animated.View>
      <Animated.Text
        numberOfLines={1}
        style={[
          fonts.medium,
          horizontal ? styles.beside : styles.below,
          labelStyle,
        ]}
      >
        {label}
      </Animated.Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  icon: {
    width: 31,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  canvas: { width: SIZE, height: SIZE, overflow: "hidden" },
  glyph: {
    position: "absolute",
    width: SIZE,
    height: SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  clip: { overflow: "hidden" },
  tile: { position: "absolute", width: HALF, height: HALF, overflow: "hidden" },
  below: { fontSize: 10 },
  beside: { fontSize: 13, lineHeight: 24, marginStart: 5, marginEnd: 12 },
});
