import { LinearGradient } from "expo-linear-gradient";
import {
  memo,
  type Ref,
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  Pressable,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Animated, {
  type SharedValue,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { useColorScheme } from "@/hooks/use-color-scheme";
import { useHaptics } from "@/hooks/use-haptics";

const lineColors = [
  "transparent",
  "rgba(180,180,180,0.4)",
  "transparent",
] as const;

export type ScrollPickerHandle = { select: (index: number) => void };

export function ScrollPicker({
  ref,
  items,
  selectedIndex,
  onSelect,
  itemHeight = 36,
  visibleCount = 5,
}: Readonly<{
  ref?: Ref<ScrollPickerHandle>;
  items: string[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  itemHeight?: number;
  visibleCount?: number;
}>) {
  const padding = Math.floor(visibleCount / 2) * itemHeight;
  const list = useRef<ScrollViewInstance>(null);
  const lastSelection = useRef(selectedIndex);
  const [initialOffset] = useState(() => ({
    x: 0,
    y: selectedIndex * itemHeight,
  }));
  const offset = useSharedValue(initialOffset.y);
  const interacting = useSharedValue(false);
  const lastFeedback = useRef(0);
  const haptic = useHaptics();
  const reduceMotion = useReducedMotion();
  const dark = useColorScheme() === "dark";
  const surface = dark ? "#262626" : "#ffffff";
  const transparent = dark ? "#26262600" : "#ffffff00";
  const lastIndex = items.length - 1;

  const select = useCallback(
    (index: number) => {
      if (lastSelection.current === index) return;
      lastSelection.current = index;
      const now = Date.now();
      if (now - lastFeedback.current >= 70) {
        lastFeedback.current = now;
        haptic();
      }
      onSelect(index);
    },
    [haptic, onSelect],
  );

  const scroll = useAnimatedScrollHandler({
    onBeginDrag: () => {
      interacting.set(true);
    },
    onScroll: (event) => {
      offset.set(event.contentOffset.y);
    },
    onMomentumEnd: (event) => {
      offset.set(event.contentOffset.y);
    },
  });

  useAnimatedReaction(
    () =>
      interacting.get()
        ? Math.max(
            0,
            Math.min(lastIndex, Math.round(offset.get() / itemHeight)),
          )
        : -1,
    (index, previous) => {
      if (index >= 0 && index !== previous) {
        scheduleOnRN(select, index);
      }
    },
  );

  const highlight = useAnimatedStyle(() => {
    const position = offset.get() / itemHeight;
    const distance = Math.abs(position - Math.round(position));
    return {
      transform: [{ translateY: -offset.get() }],
      opacity: reduceMotion ? 1 : 1 - distance * 0.5,
    };
  });

  const pressItem = useCallback(
    (index: number) => {
      interacting.set(false);
      list.current?.scrollTo({
        y: index * itemHeight,
        animated: !reduceMotion,
      });
      select(index);
    },
    [interacting, itemHeight, reduceMotion, select],
  );

  useImperativeHandle(ref, () => ({ select: pressItem }), [pressItem]);

  return (
    <View style={{ height: itemHeight * visibleCount }}>
      <Animated.ScrollView
        ref={list}
        contentOffset={initialOffset}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        bounces={false}
        overScrollMode="never"
        snapToInterval={itemHeight}
        decelerationRate="fast"
        contentContainerStyle={{ paddingVertical: padding }}
        onScroll={scroll}
        scrollEventThrottle={16}
      >
        {items.map((item, index) => (
          <PickerRow
            key={index}
            item={item}
            index={index}
            itemHeight={itemHeight}
            offset={offset}
            reduceMotion={reduceMotion}
            selected={index === selectedIndex}
            onPress={pressItem}
          />
        ))}
      </Animated.ScrollView>
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={StyleSheet.absoluteFill}
      >
        <LinearGradient
          colors={[surface, transparent]}
          style={{ height: padding }}
        />
        <View
          style={{
            height: itemHeight,
            overflow: "hidden",
            backgroundColor: surface,
          }}
        >
          <Animated.View
            style={[
              { position: "absolute", left: 0, right: 0, top: 0 },
              highlight,
            ]}
          >
            {items.map((item, index) => (
              <Text
                key={index}
                numberOfLines={1}
                className="text-center text-lg font-semibold text-neutral-900 dark:text-neutral-100"
                style={{
                  height: itemHeight,
                  lineHeight: itemHeight,
                  includeFontPadding: false,
                }}
              >
                {item}
              </Text>
            ))}
          </Animated.View>
          <LinearGradient
            colors={lineColors}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={{ height: 1 }}
          />
          <View style={{ flex: 1 }} />
          <LinearGradient
            colors={lineColors}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={{ height: 1 }}
          />
        </View>
        <LinearGradient
          colors={[transparent, surface]}
          style={{ height: padding }}
        />
      </View>
    </View>
  );
}

const PickerRow = memo(function PickerRow({
  item,
  index,
  itemHeight,
  selected,
  offset,
  reduceMotion,
  onPress,
}: Readonly<{
  item: string;
  index: number;
  itemHeight: number;
  selected: boolean;
  offset: SharedValue<number>;
  reduceMotion: boolean;
  onPress: (index: number) => void;
}>) {
  const wheel = useAnimatedStyle(() => {
    if (reduceMotion) return {};
    const distance = index - offset.get() / itemHeight;
    const angle = Math.max(-1.2, Math.min(1.2, distance * 0.48));
    return {
      transform: [
        { perspective: 480 },
        { translateY: ((Math.sin(angle) - angle) * itemHeight) / 0.48 },
        { rotateX: -angle + "rad" },
        { scale: 0.83 + 0.17 * Math.cos(angle) },
      ],
    };
  });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => onPress(index)}
      style={{ height: itemHeight }}
      className="items-center justify-center"
    >
      <Animated.Text
        style={wheel}
        numberOfLines={1}
        className="text-center text-base text-neutral-400 dark:text-neutral-500"
      >
        {item}
      </Animated.Text>
    </Pressable>
  );
});
