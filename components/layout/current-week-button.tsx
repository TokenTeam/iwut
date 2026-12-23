import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, Text } from "react-native";

import { useT } from "@/lib/i18n";

export function CurrentWeekButton({
  hidden,
  onPress,
}: Readonly<{ hidden: boolean; onPress: () => void }>) {
  const t = useT();
  const today = new Date();
  return (
    <Pressable
      className="min-w-12 max-w-20 items-center"
      accessibilityRole="button"
      accessibilityLabel={t("course.backToWeek")}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? "no-hide-descendants" : "yes"}
      style={{ opacity: hidden ? 0 : 1 }}
      disabled={hidden}
      hitSlop={6}
      onPress={onPress}
    >
      <Ionicons name="today-outline" size={18} color="#3b82f6" />
      <Text
        style={{
          fontSize: 9,
          color: "#3b82f6",
          fontWeight: "500",
          marginTop: 1,
        }}
      >
        {t("common.monthDay", { m: today.getMonth() + 1, d: today.getDate() })}
      </Text>
    </Pressable>
  );
}
