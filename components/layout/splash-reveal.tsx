import { useLayoutEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaFrame } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

const LOGO_SIZE = 200;
const UNIT = LOGO_SIZE / 1024;
const OPENING = "M411 526L513 422L617 525L514 628Z";
const PULLBACK_MS = 160;
const DURATION = PULLBACK_MS + 280;
const MIN_SCALE = 0.86;
const EASE_IN_OUT = Easing.inOut(Easing.sin);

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
  // 后撤到最小尺寸时，遮罩仍需盖住屏幕四边
  const overscan =
    Math.ceil((Math.max(width, height) / 2) * (1 / MIN_SCALE - 1)) + 1;
  // logo 中菱形开口的中心是 (514, 525)，对角线长 206
  const endScale = Math.max(1, ((width + height) * 1.04) / (206 * UNIT));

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

  const progress = useDerivedValue(() =>
    interpolate(elapsed.get(), [PULLBACK_MS, DURATION], [0, 1], "clamp"),
  );
  const overlayStyle = useAnimatedStyle(() => {
    const time = elapsed.get();
    const scale =
      time < PULLBACK_MS
        ? 1 - (1 - MIN_SCALE) * EASE_IN_OUT(time / PULLBACK_MS)
        : MIN_SCALE + (endScale - MIN_SCALE) * Easing.cubic(progress.get());
    return {
      transform: [
        { translateX: (1 - scale) * 2 * UNIT },
        { translateY: (1 - scale) * 13 * UNIT },
        { scale },
      ],
    };
  });
  const logoStyle = useAnimatedStyle(() => ({
    opacity: 1 - EASE_IN_OUT(progress.get()),
  }));
  const centerStyle = useAnimatedStyle(() => ({
    opacity: EASE_IN_OUT(
      interpolate(
        elapsed.get(),
        [PULLBACK_MS, PULLBACK_MS + 70],
        [1, 0],
        "clamp",
      ),
    ),
  }));

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { margin: -overscan }, overlayStyle]}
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
              d={`M0 0H1024V1024H0Z ${OPENING}`}
            />
          </Svg>
          <Animated.View style={[StyleSheet.absoluteFill, logoStyle]}>
            <Svg width={LOGO_SIZE} height={LOGO_SIZE} viewBox="0 0 1024 1024">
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
                d={`M330 526L513 342L698 525L515 709Z ${OPENING}`}
              />
            </Svg>
          </Animated.View>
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
