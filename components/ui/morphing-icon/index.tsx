import { View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  type DerivedValue,
  useAnimatedStyle,
  useDerivedValue,
} from "react-native-reanimated";
import Svg, { Circle, Path } from "react-native-svg";

import { withSnappy } from "./snappy";

export type MorphingIconProps = {
  icon: "circle-plus" | "menu" | "chevron";
  active: boolean;
  animate?: boolean;
  size: number;
  color: string;
  style?: StyleProp<ViewStyle>;
};

type GlyphProps = Pick<MorphingIconProps, "size" | "color"> & {
  progress: DerivedValue<number>;
};

const diagonalLogScale = Math.log((3 * Math.SQRT2) / 4);
const chevronCentroidOffset = 3 / 64;

function Stroke({
  size,
  color,
  progress,
  length,
  offset = 0,
  angle = 0,
  turn,
}: GlyphProps & {
  length: number;
  offset?: number;
  angle?: number;
  turn: number;
}) {
  const unit = size / 24;
  const motion = useAnimatedStyle(() => {
    const t = progress.get();
    return {
      transform: [
        { translateY: unit * offset * (1 - t) },
        { rotate: `${angle + turn * t}deg` },
        {
          scaleX: (length * Math.exp(diagonalLogScale * t) + 2) / (length + 2),
        },
      ],
    };
  });
  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          width: (length + 2) * unit,
          height: 2 * unit,
          borderRadius: unit,
          backgroundColor: color,
        },
        motion,
      ]}
    />
  );
}

function Chevron({ size, color, progress }: GlyphProps) {
  const motion = useAnimatedStyle(() => {
    const t = progress.get();
    const angle = -Math.PI * t;
    const offset = (size / 24) * chevronCentroidOffset;
    const shift = 2 * t - 1 + Math.cos(angle);
    const sine = Math.sin(angle);
    return {
      transform: [
        { translateX: offset * (shift - sine) },
        { translateY: offset * (shift + sine) },
        { rotate: `${angle}rad` },
      ],
    };
  });
  return (
    <Animated.View style={motion}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path
          d="M6 9l6 6 6-6"
          fill="none"
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </Animated.View>
  );
}

export function MorphingIcon({
  icon,
  active,
  animate = true,
  size,
  color,
  style,
}: Readonly<MorphingIconProps>) {
  const progress = useDerivedValue(() => {
    const target = active ? 1 : 0;
    return animate ? withSnappy(target) : target;
  });
  const glyph = { size, color, progress };
  return (
    <View
      aria-hidden
      style={[
        {
          width: size,
          height: size,
          alignItems: "center",
          justifyContent: "center",
        },
        style,
      ]}
    >
      {icon === "chevron" ? (
        <Chevron {...glyph} />
      ) : icon === "circle-plus" ? (
        <>
          <Svg width={size} height={size} viewBox="0 0 24 24">
            <Circle
              cx={12}
              cy={12}
              r={10}
              fill="none"
              stroke={color}
              strokeWidth={2}
            />
          </Svg>
          <Stroke {...glyph} length={8} turn={-45} />
          <Stroke {...glyph} length={8} angle={90} turn={-45} />
        </>
      ) : (
        <>
          <Stroke {...glyph} length={16} offset={-7} turn={-45} />
          <Stroke {...glyph} length={16} turn={45} />
          <Stroke {...glyph} length={16} offset={7} turn={-45} />
        </>
      )}
    </View>
  );
}
