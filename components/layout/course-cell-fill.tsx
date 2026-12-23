import { StyleSheet, View } from "react-native";

export function CourseCellFill({
  color,
  opacity,
}: {
  color: string;
  opacity: number;
}) {
  return (
    <View
      pointerEvents="none"
      collapsable={false}
      style={[
        StyleSheet.absoluteFill,
        { borderRadius: 6, backgroundColor: color, opacity },
      ]}
    />
  );
}
