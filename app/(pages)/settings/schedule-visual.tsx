import { Slider } from "@react-native-assets/slider";
import { Stack } from "expo-router";
import { useState } from "react";
import {
  ScrollView,
  Switch,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useShallow } from "zustand/react/shallow";

import { ScheduleVisualPreview } from "@/components/layout/schedule-visual-preview";
import { ConfirmSheet } from "@/components/ui/confirm-sheet";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { MenuGroup, MenuItem } from "@/components/ui/menu-item";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useMarkRouteInteractive } from "@/hooks/use-mark-route-interactive";
import { useT } from "@/lib/i18n";
import { DEFAULT_SCHEDULE_VISUAL, useScheduleStore } from "@/store/schedule";

const cellFields = [
  "courseCellOpacity",
  "otherWeekCellOpacity",
  "locatorCellOpacity",
  "courseCellBlurRadius",
] as const;
const backgroundFields = [
  "backgroundImageOpacity",
  "backgroundImageBlurRadius",
] as const;
type Field = (typeof cellFields)[number] | (typeof backgroundFields)[number];

export default function ScheduleVisualScreen() {
  useMarkRouteInteractive();
  const t = useT();
  const { height, fontScale } = useWindowDimensions();
  const dark = useColorScheme() === "dark";
  const accent = dark ? "#60a5fa" : "#2563eb";
  const [confirmReset, setConfirmReset] = useState(false);
  const [activeSlider, setActiveSlider] = useState<Field | null>(null);
  const [draft, setDraft] = useState<{ field: Field; value: number } | null>(
    null,
  );
  const settings = useScheduleStore(
    useShallow((s) => ({
      enhanceVisibility: s.enhanceVisibility,
      backgroundImageOpacity: s.backgroundImageOpacity,
      backgroundImageBlurRadius: s.backgroundImageBlurRadius,
      courseCellBlurRadius: s.courseCellBlurRadius,
      courseCellOpacity: s.courseCellOpacity,
      otherWeekCellOpacity: s.otherWeekCellOpacity,
      locatorCellOpacity: s.locatorCellOpacity,
    })),
  );
  const values = draft ? { ...settings, [draft.field]: draft.value } : settings;
  const canReset = (
    ["enhanceVisibility", ...cellFields, ...backgroundFields] as const
  ).some((field) => settings[field] !== DEFAULT_SCHEDULE_VISUAL[field]);
  const labels = {
    courseCellBlurRadius: t("scheduleVisual.cellBlur"),
    courseCellOpacity: t("scheduleVisual.courseCellOpacity"),
    otherWeekCellOpacity: t("scheduleVisual.otherWeekCellOpacity"),
    locatorCellOpacity: t("scheduleVisual.locatorCellOpacity"),
    backgroundImageOpacity: t("scheduleVisual.bgOpacity"),
    backgroundImageBlurRadius: t("scheduleVisual.bgBlur"),
  };

  const icons = {
    courseCellBlurRadius: ["blur-on", "#8B5CF6"],
    courseCellOpacity: ["dashboard", "#34C759"],
    otherWeekCellOpacity: ["event-busy", "#64748B"],
    locatorCellOpacity: ["my-location", "#FF9500"],
    backgroundImageOpacity: ["opacity", "#0EA5E9"],
    backgroundImageBlurRadius: ["blur-on", "#8B5CF6"],
  } as const;

  const renderSlider = (field: Field) => {
    const unlock = () =>
      setActiveSlider((active) => (active === field ? null : active));
    const [icon, iconBg] = icons[field];
    const blur = field.endsWith("BlurRadius");
    const max = field === "courseCellBlurRadius" ? 20 : blur ? 30 : 100;
    const factor = blur ? 1 : 100;
    const number = Math.round(values[field] * factor);
    const display = blur
      ? t("scheduleVisual.blurValue", { n: number })
      : number + "%";
    const commit = (next: number) => {
      const value = Math.max(0, Math.min(max, Math.round(next))) / factor;
      if (value !== settings[field])
        useScheduleStore.setState({ [field]: value });
      setDraft(null);
    };
    return (
      <View key={field} className="flex-row items-start gap-3 px-4 pb-1 pt-3">
        <View
          className="size-8 items-center justify-center rounded-lg"
          style={{ backgroundColor: iconBg }}
        >
          <IconSymbol name={icon} size={18} color="#fff" />
        </View>
        <View className="flex-1">
          <View className="min-h-8 flex-row items-center gap-3">
            <Text className="flex-1 text-base text-neutral-900 dark:text-neutral-100">
              {labels[field]}
            </Text>
            <Text
              className="text-sm text-neutral-500 dark:text-neutral-400"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {display}
            </Text>
          </View>
          <Slider
            onStartShouldSetResponderCapture={() => {
              setActiveSlider(field);
              return false;
            }}
            onTouchEnd={unlock}
            onTouchCancel={unlock}
            onSlidingStart={() => setActiveSlider(field)}
            accessible
            accessibilityLabel={labels[field]}
            accessibilityRole="adjustable"
            accessibilityValue={{ min: 0, max, now: number, text: display }}
            accessibilityActions={[
              { name: "increment" },
              { name: "decrement" },
            ]}
            onAccessibilityAction={({ nativeEvent }) =>
              commit(number + (nativeEvent.actionName === "increment" ? 1 : -1))
            }
            value={number}
            maximumValue={max}
            step={1}
            onValueChange={(next) => setDraft({ field, value: next / factor })}
            onSlidingComplete={(next) => {
              unlock();
              commit(next);
            }}
            minimumTrackTintColor={dark ? "#72adff" : "#438cf5"}
            maximumTrackTintColor={dark ? "#414751" : "#e6edf7"}
            thumbTintColor={accent}
            thumbStyle={{
              borderWidth: 4,
              borderColor: dark ? "#404040" : "#fff",
              boxShadow: dark
                ? "0 1px 5px rgba(0,0,0,0.55)"
                : "0 1px 5px rgba(15,40,80,0.22)",
            }}
            thumbSize={22}
            trackHeight={7}
            style={{ height: 40, marginHorizontal: 10, marginTop: -4 }}
          />
        </View>
      </View>
    );
  };

  return (
    <>
      <Stack.Screen options={{ title: t("scheduleVisual.title") }} />
      <ScrollView
        scrollEnabled={activeSlider === null}
        className="flex-1 bg-neutral-100 dark:bg-neutral-900"
        contentInsetAdjustmentBehavior="automatic"
        stickyHeaderIndices={height > 575 && fontScale < 1.5 ? [0] : undefined}
        contentContainerStyle={{ paddingBottom: 40 }}
      >
        <View className="bg-neutral-100 px-4 pt-4 pb-4 dark:bg-neutral-900">
          <ScheduleVisualPreview
            key={dark ? "dark" : "light"}
            values={values}
            initialDark={dark}
          />
        </View>
        <View className="px-4">
          <MenuGroup title={t("scheduleVisual.cellsGroup")}>
            <MenuItem
              icon="visibility"
              iconBg="#3b82f6"
              label={t("scheduleVisual.enhanceVisibility")}
              showArrow={false}
              right={
                <Switch
                  accessibilityLabel={t("scheduleVisual.enhanceVisibility")}
                  value={settings.enhanceVisibility}
                  onValueChange={(enhanceVisibility) => {
                    useScheduleStore.setState({ enhanceVisibility });
                  }}
                />
              }
            />
            {cellFields.map(renderSlider)}
          </MenuGroup>
          <MenuGroup title={t("scheduleVisual.backgroundGroup")}>
            {backgroundFields.map(renderSlider)}
          </MenuGroup>
          <MenuGroup>
            <MenuItem
              icon="restart-alt"
              iconBg="#3b82f6"
              label={t("scheduleVisual.reset")}
              disabled={!canReset}
              showArrow={false}
              onPress={() => setConfirmReset(true)}
            />
          </MenuGroup>
        </View>
      </ScrollView>
      <ConfirmSheet
        visible={confirmReset}
        onClose={() => setConfirmReset(false)}
        title={t("scheduleVisual.reset")}
        description={t("scheduleVisual.resetDescription")}
        onConfirm={() => {
          setConfirmReset(false);
          setDraft(null);
          useScheduleStore.getState().resetScheduleVisual();
        }}
      />
    </>
  );
}
