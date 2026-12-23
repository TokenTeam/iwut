import { startTransition, useCallback, useMemo, useRef } from "react";
import { Text, useWindowDimensions, View } from "react-native";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { CurrentWeekButton } from "./current-week-button";
import {
  ScrollPicker,
  type ScrollPickerHandle,
} from "@/components/ui/scroll-picker";
import { MAX_WEEK } from "@/lib/course-weeks";
import { getTermWeekRange, isVacation } from "@/lib/date";
import { useT } from "@/lib/i18n";

export function WeekPickerSheet({
  visible,
  week,
  currentWeek,
  termStart,
  onSelect,
  onClose,
}: Readonly<{
  visible: boolean;
  week: number;
  currentWeek: number;
  termStart: string;
  onSelect: (week: number) => void;
  onClose: () => void;
}>) {
  const t = useT();
  const picker = useRef<ScrollPickerHandle>(null);
  const { height } = useWindowDimensions();
  const range = getTermWeekRange(termStart, week);
  const inTerm = !!range && !isVacation(termStart);
  const items = useMemo(
    () =>
      Array.from({ length: MAX_WEEK }, (_, i) => {
        const name = t("common.weekN", { n: i + 1 });
        return inTerm && i + 1 === currentWeek
          ? name + " · " + t("course.thisWeek")
          : name;
      }),
    [t, currentWeek, inTerm],
  );
  const select = useCallback(
    (index: number) => startTransition(() => onSelect(index + 1)),
    [onSelect],
  );
  const label = t("common.weekN", { n: week });
  const dates = range?.map((day) => t("common.monthDay", day)).join(" – ");

  return (
    <BottomSheet visible={visible} disableAndroidSwipe onClose={onClose}>
      <View className="flex-row items-center px-5 pb-2">
        <View className="flex-1">
          <Text
            accessibilityRole="header"
            className="text-lg font-semibold text-neutral-900 dark:text-neutral-100"
          >
            {label}
          </Text>
          {dates && (
            <Text
              className="mt-0.5 text-sm text-neutral-500 dark:text-neutral-400"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {dates}
            </Text>
          )}
        </View>
        <CurrentWeekButton
          hidden={!inTerm || week === currentWeek}
          onPress={() => picker.current?.select(currentWeek - 1)}
        />
      </View>
      <View className="pb-4">
        <ScrollPicker
          ref={picker}
          items={items}
          itemHeight={44}
          visibleCount={height < 430 ? 3 : 5}
          selectedIndex={week - 1}
          onSelect={select}
        />
      </View>
    </BottomSheet>
  );
}
