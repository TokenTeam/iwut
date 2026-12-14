import Ionicons from "@expo/vector-icons/Ionicons";
import { FlashList, type ListRenderItemInfo } from "@shopify/flash-list";
import { router } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type PagerView from "react-native-pager-view";
import { type PagerViewOnPageSelectedEvent } from "react-native-pager-view";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CourseDetailModal } from "@/components/layout/course-detail-modal";
import { HomeMenu } from "@/components/layout/home-menu";
import { TabBackground } from "@/components/layout/tab-background";
import { CourseShareSheet } from "@/components/share/course-share-sheet";
import { AnnouncementBanner } from "@/components/ui/announcement-banner";
import { getDayLabels } from "@/constants/weekdays";
import {
  useActiveAnnouncements,
  useNotifications,
} from "@/hooks/use-announcements";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useHaptics } from "@/hooks/use-haptics";
import { useMarkRouteInteractive } from "@/hooks/use-mark-route-interactive";
import { useMinuteNow } from "@/hooks/use-minute-now";
import {
  AnimatedPagerView,
  usePagerPosition,
} from "@/hooks/use-pager-position";
import { useTabViewport } from "@/hooks/use-tab-viewport";
import { isBachelorAccount } from "@/lib/bachelor-account";
import { buildColorMap, getCourseColor } from "@/lib/course-colors";
import {
  getCurrentDayOfWeek,
  getCurrentWeek,
  getShanghaiDateIndex,
  getShanghaiMinutesOfDay,
  getTomorrowDayOfWeek,
  getTomorrowWeek,
  isVacation,
} from "@/lib/date";
import { useT, type TKey } from "@/lib/i18n";
import { getBannerAnnouncements } from "@/services/announcements";
import {
  formatCourseTimeRange,
  getCourseEndMin,
  getCourseStartMin,
} from "@/services/course-time";
import { useAnnouncementStore } from "@/store/announcements";
import type { Course } from "@/store/course";
import { useCourseStore } from "@/store/course";
import type { Exam } from "@/store/exam";
import { useExamStore } from "@/store/exam";
import { useScheduleStore } from "@/store/schedule";
import { useStartupStore } from "@/store/startup";
import { useUserBindStore } from "@/store/user-bind";

const UPDATE_KEYS = {
  course: "home.courseUpdate",
  exam: "home.examUpdate",
  grade: "home.gradeUpdate",
} as const;

type GreetingSlot = {
  start: number;
  end: number;
  titleKey: TKey;
  subKey: TKey;
};

const GREETING_SLOTS: GreetingSlot[] = [
  {
    start: 5,
    end: 8,
    titleKey: "home.greetEarlyMorning",
    subKey: "home.greetEarlyMorningSub",
  },
  {
    start: 8,
    end: 11,
    titleKey: "home.greetMorning",
    subKey: "home.greetMorningSub",
  },
  {
    start: 11,
    end: 13,
    titleKey: "home.greetNoon",
    subKey: "home.greetNoonSub",
  },
  {
    start: 13,
    end: 17,
    titleKey: "home.greetAfternoon",
    subKey: "home.greetAfternoonSub",
  },
  {
    start: 17,
    end: 19,
    titleKey: "home.greetEvening",
    subKey: "home.greetEveningSub",
  },
  {
    start: 19,
    end: 23,
    titleKey: "home.greetNight",
    subKey: "home.greetNightSub",
  },
  {
    start: 23,
    end: 5,
    titleKey: "home.greetLateNight",
    subKey: "home.greetLateNightSub",
  },
];

const CARD_GAP = 10;
const courseListStyles = StyleSheet.create({
  content: { paddingHorizontal: 24, paddingBottom: 32 },
  separator: { height: CARD_GAP },
});
const COURSE_CONTENT_POSITION = { disabled: true };

function getCourseListKeys(courses: Course[]) {
  const occurrences = new Map<string, number>();
  return courses.map((course) => {
    const identity = JSON.stringify([
      course.name,
      course.teacher,
      course.room,
      course.day,
      course.weekStart,
      course.weekEnd,
      course.sectionStart,
      course.sectionEnd,
      course.startTime,
      course.endTime,
      course.source,
    ]);
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    return `${identity}:${occurrence}`;
  });
}

function CourseSeparator() {
  return <View style={courseListStyles.separator} />;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const NO_EXAMS: Exam[] = [];
const HOME_EXAM_LOOKAHEAD_MS = 14 * DAY_MS;

type Countdown = { kind: "start" | "end"; mins: number };

function isCourseFinished(course: Course, nowMs: number): boolean {
  const nowMin = getShanghaiMinutesOfDay(nowMs);
  return nowMin > getCourseEndMin(course);
}

function getCourseCountdown(course: Course, nowMs: number): Countdown | null {
  const nowMin = getShanghaiMinutesOfDay(nowMs);
  const startMin = getCourseStartMin(course);
  const endMin = getCourseEndMin(course);

  if (nowMin > endMin) return null;
  if (nowMin < startMin) {
    const diff = startMin - nowMin;
    return diff <= 60 ? { kind: "start", mins: diff } : null;
  }
  return { kind: "end", mins: endMin - nowMin };
}

function getExamCountdownLabel(
  exam: Exam,
  nowMs: number,
  t: ReturnType<typeof useT>,
) {
  const startMs = Date.parse(exam.startAt);
  if (Number.isNaN(startMs)) return "";
  const dayDiff = getShanghaiDateIndex(startMs) - getShanghaiDateIndex(nowMs);
  if (dayDiff <= 0) return t("home.examToday");
  if (dayDiff === 1) return t("home.examTomorrow");
  return t("home.examCountDown", { n: dayDiff });
}

function compactTimeRange(value: string): string {
  return value.replace(/\s*-\s*/g, "-");
}

function getGreetingSlot(nowMs: number): GreetingSlot {
  const hour = new Date(nowMs).getHours();
  const match = GREETING_SLOTS.find((g) =>
    g.start < g.end
      ? hour >= g.start && hour < g.end
      : hour >= g.start || hour < g.end,
  );
  return match ?? GREETING_SLOTS[0];
}

export default function HomeScreen() {
  const t = useT();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const insets = useSafeAreaInsets();
  const haptic = useHaptics();
  const courses = useCourseStore((s) => s.courses);
  const termStart = useCourseStore((s) => s.termStart);
  const examStudentId = useUserBindStore((user) =>
    isBachelorAccount(user) ? user.studentId : "",
  );
  const exams = useExamStore((s) =>
    examStudentId && s.studentId === examStudentId ? s.exams : NO_EXAMS,
  );
  const colorPalette = useScheduleStore((s) => s.colorPalette);
  const courseColorOverrides = useScheduleStore((s) => s.courseColorOverrides);
  const hasBgImage = useScheduleStore((s) => !!s.backgroundImageUri);
  const nowMs = useMinuteNow();
  const activeAnnouncements = useActiveAnnouncements(nowMs);
  const dismissedIds = useAnnouncementStore((s) => s.dismissedIds);
  const { notifications, readIds } = useNotifications(nowMs);
  const unread = notifications.filter(({ id }) => !readIds.has(id));
  const unreadCount = unread.length;
  const topic = unread.find((item) => item.academicTopic)?.academicTopic;
  const updateText = topic ? t(UPDATE_KEYS[topic]) : null;
  const openNotifications = () => {
    haptic();
    router.push("/notifications");
  };
  const previousCount = useRef(unreadCount);
  const reducedMotion = useReducedMotion();
  const badgeScale = useSharedValue(1);
  useEffect(() => {
    if (unreadCount > previousCount.current && !reducedMotion) {
      badgeScale.set(0.9);
      badgeScale.set(
        withTiming(1, {
          duration: 200,
          easing: Easing.bezier(0.23, 1, 0.32, 1),
        }),
      );
    }
    previousCount.current = unreadCount;
  }, [badgeScale, reducedMotion, unreadCount]);
  const badgeStyle = useAnimatedStyle(() => ({
    transform: [{ scale: badgeScale.get() }],
  }));
  const bannerAnnouncements = useMemo(
    () => getBannerAnnouncements(activeAnnouncements, dismissedIds),
    [activeAnnouncements, dismissedIds],
  );

  const nextExam = useMemo(
    () =>
      exams
        .filter((exam) => {
          const startMs = Date.parse(exam.startAt);
          const endMs = Date.parse(exam.endAt);
          if (!Number.isNaN(endMs) && endMs < nowMs) return false;
          if (Number.isNaN(startMs)) return true;
          return startMs - nowMs <= HOME_EXAM_LOOKAHEAD_MS;
        })
        .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))[0] ??
      null,
    [exams, nowMs],
  );

  const greetingSlot = getGreetingSlot(nowMs);
  const greeting = {
    title: t(greetingSlot.titleKey),
    sub: t(greetingSlot.subKey),
  };
  const vacation = isVacation(termStart);

  const now = new Date(nowMs);
  const dayIdx = getCurrentDayOfWeek();
  const dayLabels = getDayLabels();
  const month = now.getMonth() + 1;
  const date = now.getDate();
  const dateContext = vacation
    ? t("home.vacationContext", {
        weekday: dayLabels[dayIdx - 1],
        m: month,
        d: date,
      })
    : t("home.weekContext", {
        week: getCurrentWeek(termStart),
        weekday: dayLabels[dayIdx - 1],
        m: month,
        d: date,
      });

  const week = getCurrentWeek(termStart);
  const today = getCurrentDayOfWeek();
  const tomorrowDay = getTomorrowDayOfWeek();
  const tomorrowWeek = getTomorrowWeek(termStart);

  const todayCourses = useMemo(
    () =>
      courses
        .filter(
          (c) => c.day === today && c.weekStart <= week && c.weekEnd >= week,
        )
        .sort((a, b) => a.sectionStart - b.sectionStart),
    [courses, today, week],
  );

  const tomorrowCourses = useMemo(
    () =>
      courses
        .filter(
          (c) =>
            c.day === tomorrowDay &&
            c.weekStart <= tomorrowWeek &&
            c.weekEnd >= tomorrowWeek,
        )
        .sort((a, b) => a.sectionStart - b.sectionStart),
    [courses, tomorrowDay, tomorrowWeek],
  );
  const todayCourseKeys = useMemo(
    () => getCourseListKeys(todayCourses),
    [todayCourses],
  );
  const tomorrowCourseKeys = useMemo(
    () => getCourseListKeys(tomorrowCourses),
    [tomorrowCourses],
  );
  const getTodayCourseKey = useCallback(
    (_course: Course, index: number) => todayCourseKeys[index],
    [todayCourseKeys],
  );
  const getTomorrowCourseKey = useCallback(
    (_course: Course, index: number) => tomorrowCourseKeys[index],
    [tomorrowCourseKeys],
  );

  const paletteColors = colorPalette.colors;
  const colorMap = useMemo(
    () => buildColorMap(courses, paletteColors.length),
    [courses, paletteColors.length],
  );
  const hasCourses = courses.length > 0;

  const finishedCount = useMemo(
    () => todayCourses.filter((c) => isCourseFinished(c, nowMs)).length,
    [todayCourses, nowMs],
  );

  const allTodayFinished =
    todayCourses.length > 0 && finishedCount === todayCourses.length;

  const [activeTab, setActiveTab] = useState(() => (allTodayFinished ? 1 : 0));
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const [shareName, setShareName] = useState<string | null>(null);

  const openCourseDetail = useCallback(
    (course: Course) => {
      haptic();
      setSelectedCourse(course);
    },
    [haptic],
  );

  const handleEditCourse = useCallback((course: Course) => {
    setSelectedCourse(null);
    router.push({
      pathname: "/(pages)/settings/course/add",
      params: { name: course.name },
    });
  }, []);

  const handleShareCourse = useCallback(
    (course: Course) => {
      haptic();
      setSelectedCourse(null);
      setShareName(course.name);
    },
    [haptic],
  );

  const pagerRef = useRef<PagerView>(null);
  const [initialPage] = useState(() => (allTodayFinished ? 1 : 0));
  const { position, handler: pagerScrollHandler } =
    usePagerPosition(initialPage);

  const todayDateIndex = getShanghaiDateIndex(nowMs);
  const previousDateIndex = useRef(todayDateIndex);
  useEffect(() => {
    if (previousDateIndex.current === todayDateIndex) return;
    previousDateIndex.current = todayDateIndex;
    setActiveTab(0);
    pagerRef.current?.setPageWithoutAnimation(0);
  }, [todayDateIndex]);

  const handlePageSelected = useCallback(
    (e: PagerViewOnPageSelectedEvent) => {
      const page = e.nativeEvent.position;
      setActiveTab((prev) => {
        if (prev !== page) haptic();
        return page;
      });
    },
    [haptic],
  );

  const switchTab = useCallback(
    (tab: number) => {
      haptic();
      setActiveTab(tab);
      pagerRef.current?.setPage(tab);
    },
    [haptic],
  );

  const [tabWidths, setTabWidths] = useState<[number, number]>([0, 0]);
  const handleTabLayout = useCallback((idx: number, e: LayoutChangeEvent) => {
    const width = e.nativeEvent.layout.width;
    setTabWidths((prev) => {
      const next: [number, number] = [...prev];
      next[idx] = width;
      return next;
    });
  }, []);

  const TAB_GAP = 20;
  const underlineStyle = useAnimatedStyle(() => {
    const p = position.value;
    const w0 = tabWidths[0] || 60;
    const w1 = tabWidths[1] || 60;
    const width = w0 + (w1 - w0) * p;
    const x = p * (w0 + TAB_GAP);
    return {
      width,
      transform: [{ translateX: x }],
    };
  });

  const firstUpcomingIdx = useMemo(
    () => todayCourses.findIndex((c) => !isCourseFinished(c, nowMs)),
    [todayCourses, nowMs],
  );

  const [initialCourseIndex] = useState(() => Math.max(firstUpcomingIdx, 0));
  const [loadedDays, setLoadedDays] = useState({
    today: false,
    tomorrow: false,
  });
  const [homeLaidOut, setHomeLaidOut] = useState(false);
  const handleHomeLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width > 0 && height > 0) setHomeLaidOut(true);
  }, []);
  const handleTodayLoaded = useCallback(() => {
    setLoadedDays((previous) => ({ ...previous, today: true }));
  }, []);
  const handleTomorrowLoaded = useCallback(() => {
    setLoadedDays((previous) => ({ ...previous, tomorrow: true }));
  }, []);
  const homeReady =
    vacation ||
    (activeTab === 0
      ? todayCourses.length === 0 || loadedDays.today
      : tomorrowCourses.length === 0 || loadedDays.tomorrow);
  useTabViewport();
  useMarkRouteInteractive(homeLaidOut && homeReady);
  const homeListsReady = homeLaidOut && homeReady;
  useEffect(() => {
    if (homeListsReady) useStartupStore.getState().markHomeReady();
  }, [homeListsReady]);

  const courseColorOf = useCallback(
    (name: string) =>
      getCourseColor(
        name,
        colorMap,
        paletteColors,
        colorPalette.overrides,
        courseColorOverrides,
      ),
    [colorMap, paletteColors, colorPalette.overrides, courseColorOverrides],
  );

  const renderTodayCourse = useCallback(
    ({ item: course, index }: ListRenderItemInfo<Course>) => {
      const past = isCourseFinished(course, nowMs);
      const countdown =
        !past && index === firstUpcomingIdx
          ? getCourseCountdown(course, nowMs)
          : null;
      return (
        <CourseCard
          course={course}
          color={courseColorOf(course.name)}
          past={past}
          countdownKind={countdown?.kind ?? null}
          countdownText={
            countdown
              ? t(
                  countdown.kind === "start"
                    ? "home.countdownStartIn"
                    : "home.countdownEndIn",
                  { n: countdown.mins },
                )
              : null
          }
          isDark={isDark}
          hasBg={hasBgImage}
          onPress={openCourseDetail}
        />
      );
    },
    [
      nowMs,
      firstUpcomingIdx,
      courseColorOf,
      t,
      isDark,
      hasBgImage,
      openCourseDetail,
    ],
  );

  const renderTomorrowCourse = useCallback(
    ({ item: course }: ListRenderItemInfo<Course>) => (
      <CourseCard
        course={course}
        color={courseColorOf(course.name)}
        past={false}
        countdownKind={null}
        countdownText={null}
        isDark={isDark}
        hasBg={hasBgImage}
        onPress={openCourseDetail}
      />
    ),
    [courseColorOf, isDark, hasBgImage, openCourseDetail],
  );

  const tabs = [
    { label: t("home.tabToday"), count: todayCourses.length },
    { label: t("home.tabTomorrow"), count: tomorrowCourses.length },
  ];

  return (
    <View style={{ flex: 1 }} onLayout={handleHomeLayout}>
      <TabBackground />
      <View style={{ flex: 1, paddingTop: insets.top }}>
        <View className="flex-1">
          <View className="px-6 pb-2 pt-8">
            <View className="flex-row items-center justify-between">
              <Text
                style={{ flexShrink: 1 }}
                className="text-[32px] font-bold tracking-tight text-neutral-900 dark:text-neutral-50"
                numberOfLines={1}
              >
                {greeting.title}
              </Text>
              <View className="ml-2 flex-row items-center gap-2">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("notifications.title")}
                  accessibilityValue={
                    unreadCount > 0
                      ? {
                          text: t("notifications.unreadCount", {
                            n: unreadCount,
                          }),
                        }
                      : undefined
                  }
                  className="min-h-11 min-w-11 items-center justify-center active:opacity-60"
                  onPress={openNotifications}
                >
                  {unreadCount > 0 ? (
                    <Animated.View
                      className="min-h-9 flex-row items-center gap-1.5 rounded-full bg-[#dbeafe] px-3 dark:bg-[#1e3a5f]"
                      style={badgeStyle}
                    >
                      <Ionicons
                        accessible={false}
                        name="notifications"
                        size={19}
                        color="#3b82f6"
                      />
                      <Text className="text-base font-bold tabular-nums text-blue-600 dark:text-blue-400">
                        {unreadCount > 9 ? "9+" : unreadCount}
                      </Text>
                    </Animated.View>
                  ) : (
                    <Ionicons
                      name="notifications-outline"
                      size={25}
                      color={isDark ? "#e5e5e5" : "#404040"}
                    />
                  )}
                </Pressable>
                <HomeMenu isDark={isDark} />
              </View>
            </View>
            {updateText ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${updateText} · ${t("notifications.title")}`}
                className="mt-1.5 flex-row items-center gap-1 self-start active:opacity-60"
                hitSlop={{ top: 8, bottom: 10, left: 8, right: 8 }}
                onPress={openNotifications}
              >
                <Text className="shrink text-base font-medium text-blue-600 dark:text-blue-400">
                  {updateText}
                </Text>
                <Ionicons
                  accessible={false}
                  name="chevron-forward"
                  size={16}
                  color={isDark ? "#60a5fa" : "#2563eb"}
                />
              </Pressable>
            ) : (
              <Text
                className={`mt-1.5 text-base ${
                  hasBgImage
                    ? "text-neutral-500 dark:text-neutral-400"
                    : "text-neutral-400 dark:text-neutral-500"
                }`}
              >
                {greeting.sub}
              </Text>
            )}
            <View className="mt-3 flex-row items-center gap-1.5">
              <Ionicons
                name="calendar-outline"
                size={13}
                color={isDark ? "#737373" : "#a3a3a3"}
              />
              <Text className="text-sm text-neutral-500 dark:text-neutral-400">
                {dateContext}
              </Text>
            </View>
          </View>

          <AnnouncementBanner
            announcements={bannerAnnouncements}
            isDark={isDark}
          />

          {nextExam && (
            <NextExamCard
              exam={nextExam}
              countdownText={getExamCountdownLabel(nextExam, nowMs, t)}
              isDark={isDark}
              hasBg={hasBgImage}
              onPress={() => {
                haptic();
                router.push("/exam");
              }}
            />
          )}

          <View
            className={`mx-6 my-5 h-px ${
              hasBgImage
                ? "bg-neutral-400/40 dark:bg-neutral-500/40"
                : "bg-neutral-100 dark:bg-neutral-800/60"
            }`}
          />

          {vacation ? (
            <VacationState isDark={isDark} hasBg={hasBgImage} />
          ) : (
            <>
              <View style={{ paddingHorizontal: 24, marginBottom: 16 }}>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <View style={{ flexDirection: "row", gap: TAB_GAP }}>
                    {tabs.map((tab, i) => (
                      <Pressable
                        key={tab.label}
                        onPress={() => switchTab(i)}
                        onLayout={(e) => handleTabLayout(i, e)}
                        style={{ paddingBottom: 8 }}
                      >
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 6,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 18,
                              fontWeight: activeTab === i ? "700" : "500",
                              color:
                                activeTab === i
                                  ? isDark
                                    ? "#f5f5f5"
                                    : "#171717"
                                  : hasBgImage
                                    ? isDark
                                      ? "#8e8e93"
                                      : "#737373"
                                    : isDark
                                      ? "#525252"
                                      : "#b5b5b5",
                            }}
                          >
                            {tab.label}
                          </Text>
                          {hasCourses && tab.count > 0 && (
                            <View
                              style={{
                                backgroundColor:
                                  activeTab === i
                                    ? hasBgImage
                                      ? isDark
                                        ? "rgba(30,58,138,0.55)"
                                        : "rgba(219,234,254,0.9)"
                                      : isDark
                                        ? "rgba(59,130,246,0.15)"
                                        : "rgba(59,130,246,0.1)"
                                    : hasBgImage
                                      ? isDark
                                        ? "rgba(28,28,30,0.55)"
                                        : "rgba(255,255,255,0.6)"
                                      : isDark
                                        ? "rgba(255,255,255,0.05)"
                                        : "rgba(0,0,0,0.03)",
                                borderRadius: 99,
                                paddingHorizontal: 7,
                                paddingVertical: 1.5,
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 12,
                                  fontWeight: "700",
                                  fontVariant: ["tabular-nums"],
                                  color:
                                    activeTab === i
                                      ? isDark
                                        ? "#60a5fa"
                                        : "#3b82f6"
                                      : hasBgImage
                                        ? isDark
                                          ? "#737373"
                                          : "#9ca3af"
                                        : isDark
                                          ? "#404040"
                                          : "#c4c4c4",
                                }}
                              >
                                {tab.count}
                              </Text>
                            </View>
                          )}
                        </View>
                      </Pressable>
                    ))}
                  </View>

                  {activeTab === 0 &&
                    hasCourses &&
                    todayCourses.length > 0 &&
                    finishedCount > 0 && (
                      <Text
                        style={{
                          fontSize: 12,
                          fontVariant: ["tabular-nums"],
                          color: hasBgImage
                            ? isDark
                              ? "#8e8e93"
                              : "#737373"
                            : isDark
                              ? "#525252"
                              : "#a3a3a3",
                        }}
                      >
                        {finishedCount}/{todayCourses.length}
                      </Text>
                    )}
                </View>

                <View style={{ height: 2 }}>
                  <Animated.View
                    style={[
                      {
                        height: 2,
                        borderRadius: 1,
                        backgroundColor: isDark
                          ? "rgba(59,130,246,0.7)"
                          : "#3b82f6",
                      },
                      underlineStyle,
                    ]}
                  />
                </View>
              </View>

              <AnimatedPagerView
                ref={pagerRef}
                style={{ flex: 1 }}
                initialPage={initialPage}
                onPageScroll={pagerScrollHandler as never}
                onPageSelected={handlePageSelected}
              >
                <View key="today" style={{ flex: 1 }}>
                  {hasCourses && todayCourses.length > 0 ? (
                    <FlashList
                      data={todayCourses}
                      keyExtractor={getTodayCourseKey}
                      style={{ flex: 1 }}
                      contentContainerStyle={courseListStyles.content}
                      ItemSeparatorComponent={CourseSeparator}
                      maintainVisibleContentPosition={COURSE_CONTENT_POSITION}
                      initialScrollIndex={Math.min(
                        initialCourseIndex,
                        todayCourses.length - 1,
                      )}
                      renderItem={renderTodayCourse}
                      onLoad={handleTodayLoaded}
                      drawDistance={600}
                      showsVerticalScrollIndicator={false}
                    />
                  ) : (
                    <EmptyState
                      hasCourses={hasCourses}
                      isDark={isDark}
                      hasBg={hasBgImage}
                      variant="today"
                    />
                  )}
                </View>

                <View key="tomorrow" style={{ flex: 1 }}>
                  {hasCourses && tomorrowCourses.length > 0 ? (
                    <FlashList
                      data={tomorrowCourses}
                      keyExtractor={getTomorrowCourseKey}
                      style={{ flex: 1 }}
                      contentContainerStyle={courseListStyles.content}
                      ItemSeparatorComponent={CourseSeparator}
                      maintainVisibleContentPosition={COURSE_CONTENT_POSITION}
                      renderItem={renderTomorrowCourse}
                      onLoad={handleTomorrowLoaded}
                      drawDistance={600}
                      showsVerticalScrollIndicator={false}
                    />
                  ) : (
                    <EmptyState
                      hasCourses={hasCourses}
                      isDark={isDark}
                      hasBg={hasBgImage}
                      variant="tomorrow"
                    />
                  )}
                </View>
              </AnimatedPagerView>
            </>
          )}
        </View>
      </View>

      <CourseDetailModal
        course={selectedCourse}
        headerColor={
          selectedCourse ? courseColorOf(selectedCourse.name) : "transparent"
        }
        onClose={() => setSelectedCourse(null)}
        onEdit={handleEditCourse}
        onShare={handleShareCourse}
      />

      <CourseShareSheet
        courseName={shareName}
        onClose={() => setShareName(null)}
      />
    </View>
  );
}

const CourseCard = memo(function CourseCard({
  course,
  color,
  past,
  countdownKind,
  countdownText,
  isDark,
  hasBg,
  onPress,
}: {
  course: Course;
  color: string;
  past: boolean;
  countdownKind: Countdown["kind"] | null;
  countdownText: string | null;
  isDark: boolean;
  hasBg: boolean;
  onPress: (course: Course) => void;
}) {
  const barColor = past
    ? isDark
      ? "rgba(255,255,255,0.1)"
      : "rgba(0,0,0,0.08)"
    : color;
  const nameColor = past
    ? isDark
      ? "#525252"
      : "#a3a3a3"
    : isDark
      ? "#f5f5f5"
      : "#1c1c1e";
  const subColor = past
    ? isDark
      ? "#404040"
      : "#c4c4c4"
    : isDark
      ? "#a3a3a3"
      : "#737373";
  const cardBg = hasBg
    ? isDark
      ? "rgba(28,28,30,0.88)"
      : "rgba(255,255,255,0.92)"
    : isDark
      ? "rgba(255,255,255,0.04)"
      : "rgba(0,0,0,0.025)";

  return (
    <Pressable
      onPress={() => onPress(course)}
      style={({ pressed }) => ({
        flexDirection: "row",
        borderRadius: 12,
        backgroundColor: cardBg,
        overflow: "hidden",
        borderWidth: hasBg ? StyleSheet.hairlineWidth : 0,
        borderColor: isDark ? "rgba(255,255,255,0.15)" : "rgba(0,0,0,0.08)",
        opacity: pressed ? 0.65 : 1,
      })}
    >
      <View
        style={{
          width: 4,
          backgroundColor: barColor,
          borderTopLeftRadius: 12,
          borderBottomLeftRadius: 12,
        }}
      />
      <View style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 12 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <Text
            style={{
              fontSize: 15,
              fontWeight: "600",
              color: nameColor,
              flex: 1,
            }}
            numberOfLines={1}
          >
            {course.name}
          </Text>
          {countdownKind && countdownText && (
            <View
              style={{
                marginLeft: 8,
                backgroundColor:
                  countdownKind === "end"
                    ? "rgba(234,179,8,0.12)"
                    : "rgba(59,130,246,0.12)",
                borderRadius: 6,
                paddingHorizontal: 6,
                paddingVertical: 2,
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: "600",
                  color: countdownKind === "end" ? "#ca8a04" : "#3b82f6",
                }}
              >
                {countdownText}
              </Text>
            </View>
          )}
        </View>
        <CardMetaRow
          color={subColor}
          timeText={compactTimeRange(formatCourseTimeRange(course))}
          placeText={course.room}
          style={{ marginTop: 5 }}
          timeWidth={80}
        />
      </View>
    </Pressable>
  );
});

const NextExamCard = memo(function NextExamCard({
  exam,
  countdownText,
  isDark,
  hasBg,
  onPress,
}: {
  exam: Exam;
  countdownText: string;
  isDark: boolean;
  hasBg: boolean;
  onPress: () => void;
}) {
  const cardBg = hasBg
    ? isDark
      ? "rgba(28,28,30,0.88)"
      : "rgba(255,255,255,0.92)"
    : isDark
      ? "rgba(255,255,255,0.04)"
      : "rgba(0,0,0,0.025)";
  const primary = isDark ? "#f5f5f5" : "#1c1c1e";
  const secondary = isDark ? "#a3a3a3" : "#737373";
  const t = useT();

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        marginHorizontal: 24,
        marginTop: activeSpacing(hasBg),
        borderRadius: 12,
        backgroundColor: cardBg,
        borderWidth: hasBg ? StyleSheet.hairlineWidth : 0,
        borderColor: isDark ? "rgba(255,255,255,0.15)" : "rgba(0,0,0,0.08)",
        paddingHorizontal: 14,
        paddingVertical: 12,
        opacity: pressed ? 0.65 : 1,
        gap: 8,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Ionicons name="document-text-outline" size={16} color="#3b82f6" />
        <Text
          style={{ flex: 1, fontSize: 13, fontWeight: "700", color: "#3b82f6" }}
        >
          {t("home.nextExam")}
        </Text>
        {!!countdownText && (
          <View
            style={{
              borderRadius: 999,
              backgroundColor: isDark
                ? "rgba(59,130,246,0.16)"
                : "rgba(59,130,246,0.1)",
              paddingHorizontal: 8,
              paddingVertical: 2,
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: "700", color: "#3b82f6" }}>
              {countdownText}
            </Text>
          </View>
        )}
      </View>
      <Text
        style={{ fontSize: 15, fontWeight: "700", color: primary }}
        numberOfLines={1}
      >
        {exam.courseName}
      </Text>
      <CardMetaRow
        color={secondary}
        timeText={`${exam.date.slice(5).replace("-", "/")} ${exam.startTime}`}
        placeText={exam.place}
        timeWidth={80}
      />
    </Pressable>
  );
});

function activeSpacing(hasBg: boolean): number {
  return hasBg ? 8 : 2;
}

function CardMetaRow({
  color,
  timeText,
  placeText,
  style,
  timeWidth,
}: {
  color: string;
  timeText: string;
  placeText: string;
  style?: { marginTop?: number };
  timeWidth: number;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        width: "100%",
        minWidth: 0,
        gap: 12,
        ...style,
      }}
    >
      <View
        style={{
          width: timeWidth,
          flexDirection: "row",
          alignItems: "center",
          gap: 3,
          flexShrink: 0,
        }}
      >
        <Ionicons name="time-outline" size={12} color={color} />
        <Text
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: 12,
            color,
            fontVariant: ["tabular-nums"],
          }}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.85}
        >
          {timeText}
        </Text>
      </View>
      <View
        style={{
          flex: 1,
          minWidth: 0,
          flexDirection: "row",
          alignItems: "center",
          gap: 3,
        }}
      >
        <Ionicons name="location-outline" size={12} color={color} />
        <Text
          style={{ flex: 1, minWidth: 0, fontSize: 12, color }}
          numberOfLines={1}
        >
          {placeText}
        </Text>
      </View>
    </View>
  );
}

function EmptyState({
  hasCourses,
  isDark,
  hasBg = false,
  variant = "today",
}: {
  hasCourses: boolean;
  isDark: boolean;
  hasBg?: boolean;
  variant?: "today" | "tomorrow";
}) {
  const t = useT();
  const isTomorrow = variant === "tomorrow";
  const title = !hasCourses
    ? t("home.emptyNoCourses")
    : isTomorrow
      ? t("home.emptyTomorrowNone")
      : t("home.emptyTodayNone");
  const sub = !hasCourses
    ? t("home.emptyNoCoursesSub")
    : isTomorrow
      ? t("home.emptyTomorrowNoneSub")
      : t("home.emptyTodayNoneSub");
  const iconName: React.ComponentProps<typeof Ionicons>["name"] = !hasCourses
    ? "calendar-outline"
    : isTomorrow
      ? "moon-outline"
      : "sunny-outline";

  return (
    <View
      style={{
        alignItems: "center",
        paddingTop: 48,
        paddingHorizontal: 24,
        gap: 12,
      }}
    >
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: 28,
          backgroundColor: hasBg
            ? isDark
              ? "rgba(28,28,30,0.85)"
              : "rgba(255,255,255,0.85)"
            : isDark
              ? "rgba(255,255,255,0.06)"
              : "rgba(0,0,0,0.04)",
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <Ionicons
          name={iconName}
          size={26}
          color={isDark ? "#525252" : "#a3a3a3"}
        />
      </View>
      <Text
        style={{
          fontSize: 15,
          fontWeight: "600",
          color: isDark ? "#a3a3a3" : "#737373",
        }}
      >
        {title}
      </Text>
      <Text
        style={{
          fontSize: 13,
          color: hasBg
            ? isDark
              ? "#737373"
              : "#8a8a8e"
            : isDark
              ? "#525252"
              : "#a3a3a3",
          textAlign: "center",
          lineHeight: 20,
        }}
      >
        {sub}
      </Text>
    </View>
  );
}

function VacationState({
  isDark,
  hasBg = false,
}: {
  isDark: boolean;
  hasBg?: boolean;
}) {
  const t = useT();
  return (
    <View
      style={{
        alignItems: "center",
        paddingTop: 48,
        paddingHorizontal: 24,
        gap: 12,
      }}
    >
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: 28,
          backgroundColor: hasBg
            ? isDark
              ? "rgba(28,28,30,0.85)"
              : "rgba(255,255,255,0.85)"
            : isDark
              ? "rgba(255,255,255,0.06)"
              : "rgba(0,0,0,0.04)",
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <Ionicons
          name="airplane-outline"
          size={26}
          color={isDark ? "#525252" : "#a3a3a3"}
        />
      </View>
      <Text
        style={{
          fontSize: 15,
          fontWeight: "600",
          color: isDark ? "#a3a3a3" : "#737373",
        }}
      >
        {t("home.vacationTitle")}
      </Text>
      <Text
        style={{
          fontSize: 13,
          color: isDark ? "#525252" : "#a3a3a3",
          textAlign: "center",
          lineHeight: 20,
        }}
      >
        {t("home.vacationSub")}
      </Text>
    </View>
  );
}
