import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { IconSymbol } from "@/components/ui/icon-symbol";
import { CourseCellFill } from "./course-cell-fill";
import { useT } from "@/lib/i18n";
import { courseCellColors, gridColors } from "@/lib/schedule-colors";
import {
  type ScheduleVisualSettings,
  useScheduleStore,
} from "@/store/schedule";

export function ScheduleVisualPreview({
  values,
  initialDark,
}: {
  initialDark: boolean;
  values: ScheduleVisualSettings;
}) {
  const t = useT();
  const [dark, setDark] = useState(initialDark);

  const uri = useScheduleStore((s) => s.backgroundImageUri);
  const palette = useScheduleStore((s) => s.colorPalette.colors);
  const imageOpacity = uri ? values.backgroundImageOpacity : 0;
  const { locatorBg, otherWeekBg, otherWeekBorderColor, otherWeekTextColor } =
    gridColors(
      dark,
      imageOpacity,
      values.locatorCellOpacity,
      values.otherWeekCellOpacity,
    );

  const columns = [
    {
      day: t("schedule.weekday.mon"),
      name: t("scheduleVisual.math"),
      room: "A · 302",
      row: 0,
    },
    {
      day: t("schedule.weekday.tue"),
      name: t("scheduleVisual.english"),
      room: "B · 105",
      row: 1,
    },
    {
      day: t("schedule.weekday.wed"),
      name: t("scheduleVisual.physics"),
      room: t("schedule.otherWeekTag"),
      row: 0,
      other: true,
    },
    {
      day: t("schedule.weekday.thu"),
      name: t("scheduleVisual.design"),
      room: "D · 208",
      row: 1,
    },
  ];
  return (
    <View
      className="overflow-hidden rounded-xl"
      style={{ backgroundColor: dark ? "#262626" : "#fff" }}
    >
      <View className="min-h-12 flex-row items-center justify-between px-4">
        <Text
          accessibilityRole="header"
          className="text-base"
          style={{ color: dark ? "#f5f5f5" : "#171717" }}
        >
          {t("scheduleVisual.preview")}
        </Text>
        <View
          className="flex-row rounded-lg p-0.5"
          style={{ backgroundColor: dark ? "#171717" : "#f5f5f5" }}
        >
          {[false, true].map((mode) => (
            <Pressable
              key={String(mode)}
              accessibilityRole="button"
              accessibilityState={{ selected: dark === mode }}
              accessibilityLabel={t(
                mode ? "appearance.themeDark" : "appearance.themeLight",
              )}
              hitSlop={{ top: 6, bottom: 6 }}
              className="h-7 w-11 items-center justify-center rounded-md"
              style={{
                backgroundColor:
                  dark === mode ? (dark ? "#525252" : "#fff") : "transparent",
              }}
              onPress={() => setDark(mode)}
            >
              <IconSymbol
                name={mode ? "dark-mode" : "light-mode"}
                size={18}
                color={
                  dark === mode
                    ? dark
                      ? "#fff"
                      : "#171717"
                    : dark
                      ? "#a3a3a3"
                      : "#737373"
                }
              />
            </Pressable>
          ))}
        </View>
      </View>
      <View
        className="overflow-hidden p-3"
        style={{
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: dark ? "#404040" : "#e5e5e5",
          backgroundColor: dark ? "#000" : "#fff",
        }}
      >
        {uri && values.backgroundImageOpacity > 0 && (
          <Image
            source={{ uri }}
            contentFit="cover"
            blurRadius={values.backgroundImageBlurRadius}
            style={[
              StyleSheet.absoluteFill,
              { opacity: values.backgroundImageOpacity },
            ]}
          />
        )}
        <View className="flex-row gap-1.5">
          <View className="gap-1.5">
            <View style={styles.day} />
            {["1–2", "3–4"].map((label) => (
              <View key={label} style={styles.slot}>
                <Text
                  className="text-xs"
                  style={{ color: dark ? "#a3a3a3" : "#737373" }}
                >
                  {label}
                </Text>
              </View>
            ))}
          </View>
          {columns.map(({ day, name, room, row, other }, index) => (
            <View key={day} className="flex-1 gap-1.5">
              <Text
                style={[styles.day, { color: dark ? "#d4d4d4" : "#525252" }]}
                className="text-center text-xs font-medium"
              >
                {day}
              </Text>
              {[0, 1].map((position) => {
                if (row !== position)
                  return (
                    <View
                      key={position}
                      style={[styles.slot, { backgroundColor: locatorBg }]}
                    />
                  );
                const color = palette[index % palette.length] ?? "#3b82f6";
                const colors = courseCellColors(
                  color,
                  dark,
                  values.courseCellOpacity,
                  imageOpacity,
                );
                return (
                  <View
                    key={position}
                    style={[
                      styles.slot,
                      other && {
                        borderColor: otherWeekBorderColor,
                        borderWidth: 1,
                      },
                    ]}
                  >
                    <CourseCellFill
                      color={other ? otherWeekBg : colors.background}
                      opacity={
                        other
                          ? values.otherWeekCellOpacity
                          : values.courseCellOpacity
                      }
                    />
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      style={{
                        color: other ? otherWeekTextColor : colors.nameColor,
                      }}
                      className="text-center text-xs font-semibold"
                    >
                      {name}
                    </Text>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      style={{
                        color: other ? otherWeekTextColor : colors.roomColor,
                      }}
                      className="mt-0.5 text-center text-[10px]"
                    >
                      {room}
                    </Text>
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  day: { height: 20 },
  slot: {
    height: 52,
    borderRadius: 6,
    overflow: "hidden",
    justifyContent: "center",
    paddingHorizontal: 2,
  },
});
