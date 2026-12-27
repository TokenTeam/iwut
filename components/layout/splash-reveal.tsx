import { useLayoutEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaFrame } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

const LOGO_SIZE = 200;
const UNIT = LOGO_SIZE / 1024;
const DURATION = 300;
const FADE = Easing.inOut(Easing.sin);

export function SplashReveal({
  backgroundColor,
  released,
  onFinish,
}: {
  backgroundColor: string;
  released: boolean;
  onFinish: () => void;
}) {
  const { width, height } = useSafeAreaFrame();
  const elapsed = useSharedValue(0);
  const edgeStyle = { flex: 1, backgroundColor };
  // logo 中菱形开口的中心是 (514, 525)，对角线长 206
  const endScale = Math.max(1, (width + height) / (206 * UNIT));

  useLayoutEffect(() => {
    if (!released) return;
    elapsed.set(
      withTiming(
        DURATION,
        { duration: DURATION, easing: Easing.linear },
        () => {
          scheduleOnRN(onFinish);
        },
      ),
    );
  }, [elapsed, onFinish, released]);

  const overlayStyle = useAnimatedStyle(() => {
    const time = elapsed.get();
    const scale = 1 + (endScale - 1) * Easing.cubic(time / DURATION);
    return {
      opacity: FADE(interpolate(time, [210, DURATION], [1, 0], "clamp")),
      transform: [
        { translateX: (1 - scale) * 2 * UNIT },
        { translateY: (1 - scale) * 13 * UNIT },
        { scale },
      ],
    };
  });
  const centerStyle = useAnimatedStyle(() => ({
    opacity: FADE(interpolate(elapsed.get(), [0, 60], [1, 0], "clamp")),
  }));

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, overlayStyle]}
    >
      <View style={edgeStyle} />
      <View style={styles.row}>
        <View style={edgeStyle} />
        <View>
          <Animated.View
            style={[StyleSheet.absoluteFill, { backgroundColor }, centerStyle]}
          />
          <Svg width={LOGO_SIZE} height={LOGO_SIZE} viewBox="0 0 1024 1024">
            <Path
              fill={backgroundColor}
              fillRule="evenodd"
              d="M0 0H1024V1024H0Z M514 385L654 525L514 665L374 525Z"
            />
            <Path
              fill="#81CCEE"
              d="M693 242L595 336L555 301L626 235Z M348 812L440 720L473 750L402 820Z"
            />
            <Path
              fill="#217A9E"
              fillRule="evenodd"
              d="M238 525L573 190H656L693 242H628L563 302L789 525L456 861H402L348 812H403L466 749Z M513 360L680 525L515 691L348 526Z"
            />
            <Path
              fill="#99D6F2"
              fillRule="evenodd"
              d="M330 526L513 342L698 525L515 709Z M411 526L513 422L617 525L514 628Z"
            />
          </Svg>
        </View>
        <View style={edgeStyle} />
      </View>
      <View style={edgeStyle} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row" },
});
