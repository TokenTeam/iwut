import Ionicons from "@expo/vector-icons/Ionicons";
import { useLayoutEffect, type ReactNode } from "react";
import { Text, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { useColorScheme } from "@/hooks/use-color-scheme";

const MIN_SWIPE_DISTANCE = 24;
const DECELERATION_RATE = 0.998;
const EXIT_EASING = Easing.bezier(0.23, 1, 0.32, 1);

export function SwipeToRead({
  id,
  label,
  children,
  onRead,
}: {
  id: string;
  label: string;
  children: ReactNode;
  onRead: (id: string) => void;
}) {
  const isDark = useColorScheme() === "dark";
  const width = useSharedValue(0);
  const offset = useSharedValue(0);
  const startOffset = useSharedValue(0);

  useLayoutEffect(() => {
    offset.set(0);
    return () => cancelAnimation(offset);
  }, [id, offset]);

  const pan = usePanGesture({
    activeOffsetX: [-12, 12],
    failOffsetY: [-10, 10],
    maxPointers: 1,
    onActivate: () => {
      "worklet";
      cancelAnimation(offset);
      startOffset.set(offset.get());
    },
    onUpdate: (event) => {
      "worklet";
      const limit = width.get();
      offset.set(
        Math.max(
          -limit,
          Math.min(limit, startOffset.get() + event.translationX),
        ),
      );
    },
    onDeactivate: (event) => {
      "worklet";
      const distance = offset.get();
      const direction = Math.sign(distance);
      const cardWidth = width.get();
      const projected =
        distance +
        ((event.velocityX / 1000) * DECELERATION_RATE) /
          (1 - DECELERATION_RATE);
      if (
        !event.canceled &&
        cardWidth > 0 &&
        Math.abs(distance) >= MIN_SWIPE_DISTANCE &&
        direction * projected >= Math.min(100, cardWidth * 0.35)
      ) {
        offset.set(
          withTiming(
            direction * cardWidth,
            { duration: 170, easing: EXIT_EASING },
            (finished) => {
              "worklet";
              if (finished) scheduleOnRN(onRead, id);
            },
          ),
        );
      } else {
        offset.set(
          withSpring(0, {
            duration: 300,
            dampingRatio: 1,
            velocity: event.canceled ? 0 : event.velocityX,
          }),
        );
      }
    },
  });

  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.get() }],
  }));
  const actionBackgroundStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.abs(offset.get()) / 8),
  }));
  const leftStyle = useAnimatedStyle(() => ({
    opacity: offset.get() > 0 ? 1 : 0,
  }));
  const rightStyle = useAnimatedStyle(() => ({
    opacity: offset.get() < 0 ? 1 : 0,
  }));
  const action = (
    <>
      <Ionicons
        name="checkmark"
        size={19}
        color={isDark ? "#bbf7d0" : "#166534"}
      />
      <Text
        className="shrink text-sm font-semibold text-green-800 dark:text-green-200"
        numberOfLines={1}
      >
        {label}
      </Text>
    </>
  );

  return (
    <GestureDetector gesture={pan} touchAction="pan-y">
      <View
        className="overflow-hidden rounded-2xl"
        collapsable={false}
        onLayout={({ nativeEvent }) => width.set(nativeEvent.layout.width)}
      >
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="absolute inset-0 flex-row items-center justify-between bg-green-100 px-4 dark:bg-green-950"
          style={actionBackgroundStyle}
        >
          <Animated.View
            className="max-w-[48%] flex-row items-center gap-1.5"
            style={leftStyle}
          >
            {action}
          </Animated.View>
          <Animated.View
            className="max-w-[48%] flex-row items-center gap-1.5"
            style={rightStyle}
          >
            {action}
          </Animated.View>
        </Animated.View>
        <Animated.View style={cardStyle}>{children}</Animated.View>
      </View>
    </GestureDetector>
  );
}
