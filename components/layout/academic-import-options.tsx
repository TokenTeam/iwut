import { Pressable, Text } from "react-native";

import { IconSymbol } from "@/components/ui/icon-symbol";
import { useT } from "@/lib/i18n";
import type { AcademicSystem } from "@/services/academic-session";

export function AcademicImportOptions({
  iconColor,
  onSelect,
}: {
  iconColor: string;
  onSelect: (type: AcademicSystem) => void;
}) {
  const t = useT();
  return (
    <>
      <Pressable
        accessibilityRole="button"
        className="flex-row items-center px-5 py-3.5 active:bg-neutral-100 dark:active:bg-neutral-700"
        onPress={() => onSelect("bachelor")}
      >
        <IconSymbol name="school" size={22} color={iconColor} />
        <Text className="ml-3 flex-1 text-base text-neutral-800 dark:text-neutral-200">
          {t("course.bachelor")}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        className="flex-row items-center px-5 py-3.5 active:bg-neutral-100 dark:active:bg-neutral-700"
        onPress={() => onSelect("master")}
      >
        <IconSymbol name="menu-book" size={22} color={iconColor} />
        <Text className="ml-3 flex-1 text-base text-neutral-800 dark:text-neutral-200">
          {t("course.master")}
        </Text>
      </Pressable>
    </>
  );
}
