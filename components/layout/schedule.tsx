import Ionicons from "@expo/vector-icons/Ionicons";
import { BlurView } from "expo-blur";
import { useIsFocused, useRouter } from "expo-router";
import React, {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
} from "react-native";
import { useSafeAreaFrame } from "react-native-safe-area-context";
import Animated, {
  useSharedValue,
  useEvent,
  useAnimatedStyle,
} from "react-native-reanimated";
import PagerView, {
  type PagerViewOnPageScrollEvent,
  type PagerViewOnPageSelectedEvent,
} from "react-native-pager-view";

import { CourseShareSheet } from "@/components/share/course-share-sheet";
import { WEEKDAY_KEYS } from "@/constants/weekdays";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useHaptics } from "@/hooks/use-haptics";
import {
  sampleWallpaper,
  useWallpaper,
  useScheduleLabelColor,
} from "@/hooks/use-wallpaper";
import { useLatest } from "@/hooks/use-latest";
import {
  type CellColors,
  type ResolveCellColors,
  courseCellColors,
  gridColors,
} from "@/lib/schedule-colors";
import { buildColorMap, getCourseColor } from "@/lib/course-colors";
import { MAX_WEEK } from "@/lib/course-weeks";
import { getTermWeekDayNumbers, getTermWeekMonthLabel } from "@/lib/date";
import { CourseCellBlur } from "./course-cell-blur";
import { useT } from "@/lib/i18n";
import {
  buildCurrentScheduleCells,
  buildOtherScheduleCells,
  getScheduleCellRect,
  buildCurrentWeekCourses,
  buildOtherWeekSchedule,
  buildScheduleLayout,
  buildSchedulePixelLayout,
  getScheduleConflicts,
  indexScheduleCourses,
  type CourseSectionRange,
  type ScheduleLayoutInfo,
  type SchedulePixelLayout,
} from "@/lib/schedule-grid";
import type { Course } from "@/store/course";
import { useScheduleStore } from "@/store/schedule";
import { useStartupStore } from "@/store/startup";

import { useAppBlurProps } from "@/components/ui/app-blur-target";
import { CourseDetailModal } from "./course-detail-modal";
import {
  QuickAddCourseModal,
  type QuickAddSlot,
} from "./quick-add-course-modal";
import { DayColumn, type ScheduleCellTheme } from "./schedule-day-column";

interface SidebarLabel {
  label: string;
  firstSection: number;
  lastSection: number;
}

const SECTION_GROUPS_FULL: number[][] = [
  [1, 2],
  [3, 4, 5],
  [6, 7],
  [8, 9, 10],
  [11, 12],
  [13],
  [14, 15, 16],
];

const SECTION_GROUPS_COMPACT: number[][] = [
  [1, 2],
  [3, 4, 5],
  [8, 9, 10],
  [11, 12],
  [14, 15, 16],
];
const FULL_LAYOUT = buildScheduleLayout(SECTION_GROUPS_FULL);
const COMPACT_LAYOUT = buildScheduleLayout(SECTION_GROUPS_COMPACT);

interface SidebarLabelText {
  morning: string;
  midday: string;
  afternoon: string;
  eveningEarly: string;
  night: string;
}

function getSidebarLabelsFull(text: SidebarLabelText): SidebarLabel[] {
  return [
    { label: text.morning, firstSection: 1, lastSection: 5 },
    { label: text.midday, firstSection: 6, lastSection: 7 },
    {
      label: text.afternoon,
      firstSection: 8,
      lastSection: 12,
    },
    {
      label: text.eveningEarly,
      firstSection: 13,
      lastSection: 13,
    },
    { label: text.night, firstSection: 14, lastSection: 16 },
  ];
}

function getSidebarLabelsCompact(text: SidebarLabelText): SidebarLabel[] {
  return [
    { label: text.morning, firstSection: 1, lastSection: 5 },
    {
      label: text.afternoon,
      firstSection: 8,
      lastSection: 12,
    },
    { label: text.night, firstSection: 14, lastSection: 16 },
  ];
}

const HEADER_HEIGHT = 30;
const HEADER_HEIGHT_WITH_DATES = 40;
const SIDEBAR_WIDTH = 24;
const PEEK_WIDTH = 20;
const WEEK_DATA = Array.from({ length: MAX_WEEK }, (_, i) => i + 1);
const styles = StyleSheet.create({
  fill: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0 },
});

// 多露出半行，提示列表还可滚动
const SLOT_ROW_HEIGHT = 56;
const SLOT_LIST_PADDING = 8;
const MAX_VISIBLE_SLOT_ROWS = 5;
const SLOT_LIST_VISIBLE_HEIGHT =
  SLOT_LIST_PADDING +
  SLOT_ROW_HEIGHT * MAX_VISIBLE_SLOT_ROWS +
  Math.round(SLOT_ROW_HEIGHT * 0.45);

function pct(n: number): `${number}%` {
  return `${n}%` as `${number}%`;
}

function alignToSectionGroup(
  groups: number[][],
  sectionStart: number,
  sectionEnd: number,
): { start: number; end: number } | null {
  const startGroup = groups.find((g) => g.includes(sectionStart));
  const endGroup = groups.find((g) => g.includes(sectionEnd));
  if (!startGroup || !endGroup) return null;
  return {
    start: startGroup[0],
    end: endGroup[endGroup.length - 1],
  };
}

function buildWeekDays(
  courseDays: ReturnType<typeof indexScheduleCourses>,
  week: number,
  showOtherWeekCourses: boolean,
) {
  return buildOtherWeekSchedule(
    courseDays,
    buildCurrentWeekCourses(courseDays, week),
    week,
    showOtherWeekCourses,
  );
}

interface WeekPanelProps {
  renderCellBlur?: (days: ReturnType<typeof buildWeekDays>) => ReactNode;
  week: number;
  courseDays: ReturnType<typeof indexScheduleCourses>;
  showOtherWeekCourses: boolean;
  termStart?: string;
  today?: number;
  showDates: boolean;
  layout: ScheduleLayoutInfo;
  pixelLayout: SchedulePixelLayout;
  dayLabels: string[];
  currentTheme: ScheduleCellTheme;
  otherTheme: ScheduleCellTheme;
  locatorBg: string;
  dayColors: string[];
  courseColors: ResolveCellColors;
  otherWeekBg: string;
  onCoursePress: (
    course: Course,
    conflicts: Course[],
    isOther: boolean,
  ) => void;
  onCourseLongPress: (
    course: Course,
    conflicts: Course[],
    isOther: boolean,
  ) => void;
  onAddSlot: (day: number, sectionStart: number, sectionEnd: number) => void;
}

const WeekPanel = React.memo(function WeekPanel({
  renderCellBlur,
  week,
  courseDays,
  showOtherWeekCourses,
  termStart,
  today,
  showDates,
  layout,
  pixelLayout,
  dayLabels,
  currentTheme,
  otherTheme,
  locatorBg,
  dayColors,
  courseColors,
  otherWeekBg,
  onCoursePress,
  onCourseLongPress,
  onAddSlot,
}: WeekPanelProps) {
  const weekDays = useMemo(
    () => buildWeekDays(courseDays, week, showOtherWeekCourses),
    [courseDays, week, showOtherWeekCourses],
  );
  const cellBlur = useMemo(
    () => renderCellBlur?.(weekDays),
    [renderCellBlur, weekDays],
  );
  const weekDaysRef = useLatest(weekDays);

  const getConflicts = useCallback(
    (course: Course, range: CourseSectionRange) => {
      const day = weekDaysRef.current[course.day - 1];
      return day ? getScheduleConflicts(day, course, range, week) : [course];
    },
    [weekDaysRef, week],
  );

  const dayNumbers = useMemo(
    () => (termStart ? getTermWeekDayNumbers(termStart, week) : null),
    [termStart, week],
  );

  const handlePress = useCallback(
    (course: Course, isOther: boolean, range: CourseSectionRange) => {
      onCoursePress(course, getConflicts(course, range), isOther);
    },
    [getConflicts, onCoursePress],
  );

  const handleLongPress = useCallback(
    (course: Course, isOther: boolean, range: CourseSectionRange) => {
      onCourseLongPress(course, getConflicts(course, range), isOther);
    },
    [getConflicts, onCourseLongPress],
  );

  return (
    <View style={{ width: pixelLayout.width, height: pixelLayout.height }}>
      {cellBlur}
      {Array.from({ length: 7 }, (_, dayIdx) => (
        <DayColumn
          key={dayIdx}
          dayIdx={dayIdx}
          pixelLayout={pixelLayout}
          dayLabel={dayLabels[dayIdx]}
          dayNumber={dayNumbers ? dayNumbers[dayIdx] : null}
          isToday={dayIdx + 1 === today}
          showDates={showDates}
          layout={layout}
          currentTheme={currentTheme}
          otherTheme={otherTheme}
          locatorBg={locatorBg}
          labelColor={dayColors[dayIdx]}
          currentCourses={weekDays[dayIdx].current}
          otherCourses={weekDays[dayIdx].visibleOther}
          courseColors={courseColors}
          otherWeekBg={otherWeekBg}
          onCoursePress={handlePress}
          onCourseLongPress={handleLongPress}
          onAddSlot={onAddSlot}
        />
      ))}
    </View>
  );
});

const AnimatedPager = Animated.createAnimatedComponent(PagerView);

const BlurPage = React.memo(function BlurPage({
  week,
  renderBlur,
}: {
  week: number;
  renderBlur: (week: number) => ReactNode;
}) {
  return (
    <View style={{ flex: 1, overflow: "hidden" }}>
      {week >= 1 && week <= MAX_WEEK ? renderBlur(week) : null}
    </View>
  );
});

function WeekPager({
  width,
  renderBlur,
  week,
  currentWeek,
  previewingWeek,
  renderPanel,
  onWeekChange,
  onReady,
}: {
  week: number;
  currentWeek: number;
  previewingWeek: boolean;
  width: number;
  renderBlur?: (week: number) => ReactNode;
  renderPanel: (week: number) => ReactNode;
  onWeekChange?: (week: number) => void;
  onReady?: () => void;
}) {
  const isFocused = useIsFocused();
  const warmup = useStartupStore((state) => state.warmAllTabs);
  const [initialWeek, setInitialWeek] = useState<number | null>(null);
  if ((isFocused || warmup) && initialWeek === null) setInitialWeek(week);
  const [selectedWeek, setSelectedWeek] = useState<number | null>(null);
  const pagerRef = useRef<PagerView>(null);
  const draggingRef = useRef(false);
  const reportedReadyRef = useRef(false);
  const isAligned = !previewingWeek && selectedWeek === week;
  const showPager = selectedWeek !== null;

  const neighborCenter = previewingWeek ? (selectedWeek ?? week) : week;
  const position = useSharedValue(week);
  const onScroll = useEvent<PagerViewOnPageScrollEvent>(
    (event) => {
      "worklet";
      position.set(event.position + event.offset + 1);
    },
    ["onPageScroll"],
  );
  const blurStyle = useAnimatedStyle(() => {
    const offset = isAligned
      ? Math.min(1, Math.max(-1, position.value - week))
      : 0;
    return { transform: [{ translateX: -offset * width }] };
  });
  const reportReady = () => {
    if (reportedReadyRef.current) return;
    reportedReadyRef.current = true;
    onReady?.();
  };

  useLayoutEffect(() => {
    draggingRef.current = false;
    if (!isAligned) position.set(week);
    if (
      !previewingWeek &&
      isFocused &&
      selectedWeek !== null &&
      selectedWeek !== week
    ) {
      pagerRef.current?.setPageWithoutAnimation(week - 1);
    }
  }, [isFocused, previewingWeek, selectedWeek, week, position, isAligned]);

  const handlePageSelected = (event: PagerViewOnPageSelectedEvent) => {
    const nextWeek = event.nativeEvent.position + 1;
    const wasDragging = draggingRef.current;
    draggingRef.current = false;
    setSelectedWeek(nextWeek);
    if (nextWeek === week) reportReady();
    if (isFocused && isAligned && wasDragging && nextWeek !== week) {
      onWeekChange?.(nextWeek);
    }
  };

  return (
    <>
      {renderBlur && (
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: "absolute",
              left: -width,
              top: 0,
              bottom: 0,
              width: width * 3,
              flexDirection: "row",
            },
            blurStyle,
          ]}
        >
          <BlurPage week={neighborCenter - 1} renderBlur={renderBlur} />
          <BlurPage week={week} renderBlur={renderBlur} />
          <BlurPage week={neighborCenter + 1} renderBlur={renderBlur} />
        </Animated.View>
      )}
      {initialWeek !== null && (
        <AnimatedPager
          onPageScroll={renderBlur ? onScroll : undefined}
          ref={pagerRef}
          style={[styles.fill, { opacity: showPager ? 1 : 0 }]}
          pointerEvents={isAligned ? "auto" : "none"}
          accessibilityElementsHidden={!isAligned}
          importantForAccessibility={isAligned ? "auto" : "no-hide-descendants"}
          initialPage={initialWeek - 1}
          offscreenPageLimit={1}
          scrollEnabled={isAligned && isFocused && !!onWeekChange}
          overScrollMode="never"
          onPageScrollStateChanged={(event) => {
            if (event.nativeEvent.pageScrollState === "dragging") {
              draggingRef.current = isAligned && isFocused;
            }
          }}
          onPageSelected={handlePageSelected}
        >
          {WEEK_DATA.map((panelWeek) => (
            <View key={panelWeek} style={styles.fill} collapsable={false}>
              {panelWeek === currentWeek ||
              panelWeek === selectedWeek ||
              ((!previewingWeek || !showPager) && panelWeek === week) ||
              (selectedWeek !== null &&
                Math.abs(panelWeek - selectedWeek) === 1)
                ? renderPanel(panelWeek === selectedWeek ? week : panelWeek)
                : null}
            </View>
          ))}
        </AnimatedPager>
      )}
      {!showPager && (
        <View style={styles.fill} onLayout={reportReady}>
          {renderPanel(week)}
        </View>
      )}
    </>
  );
}

export function Schedule({
  courses,
  week,
  currentWeek,
  previewingWeek = false,
  today,
  termStart,
  onWeekChange,
  onReady,
}: Readonly<{
  courses: Course[];
  week: number;
  currentWeek: number;
  previewingWeek?: boolean;
  today?: number;
  termStart?: string;
  onWeekChange?: (week: number) => void;
  onReady?: () => void;
}>) {
  const localT = useT();
  const router = useRouter();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const blurProps = useAppBlurProps();
  const [selected, setSelected] = useState<Course | null>(null);
  const [slotCourses, setSlotCourses] = useState<Course[] | null>(null);
  const [shareName, setShareName] = useState<string | null>(null);
  const [quickAddSlot, setQuickAddSlot] = useState<QuickAddSlot | null>(null);

  const scrollViewRef = useRef<ScrollViewInstance>(null);
  const didInitialScroll = useRef(false);
  const weekendFrameRef = useRef<number | null>(null);
  const weekendContentWidthRef = useRef(0);
  const windowSize = useSafeAreaFrame();
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  const [scrollLeft, setScrollLeft] = useState(0);
  const [pagerSize, setPagerSize] = useState({ width: 0, height: 0 });
  const selectedWeekRef = useLatest(week);
  const onReadyRef = useLatest(onReady);

  const haptic = useHaptics();
  const scrollWeekend = useScheduleStore((s) => s.scrollWeekend);
  const showMidday = useScheduleStore((s) => s.showMiddaySections);
  const showOtherWeekCourses = useScheduleStore((s) => s.showOtherWeekCourses);
  const colorPalette = useScheduleStore((s) => s.colorPalette);
  const courseColorOverrides = useScheduleStore((s) => s.courseColorOverrides);
  const backgroundImageUri = useScheduleStore((s) => s.backgroundImageUri);
  const courseCellOpacity = useScheduleStore((s) => s.courseCellOpacity);
  const enhanceVisibility = useScheduleStore((s) => s.enhanceVisibility);
  const otherWeekCellOpacity = useScheduleStore((s) => s.otherWeekCellOpacity);
  const locatorCellOpacity = useScheduleStore((s) => s.locatorCellOpacity);
  const paletteColors = colorPalette.colors;
  const imageOpacity = useScheduleStore((s) =>
    backgroundImageUri ? s.backgroundImageOpacity : 0,
  );
  const mutedColor = isDark ? "#a3a3a3" : "#737373";
  const subtleColor = isDark ? "#525252" : "#a3a3a3";
  const primaryTextColor = isDark ? "#e5e5e5" : "#1c1c1e";
  const otherWeekAccentColor = isDark ? "#525252" : "#9ca3af";
  const {
    locatorBg,
    otherWeekBg,
    otherWeekBorderColor,
    otherWeekTextColor,
    adaptiveOtherWeekText,
  } = gridColors(
    isDark,
    imageOpacity,
    locatorCellOpacity,
    otherWeekCellOpacity,
    enhanceVisibility,
  );

  const dayLabels = useMemo(
    () => WEEKDAY_KEYS.map((key) => localT(key)),
    [localT],
  );
  const monthLabelSuffix = localT("common.monthSuffix");
  const otherWeekTag = localT("schedule.otherWeekTag");

  const layout = showMidday ? FULL_LAYOUT : COMPACT_LAYOUT;
  const sidebarLabels = useMemo(() => {
    const text: SidebarLabelText = {
      morning: localT("schedule.sidebar.morning"),
      midday: localT("schedule.sidebar.midday"),
      afternoon: localT("schedule.sidebar.afternoon"),
      eveningEarly: localT("schedule.sidebar.eveningEarly"),
      night: localT("schedule.sidebar.night"),
    };
    return showMidday
      ? getSidebarLabelsFull(text)
      : getSidebarLabelsCompact(text);
  }, [showMidday, localT]);

  const colorMap = useMemo(
    () => buildColorMap(courses, paletteColors.length),
    [courses, paletteColors.length],
  );
  const courseDays = useMemo(() => indexScheduleCourses(courses), [courses]);
  const hasPagerSize = pagerSize.width > 0 && pagerSize.height > 0;
  const isInCurrentWeek = useCallback(
    (c: Course) => c.weekStart <= week && c.weekEnd >= week,
    [week],
  );

  const monthLabel = useMemo(
    () => (termStart ? getTermWeekMonthLabel(termStart, week) : null),
    [termStart, week],
  );
  const dayNumbers = useMemo(
    () => (termStart ? getTermWeekDayNumbers(termStart, week) : null),
    [termStart, week],
  );
  const showDates = !!(monthLabel && dayNumbers);

  const headerHeight = showDates ? HEADER_HEIGHT_WITH_DATES : HEADER_HEIGHT;

  const visibleCols = scrollWeekend ? 5 : 7;
  const availableWidth = pagerSize.width;
  const colWidth = scrollWeekend
    ? (availableWidth - PEEK_WIDTH) / visibleCols
    : availableWidth / visibleCols;
  const pixelLayout = useMemo(
    () =>
      buildSchedulePixelLayout(
        layout,
        colWidth,
        pagerSize.height,
        headerHeight,
      ),
    [layout, colWidth, pagerSize.height, headerHeight],
  );

  const nameFontSize = scrollWeekend ? 12 : 10;
  const roomFontSize = scrollWeekend ? 10 : 9;

  const colorOf = useCallback(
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

  const setWeekendScrollRef = useCallback(
    (instance: ScrollViewInstance | null) => {
      if (scrollViewRef.current === instance) return;
      scrollViewRef.current = instance;
      weekendContentWidthRef.current = 0;
      didInitialScroll.current = false;
      if (weekendFrameRef.current !== null) {
        cancelAnimationFrame(weekendFrameRef.current);
        weekendFrameRef.current = null;
      }
    },
    [],
  );

  const handleScrollContentSizeChange = useCallback(
    (width?: number) => {
      if (width !== undefined) weekendContentWidthRef.current = width;
      onReadyRef.current?.();
      if (didInitialScroll.current || weekendFrameRef.current !== null) return;
      if (colWidth <= 0 || weekendContentWidthRef.current < colWidth * 7 - 1)
        return;
      const scrollView = scrollViewRef.current;
      if (!scrollView) return;
      weekendFrameRef.current = requestAnimationFrame(() => {
        weekendFrameRef.current = null;
        if (scrollViewRef.current !== scrollView) return;
        didInitialScroll.current = true;
        if (week === currentWeek && today && today > 5) {
          setScrollLeft(
            Math.max(0, weekendContentWidthRef.current - availableWidth),
          );
          scrollView.scrollToEnd({ animated: false });
        } else {
          setScrollLeft(0);
          scrollView.scrollTo({ x: 0, animated: false });
        }
      });
    },
    [week, currentWeek, today, colWidth, onReadyRef, availableWidth],
  );

  useLayoutEffect(() => {
    didInitialScroll.current = false;
    if (scrollWeekend) handleScrollContentSizeChange();
    return () => {
      if (weekendFrameRef.current !== null) {
        cancelAnimationFrame(weekendFrameRef.current);
        weekendFrameRef.current = null;
      }
    };
  }, [scrollWeekend, handleScrollContentSizeChange]);

  const pagerContainer = useRef<React.ComponentRef<typeof View>>(null);
  const handlePagerLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width <= 0 || height <= 0) return;
    pagerContainer.current?.measureInWindow((x, y) =>
      setOrigin((prev) => (prev.x === x && prev.y === y ? prev : { x, y })),
    );
    setPagerSize((previous) =>
      previous.width === width && previous.height === height
        ? previous
        : { width, height },
    );
  }, []);

  const showSlotCourses = useCallback((conflicts: Course[]) => {
    setSelected(null);
    setSlotCourses(conflicts);
  }, []);

  const handleCoursePress = useCallback(
    (course: Course, conflicts: Course[], isOther: boolean) => {
      haptic();
      // 点击时再读取当前周，避免切周时重建缓存页的点击回调
      const selectedWeek = selectedWeekRef.current;
      if (
        isOther ||
        conflicts.filter(
          (c) => c.weekStart <= selectedWeek && c.weekEnd >= selectedWeek,
        ).length > 1
      ) {
        showSlotCourses(conflicts);
        return;
      }
      setSlotCourses(null);
      setSelected(course);
    },
    [haptic, showSlotCourses, selectedWeekRef],
  );

  const handleCourseLongPress = useCallback(
    (_course: Course, conflicts: Course[]) => {
      haptic();
      showSlotCourses(conflicts);
    },
    [haptic, showSlotCourses],
  );

  const handleAddSlot = useCallback(
    (day: number, sectionStart: number, sectionEnd: number) => {
      haptic();
      setQuickAddSlot({ day, sectionStart, sectionEnd });
    },
    [haptic],
  );

  const handleEditCourse = (course: Course) => {
    haptic();
    setSelected(null);
    setSlotCourses(null);
    router.push({
      pathname: "/(pages)/settings/course/add",
      params: { name: course.name },
    });
  };

  const handleShareCourse = (course: Course) => {
    haptic();
    setSelected(null);
    setSlotCourses(null);
    setShareName(course.name);
  };

  const openQuickAddForCourse = (course: Course) => {
    // 紧凑模式会隐藏部分节次，快速添加仍按完整分组计算
    const aligned = alignToSectionGroup(
      SECTION_GROUPS_FULL,
      course.sectionStart,
      course.sectionEnd,
    ) ?? { start: course.sectionStart, end: course.sectionEnd };
    haptic();
    setSelected(null);
    setSlotCourses(null);
    setQuickAddSlot({
      day: course.day,
      sectionStart: aligned.start,
      sectionEnd: aligned.end,
    });
  };

  const currentTheme: ScheduleCellTheme = useMemo(
    () => ({
      nameFontSize,
      roomFontSize,
      fillOpacity: courseCellOpacity,
      borderColor: "transparent",
      nameColor: isDark ? "#fff" : "#111827",
      roomColor: isDark ? "#fff" : "#111827",
      tag: "",
    }),
    [nameFontSize, roomFontSize, courseCellOpacity, isDark],
  );
  const otherTheme: ScheduleCellTheme = useMemo(
    () => ({
      nameFontSize,
      roomFontSize,
      fillOpacity: otherWeekCellOpacity,
      borderColor: otherWeekBorderColor,
      nameColor: otherWeekTextColor,
      roomColor: otherWeekTextColor,
      tag: otherWeekTag,
    }),
    [
      nameFontSize,
      roomFontSize,
      otherWeekCellOpacity,
      otherWeekBorderColor,
      otherWeekTextColor,
      otherWeekTag,
    ],
  );

  const wallpaper = useWallpaper(backgroundImageUri);
  const labelColor = useScheduleLabelColor(isDark, wallpaper, imageOpacity);
  const headerY = origin.y + headerHeight / 2;
  const sidebarX = origin.x - SIDEBAR_WIDTH / 2;
  const monthColor = labelColor(sidebarX, headerY);
  const dayColors = useMemo(
    () =>
      pixelLayout.dayLeft.map((left) =>
        labelColor(
          origin.x +
            left +
            pixelLayout.columnWidth / 2 -
            (scrollWeekend ? scrollLeft : 0),
          headerY,
        ),
      ),
    [pixelLayout, labelColor, origin.x, headerY, scrollWeekend, scrollLeft],
  );
  const courseColors = useMemo<ResolveCellColors>(() => {
    if (enhanceVisibility && imageOpacity > 0) {
      return (name, other, x, y) => {
        if (other && !adaptiveOtherWeekText) return undefined;
        return courseCellColors(
          other ? otherWeekBg : colorOf(name),
          isDark,
          other ? otherWeekCellOpacity : courseCellOpacity,
          imageOpacity,
          enhanceVisibility,
          wallpaper &&
            sampleWallpaper(
              wallpaper,
              windowSize.width,
              windowSize.height,
              origin.x + x - (scrollWeekend ? scrollLeft : 0),
              origin.y + y,
            ),
        );
      };
    }
    const backgrounds = new Map<string, CellColors>();
    for (const course of courses) {
      if (backgrounds.has(course.name)) continue;
      const courseColor = colorOf(course.name);
      backgrounds.set(
        course.name,
        courseCellColors(
          courseColor,
          isDark,
          courseCellOpacity,
          imageOpacity,
          enhanceVisibility,
        ),
      );
    }
    return (name, other) => (other ? undefined : backgrounds.get(name));
  }, [
    courses,
    colorOf,
    enhanceVisibility,
    adaptiveOtherWeekText,
    isDark,
    courseCellOpacity,
    imageOpacity,
    wallpaper,
    otherWeekBg,
    otherWeekCellOpacity,
    windowSize.width,
    windowSize.height,
    origin,
    scrollWeekend,
    scrollLeft,
  ]);

  const cellRadius = useScheduleStore((s) => s.courseCellBlurRadius);
  const backgroundBlur = useScheduleStore((s) => s.backgroundImageBlurRadius);
  const renderCellBlur = useCallback(
    (days: ReturnType<typeof buildWeekDays>) => {
      if (!cellRadius || !imageOpacity || !backgroundImageUri) return null;
      const rects = days.flatMap((day, i) => {
        const position = (cell: CourseSectionRange, other: boolean) => {
          const rect = getScheduleCellRect(cell, pixelLayout);
          return {
            ...rect,
            left: pixelLayout.dayLeft[i] + rect.left,
            top: pixelLayout.headerHeight + rect.top,
            other,
          };
        };
        return [
          ...buildCurrentScheduleCells(day.current, layout).map((cell) =>
            position(cell, false),
          ),
          ...buildOtherScheduleCells(day.visibleOther, layout).map((cell) =>
            position(cell, true),
          ),
        ];
      });
      return (
        <CourseCellBlur
          rects={rects}
          uri={backgroundImageUri}
          backgroundOpacity={imageOpacity}
          backgroundBlur={backgroundBlur}
          radius={cellRadius}
          currentOpacity={courseCellOpacity}
          otherOpacity={otherWeekCellOpacity}
          width={windowSize.width}
          height={windowSize.height}
          left={(scrollWeekend ? scrollLeft : 0) - origin.x}
          top={-origin.y}
          dark={isDark}
        />
      );
    },
    [
      cellRadius,
      imageOpacity,
      backgroundImageUri,
      pixelLayout,
      layout,
      backgroundBlur,
      courseCellOpacity,
      otherWeekCellOpacity,
      windowSize.width,
      windowSize.height,
      scrollWeekend,
      scrollLeft,
      origin,
      isDark,
    ],
  );
  const renderBlur = useCallback(
    (panelWeek: number) =>
      renderCellBlur(
        buildWeekDays(courseDays, panelWeek, showOtherWeekCourses),
      ),
    [courseDays, showOtherWeekCourses, renderCellBlur],
  );
  const renderPanel = useCallback(
    (panelWeek: number) => (
      <WeekPanel
        renderCellBlur={scrollWeekend ? renderCellBlur : undefined}
        week={panelWeek}
        courseDays={courseDays}
        showOtherWeekCourses={showOtherWeekCourses}
        termStart={termStart}
        today={panelWeek === currentWeek ? today : undefined}
        showDates={showDates}
        layout={layout}
        pixelLayout={pixelLayout}
        dayLabels={dayLabels}
        currentTheme={currentTheme}
        otherTheme={otherTheme}
        locatorBg={locatorBg}
        dayColors={dayColors}
        courseColors={courseColors}
        otherWeekBg={otherWeekBg}
        onCoursePress={handleCoursePress}
        onCourseLongPress={handleCourseLongPress}
        onAddSlot={handleAddSlot}
      />
    ),
    [
      courseDays,
      renderCellBlur,
      scrollWeekend,
      showOtherWeekCourses,
      termStart,
      currentWeek,
      today,
      showDates,
      layout,
      pixelLayout,
      dayLabels,
      currentTheme,
      otherTheme,
      locatorBg,
      dayColors,
      courseColors,
      otherWeekBg,
      handleCoursePress,
      handleCourseLongPress,
      handleAddSlot,
    ],
  );

  return (
    <View style={{ flex: 1, paddingBottom: 8 }}>
      <View style={{ flex: 1, flexDirection: "row" }}>
        <View style={{ width: SIDEBAR_WIDTH }}>
          <View
            style={{
              height: headerHeight,
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            {showDates && monthLabel ? (
              <View style={{ alignItems: "center" }}>
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: "600",
                    fontVariant: ["tabular-nums"],
                    textAlign: "center",
                    color: monthColor,
                  }}
                >
                  {monthLabel.split("\n")[0]}
                </Text>
                {monthLabelSuffix ? (
                  <Text
                    style={{
                      fontSize: 8,
                      lineHeight: 10,
                      textAlign: "center",
                      color: monthColor,
                    }}
                  >
                    {monthLabelSuffix}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
          <View style={{ flex: 1 }}>
            {sidebarLabels.map((sl) => {
              const topVal = layout.sectionTop[sl.firstSection];
              const heightVal =
                layout.sectionTop[sl.lastSection] + layout.sectionPct - topVal;
              return (
                <View
                  key={sl.label}
                  style={{
                    position: "absolute",
                    top: pct(topVal),
                    height: pct(heightVal),
                    left: 0,
                    right: 0,
                    justifyContent: "center",
                    alignItems: "center",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      color: labelColor(
                        sidebarX,
                        origin.y +
                          headerHeight +
                          (pixelLayout.gridHeight * (topVal + heightVal / 2)) /
                            100,
                      ),
                      textAlign: "center",
                      lineHeight: 16,
                    }}
                  >
                    {sl.label}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>

        <View
          style={{ flex: 1, minHeight: 0, overflow: "hidden" }}
          ref={pagerContainer}
          onLayout={handlePagerLayout}
        >
          {!hasPagerSize ? null : scrollWeekend ? (
            <ScrollView
              horizontal
              ref={setWeekendScrollRef}
              // 固定滚动区域的高度，避免内容撑大课表
              style={styles.fill}
              contentContainerStyle={{
                flexGrow: 1,
                height: pagerSize.height,
              }}
              showsHorizontalScrollIndicator={false}
              contentInsetAdjustmentBehavior="never"
              bounces={false}
              overScrollMode="never"
              onContentSizeChange={handleScrollContentSizeChange}
              onScrollEndDrag={(e) =>
                setScrollLeft(e.nativeEvent.contentOffset.x)
              }
              onMomentumScrollEnd={(e) =>
                setScrollLeft(e.nativeEvent.contentOffset.x)
              }
            >
              {renderPanel(week)}
            </ScrollView>
          ) : (
            <WeekPager
              key={availableWidth}
              width={availableWidth}
              renderBlur={cellRadius && imageOpacity ? renderBlur : undefined}
              week={week}
              currentWeek={currentWeek}
              previewingWeek={previewingWeek}
              renderPanel={renderPanel}
              onWeekChange={onWeekChange}
              onReady={onReady}
            />
          )}
        </View>
      </View>

      <QuickAddCourseModal
        slot={quickAddSlot}
        currentWeek={week}
        onClose={() => setQuickAddSlot(null)}
      />

      <CourseDetailModal
        course={selected}
        headerColor={
          selected
            ? isInCurrentWeek(selected)
              ? colorOf(selected.name)
              : otherWeekAccentColor
            : "transparent"
        }
        showOtherWeekTag={!!selected && !isInCurrentWeek(selected)}
        onClose={() => setSelected(null)}
        onEdit={handleEditCourse}
        onShare={handleShareCourse}
        onAddAtSameSlot={openQuickAddForCourse}
      />

      <CourseShareSheet
        courseName={shareName}
        onClose={() => setShareName(null)}
      />

      <Modal
        visible={!!slotCourses}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setSlotCourses(null)}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <BlurView
            {...blurProps}
            intensity={30}
            tint="dark"
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setSlotCourses(null)}
          />
          {slotCourses && (
            <View
              style={{
                width: 300,
                maxHeight: "75%",
                backgroundColor: isDark ? "#1c1c1e" : "#fff",
                borderRadius: 20,
                overflow: "hidden",
              }}
            >
              <View
                style={{
                  backgroundColor: isDark ? "#2c2c2e" : "#475569",
                  paddingHorizontal: 22,
                  paddingTop: 22,
                  paddingBottom: 18,
                }}
              >
                <Pressable
                  onPress={() => setSlotCourses(null)}
                  style={{ position: "absolute", top: 12, right: 12 }}
                  hitSlop={8}
                >
                  <Ionicons
                    name="close-circle"
                    size={26}
                    color="rgba(255,255,255,0.7)"
                  />
                </Pressable>
                <Text
                  style={{
                    fontSize: 19,
                    fontWeight: "700",
                    color: "#fff",
                    marginRight: 28,
                    lineHeight: 26,
                  }}
                >
                  {localT("schedule.slotListTitle")}
                </Text>
                <Text
                  style={{
                    fontSize: 13,
                    color: "rgba(255,255,255,0.8)",
                    marginTop: 6,
                  }}
                >
                  {localT("schedule.slotCountValue", {
                    n: slotCourses.length,
                  })}
                </Text>
              </View>

              <ScrollView
                style={
                  slotCourses.length > MAX_VISIBLE_SLOT_ROWS
                    ? { height: SLOT_LIST_VISIBLE_HEIGHT }
                    : undefined
                }
                contentContainerStyle={{ padding: SLOT_LIST_PADDING }}
              >
                {slotCourses.map((c, i) => {
                  const other = !isInCurrentWeek(c);
                  const tileColor = other
                    ? otherWeekAccentColor
                    : colorOf(c.name);
                  return (
                    <Pressable
                      key={`${c.name}-${c.weekStart}-${c.sectionStart}-${i}`}
                      style={({ pressed }) => ({
                        flexDirection: "row",
                        alignItems: "center",
                        height: SLOT_ROW_HEIGHT,
                        paddingHorizontal: 12,
                        borderRadius: 12,
                        backgroundColor: pressed
                          ? isDark
                            ? "rgba(255,255,255,0.05)"
                            : "rgba(0,0,0,0.04)"
                          : "transparent",
                      })}
                      onPress={() => {
                        haptic();
                        setSlotCourses(null);
                        setSelected(c);
                      }}
                    >
                      <View
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 10,
                          backgroundColor: tileColor,
                          justifyContent: "center",
                          alignItems: "center",
                          marginRight: 12,
                        }}
                      >
                        <Ionicons
                          name={other ? "time-outline" : "book-outline"}
                          size={17}
                          color="rgba(255,255,255,0.9)"
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                          }}
                        >
                          <Text
                            numberOfLines={1}
                            style={{
                              flexShrink: 1,
                              fontSize: 15,
                              fontWeight: "500",
                              color: primaryTextColor,
                            }}
                          >
                            {c.name}
                          </Text>
                          {other && (
                            <Text
                              style={{
                                marginLeft: 6,
                                fontSize: 10,
                                fontWeight: "600",
                                paddingHorizontal: 6,
                                paddingVertical: 1,
                                borderRadius: 4,
                                overflow: "hidden",
                                color: isDark ? "#a3a3a3" : "#525252",
                                backgroundColor: isDark
                                  ? "rgba(255,255,255,0.08)"
                                  : "rgba(0,0,0,0.06)",
                              }}
                            >
                              {localT("schedule.otherWeekTag")}
                            </Text>
                          )}
                        </View>
                        <Text
                          style={{
                            marginTop: 1,
                            fontSize: 11,
                            color: mutedColor,
                          }}
                        >
                          {localT("schedule.weeksValue", {
                            start: c.weekStart,
                            end: c.weekEnd,
                          })}
                          {"  ·  "}
                          {localT("schedule.sectionRange", {
                            start: c.sectionStart,
                            end: c.sectionEnd,
                          })}
                        </Text>
                      </View>
                      <Ionicons
                        name="chevron-forward"
                        size={16}
                        color={subtleColor}
                      />
                    </Pressable>
                  );
                })}

                {slotCourses.length > 0 && (
                  <Pressable
                    onPress={() => openQuickAddForCourse(slotCourses[0])}
                    style={({ pressed }) => ({
                      flexDirection: "row",
                      alignItems: "center",
                      height: SLOT_ROW_HEIGHT,
                      paddingHorizontal: 12,
                      borderRadius: 12,
                      backgroundColor: pressed
                        ? isDark
                          ? "rgba(255,255,255,0.05)"
                          : "rgba(0,0,0,0.04)"
                        : "transparent",
                    })}
                  >
                    <View
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderStyle: "dashed",
                        borderColor: isDark
                          ? "rgba(255,255,255,0.22)"
                          : "rgba(0,0,0,0.22)",
                        justifyContent: "center",
                        alignItems: "center",
                        marginRight: 12,
                      }}
                    >
                      <Ionicons name="add" size={18} color={subtleColor} />
                    </View>
                    <Text
                      style={{
                        flex: 1,
                        fontSize: 14,
                        color: mutedColor,
                      }}
                    >
                      {localT("schedule.addAtSameSlot")}
                    </Text>
                  </Pressable>
                )}
              </ScrollView>
            </View>
          )}
        </View>
      </Modal>
    </View>
  );
}
