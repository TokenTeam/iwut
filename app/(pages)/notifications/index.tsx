import Ionicons from "@expo/vector-icons/Ionicons";
import { FlashList } from "@shopify/flash-list";
import { router, Stack } from "expo-router";
import ChevronDown from "lucide/dist/esm/icons/chevron-down.mjs";
import ChevronUp from "lucide/dist/esm/icons/chevron-up.mjs";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
  type AccessibilityActionEvent,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import Toast from "react-native-toast-message";
import { scheduleOnRN } from "react-native-worklets";

import { StackScreenContent } from "@/components/layout/stack-screen-content";
import { TabBackground } from "@/components/layout/tab-background";
import { MorphingIcon } from "@/components/ui/morphing-icon";
import { SwipeToRead } from "@/components/ui/swipe-to-read";
import {
  setNotificationsRead,
  useNotifications,
} from "@/hooks/use-announcements";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useHaptics } from "@/hooks/use-haptics";
import { useMarkRouteInteractive } from "@/hooks/use-mark-route-interactive";
import { useMinuteNow } from "@/hooks/use-minute-now";
import { languages, useResolvedLang, useT } from "@/lib/i18n";
import {
  getNotificationLinkKind,
  type AppNotification,
} from "@/lib/notifications";
import { useAnnouncementStore } from "@/store/announcements";

const UNDO_DURATION_MS = 5000;
const LIST_CONTENT_POSITION = { disabled: true };
const READ_SECTION = "_read-section";
const READ_FADE_IN_DELAY_MS = 50;
const READ_FADE_IN_MS = 170;
const READ_FADE_OUT_MS = 100;
const CARD_CLASS = "rounded-2xl bg-white dark:bg-neutral-800";
const styles = StyleSheet.create({
  list: { flex: 1, minHeight: 0 },
  listContent: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 24 },
  separator: { height: 10 },
});

function NotificationCardGap() {
  return <View style={styles.separator} />;
}

export default function NotificationsScreen() {
  useMarkRouteInteractive();
  const t = useT();
  const language = useResolvedLang();
  const haptic = useHaptics();
  const isDark = useColorScheme() === "dark";
  const nowMs = useMinuteNow();
  const { notifications, readIds } = useNotifications(nowMs);
  const fetchAnnouncements = useAnnouncementStore((s) => s.fetch);
  const fetching = useAnnouncementStore((s) => s.fetching);
  const fetchFailed = useAnnouncementStore((s) => s.fetchFailed);
  const fetchedAt = useAnnouncementStore((s) => s.fetchedAt);
  const [undoIds, setUndoIds] = useState<string[]>([]);
  const [readSection, setReadSection] = useState<
    "collapsed" | "expanded" | "collapsing"
  >("collapsed");
  const readExpanded = readSection === "expanded";
  const reducedMotion = useReducedMotion();
  const readOpacity = useSharedValue(0);
  const readCardStyle = useAnimatedStyle(() => ({
    opacity: readOpacity.get(),
  }));

  const unread: AppNotification[] = [];
  const read: AppNotification[] = [];
  for (const notification of notifications) {
    const group = readIds.has(notification.id) ? read : unread;
    group.push(notification);
  }
  const rows: (AppNotification | typeof READ_SECTION)[] = read.length
    ? [...unread, READ_SECTION, ...(readSection === "collapsed" ? [] : read)]
    : unread;
  const today = new Date(nowMs).toDateString();
  const { timeFormat, dateFormat } = useMemo(() => {
    const locale = languages[language].formatLocale;
    return {
      timeFormat: new Intl.DateTimeFormat(locale, {
        hour: "numeric",
        minute: "2-digit",
      }),
      dateFormat: new Intl.DateTimeFormat(locale, {
        month: "short",
        day: "numeric",
      }),
    };
  }, [language]);

  useEffect(() => {
    if (!undoIds.length) return;
    const timeout = setTimeout(() => setUndoIds([]), UNDO_DURATION_MS);
    return () => clearTimeout(timeout);
  }, [undoIds]);

  const markRead = useCallback(
    (ids: string[]) => {
      haptic();
      setNotificationsRead(ids, true);
      setUndoIds(ids);
    },
    [haptic],
  );

  const markSingleRead = useCallback(
    (id: string) => markRead([id]),
    [markRead],
  );

  const openNotificationLink = ({ url }: AppNotification) => {
    const kind = getNotificationLinkKind(url);
    if (!url || !kind) return;
    haptic();
    if (kind === "internal") {
      router.push(url as never);
      return;
    }
    Linking.openURL(url).catch(() =>
      Toast.show({
        type: "error",
        text1: t("browser.externalOpenFailed"),
        position: "bottom",
      }),
    );
  };

  const undoMarkAll = () => {
    haptic();
    setNotificationsRead(undoIds, false);
    setUndoIds([]);
  };

  const refresh = () => {
    void fetchAnnouncements({ force: true });
  };

  const finishReadCollapse = () => {
    setReadSection((state) => (state === "collapsing" ? "collapsed" : state));
  };

  const toggleReadSection = () => {
    haptic();
    if (reducedMotion) {
      readOpacity.set(readExpanded ? 0 : 1);
      setReadSection(readExpanded ? "collapsed" : "expanded");
      return;
    }

    if (readExpanded) {
      setReadSection("collapsing");
      readOpacity.set(
        withTiming(0, { duration: READ_FADE_OUT_MS }, (finished) => {
          if (finished) scheduleOnRN(finishReadCollapse);
        }),
      );
      return;
    }

    setReadSection("expanded");
    const fadeIn = withTiming(1, { duration: READ_FADE_IN_MS });
    readOpacity.set(
      readSection === "collapsed"
        ? withDelay(READ_FADE_IN_DELAY_MS, fadeIn)
        : fadeIn,
    );
  };

  return (
    <StackScreenContent background={<TabBackground windowAnchor="bottom" />}>
      <Stack.Screen
        options={{
          title: t("notifications.title"),
          headerRight:
            unread.length > 0
              ? () => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("notifications.markAllRead")}
                    accessibilityHint={t("notifications.markAllReadHint")}
                    className="h-11 w-11 items-center justify-center rounded-full active:opacity-60"
                    onPress={() => markRead(unread.map(({ id }) => id))}
                  >
                    <Ionicons
                      accessible={false}
                      name="checkmark"
                      size={25}
                      color={isDark ? "#4ade80" : "#15803d"}
                    />
                  </Pressable>
                )
              : undefined,
        }}
      />

      <FlashList
        data={rows}
        extraData={readIds}
        keyExtractor={(item) =>
          item === READ_SECTION ? READ_SECTION : item.id
        }
        getItemType={(item) => {
          if (item === READ_SECTION) return "section";
          return readIds.has(item.id) ? "read" : "unread";
        }}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        maintainVisibleContentPosition={LIST_CONTENT_POSITION}
        ItemSeparatorComponent={NotificationCardGap}
        onRefresh={refresh}
        refreshing={fetching}
        ListEmptyComponent={
          <View className="items-center gap-3 px-5 py-12">
            {fetching && fetchedAt === null ? (
              <ActivityIndicator />
            ) : (
              <>
                <View className="h-12 w-12 items-center justify-center rounded-full bg-neutral-100 dark:bg-neutral-700">
                  <Ionicons
                    name={
                      fetchFailed
                        ? "cloud-offline-outline"
                        : "notifications-outline"
                    }
                    size={24}
                    color={isDark ? "#d4d4d4" : "#525252"}
                  />
                </View>
                <Text className="text-center font-semibold text-neutral-700 dark:text-neutral-200">
                  {t(
                    fetchFailed
                      ? "notifications.loadFailed"
                      : "notifications.empty",
                  )}
                </Text>
                {fetchFailed && (
                  <Pressable
                    accessibilityRole="button"
                    className="min-h-11 justify-center px-4 active:opacity-60"
                    onPress={refresh}
                  >
                    <Text className="font-semibold text-blue-600 dark:text-blue-400">
                      {t("notifications.retry")}
                    </Text>
                  </Pressable>
                )}
              </>
            )}
          </View>
        }
        renderItem={({ item }) => {
          if (item === READ_SECTION) {
            const label = t(
              readExpanded
                ? "notifications.collapseRead"
                : "notifications.expandRead",
            );
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ expanded: readExpanded }}
                accessibilityValue={{
                  text: t("notifications.readCount", { n: read.length }),
                }}
                className="min-h-12 flex-row items-center gap-2 rounded-2xl bg-white px-4 py-2 active:bg-neutral-100 dark:bg-neutral-800 dark:active:bg-neutral-700"
                onPress={toggleReadSection}
              >
                <Text className="min-w-0 flex-1 text-sm font-medium text-neutral-700 dark:text-neutral-300">
                  {label}
                </Text>
                <Text className="text-sm tabular-nums text-neutral-500 dark:text-neutral-400">
                  {read.length}
                </Text>
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  className="h-6 w-6 items-center justify-center"
                >
                  <MorphingIcon
                    icon={readExpanded ? ChevronUp : ChevronDown}
                    size={16}
                    color={isDark ? "#a3a3a3" : "#737373"}
                  />
                </View>
              </Pressable>
            );
          }

          const unreadItem = !readIds.has(item.id);
          const linkKind = getNotificationLinkKind(item.url);
          const start = new Date(item.startAt ?? "");
          const date = Number.isFinite(start.getTime())
            ? (start.toDateString() === today ? timeFormat : dateFormat).format(
                start,
              )
            : null;

          const content = (
            <View className="gap-2 p-4">
              <View className="flex-row items-start gap-2">
                <Text
                  className={`min-w-0 flex-1 text-base leading-[21px] ${
                    unreadItem
                      ? "font-bold text-neutral-900 dark:text-neutral-50"
                      : "font-semibold text-neutral-700 dark:text-neutral-200"
                  }`}
                >
                  {item.title}
                </Text>
                {(unreadItem || date || linkKind) && (
                  <View className="min-h-[21px] max-w-[45%] flex-row items-center gap-1.5">
                    {unreadItem && (
                      <View className="h-2 w-2 rounded-full bg-blue-500 dark:bg-blue-400" />
                    )}
                    {date && (
                      <Text className="shrink text-right text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
                        {date}
                      </Text>
                    )}
                    {linkKind && (
                      <Ionicons
                        accessible={false}
                        importantForAccessibility="no"
                        name={
                          linkKind === "external"
                            ? "open-outline"
                            : "chevron-forward"
                        }
                        size={15}
                        color={isDark ? "#a3a3a3" : "#737373"}
                      />
                    )}
                  </View>
                )}
              </View>
              {item.body ? (
                <Text className="text-sm leading-5 text-neutral-700 dark:text-neutral-300">
                  {item.body}
                </Text>
              ) : null}
            </View>
          );

          const markReadLabel = t("notifications.markRead");
          const readAccessibility = unreadItem
            ? {
                accessible: true,
                accessibilityValue: { text: t("notifications.unread") },
                accessibilityActions: [
                  { name: "markRead", label: markReadLabel },
                ],
                onAccessibilityAction: ({
                  nativeEvent,
                }: AccessibilityActionEvent) => {
                  if (nativeEvent.actionName === "markRead")
                    markSingleRead(item.id);
                },
              }
            : {};
          const card = linkKind ? (
            <Pressable
              {...readAccessibility}
              accessibilityRole="link"
              className={`${CARD_CLASS} active:bg-neutral-100 dark:active:bg-neutral-700`}
              onPress={() => openNotificationLink(item)}
            >
              {content}
            </Pressable>
          ) : (
            <View {...readAccessibility} className={CARD_CLASS}>
              {content}
            </View>
          );

          if (unreadItem) {
            return (
              <SwipeToRead
                id={item.id}
                label={markReadLabel}
                onRead={markSingleRead}
              >
                {card}
              </SwipeToRead>
            );
          }

          return (
            <Animated.View
              style={readCardStyle}
              pointerEvents={readExpanded ? "auto" : "none"}
              accessibilityElementsHidden={!readExpanded}
              importantForAccessibility={
                readExpanded ? "auto" : "no-hide-descendants"
              }
            >
              {card}
            </Animated.View>
          );
        }}
      />

      {undoIds.length > 0 && (
        <View className="mx-6 mb-3 flex-row items-center justify-between gap-3 rounded-xl bg-neutral-800 px-4 dark:bg-neutral-700">
          <Text
            accessibilityLiveRegion="polite"
            className="flex-1 py-3 text-white"
          >
            {t("notifications.markedAllRead")}
          </Text>
          <Pressable
            accessibilityRole="button"
            className="min-h-11 justify-center active:opacity-60"
            onPress={undoMarkAll}
          >
            <Text className="font-semibold text-blue-200">
              {t("notifications.undo")}
            </Text>
          </Pressable>
        </View>
      )}
    </StackScreenContent>
  );
}
