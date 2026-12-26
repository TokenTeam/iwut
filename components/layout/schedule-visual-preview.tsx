import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { IconSymbol } from "@/components/ui/icon-symbol";
import { CourseCellBlur } from "./course-cell-blur";
import { CourseCellFill } from "./course-cell-fill";
import { sampleWallpaper, useWallpaper } from "@/hooks/use-wallpaper";
import { useT } from "@/lib/i18n";
import {
  courseCellColors,
  gridColors,
  scheduleLabelGray,
} from "@/lib/schedule-colors";
import {
  type ScheduleVisualSettings,
  useScheduleStore,
} from "@/store/schedule";

const padding = 12;
const gap = 6;
const dayHeight = 20;
const slotHeight = 52;
const slotTop = (row: number) =>
  padding + dayHeight + gap + row * (slotHeight + gap);
const rowCenter = (row: number) => slotTop(row) + slotHeight / 2;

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
  const wallpaper = useWallpaper(uri);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const palette = useScheduleStore((s) => s.colorPalette.colors);
  const imageOpacity = uri ? values.backgroundImageOpacity : 0;
  const {
    locatorBg,
    otherWeekBg,
    otherWeekBorderColor,
    otherWeekTextColor,
    adaptiveOtherWeekText,
  } = gridColors(
    dark,
    imageOpacity,
    values.locatorCellOpacity,
    values.otherWeekCellOpacity,
    values.enhanceVisibility,
  );

  const [sidebarWidth, setSidebarWidth] = useState(30);
  const pitch = (size.width - sidebarWidth - 2 * padding) / 4;
  const columnCenter = (index: number) =>
    padding + sidebarWidth + gap + (index + 0.5) * pitch - gap / 2;
  const sampleAt = (x: number, y: number) =>
    wallpaper && size.width
      ? sampleWallpaper(wallpaper, size.width, size.height, x, y)
      : undefined;
  const labelAt = (x: number, y: number) =>
    scheduleLabelGray(dark, imageOpacity, sampleAt(x, y), 1);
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
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setSize({ width, height });
        }}
        className="overflow-hidden"
        style={{
          padding,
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
        <CourseCellBlur
          preview
          dark={dark}
          uri={uri}
          backgroundOpacity={imageOpacity}
          backgroundBlur={values.backgroundImageBlurRadius}
          radius={values.courseCellBlurRadius}
          currentOpacity={values.courseCellOpacity}
          otherOpacity={values.otherWeekCellOpacity}
          width={size.width}
          height={size.height}
          rects={columns.map(({ row, other }, i) => ({
            left: columnCenter(i) - (pitch - gap) / 2,
            top: slotTop(row),
            width: Math.max(0, pitch - gap),
            height: slotHeight,
            other,
          }))}
        />
        <View className="flex-row" style={{ gap }}>
          <View
            onLayout={(e) => setSidebarWidth(e.nativeEvent.layout.width)}
            style={{ gap }}
          >
            <View style={styles.day} />
            {["1–2", "3–4"].map((label, i) => (
              <View key={label} style={styles.slot}>
                <Text
                  className="text-xs"
                  style={{
                    color: labelAt(padding + sidebarWidth / 2, rowCenter(i)),
                  }}
                >
                  {label}
                </Text>
              </View>
            ))}
          </View>
          {columns.map(({ day, name, room, row, other }, index) => (
            <View key={day} className="flex-1" style={{ gap }}>
              <Text
                style={[
                  styles.day,
                  {
                    color: labelAt(
                      columnCenter(index),
                      padding + dayHeight / 2,
                    ),
                  },
                ]}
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
                const muted = other && !adaptiveOtherWeekText;
                const colors = courseCellColors(
                  other ? otherWeekBg : color,
                  dark,
                  other
                    ? values.otherWeekCellOpacity
                    : values.courseCellOpacity,
                  imageOpacity,
                  values.enhanceVisibility,
                  values.enhanceVisibility
                    ? sampleAt(columnCenter(index), rowCenter(row))
                    : undefined,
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
                        ...(!muted && colors.shadow),
                        color: muted ? otherWeekTextColor : colors.nameColor,
                      }}
                      className="text-center text-xs font-semibold"
                    >
                      {name}
                    </Text>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      style={{
                        ...(!muted && colors.shadow),
                        color: muted ? otherWeekTextColor : colors.roomColor,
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
  day: { height: dayHeight },
  slot: {
    height: slotHeight,
    borderRadius: 6,
    overflow: "hidden",
    justifyContent: "center",
    paddingHorizontal: 2,
  },
});
