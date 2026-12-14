import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import {
  type ComponentProps,
  type ComponentRef,
  forwardRef,
  useEffect,
} from "react";
import { View } from "react-native";
import {
  InnerScreen,
  ScreenContext,
  type ScreenProps,
} from "react-native-screens";

import { Colors } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useHaptics } from "@/hooks/use-haptics";
import { useT } from "@/lib/i18n";
import { useSettingsStore } from "@/store/settings";
import { useStartupStore } from "@/store/startup";

let hasLaunched = false;

const AndroidTabScene = forwardRef<ComponentRef<typeof View>, ScreenProps>(
  function AndroidTabScene({ activityState, style, children }, ref) {
    const hidden = activityState === 0;
    return (
      <View
        ref={ref}
        collapsable={false}
        style={[style, { opacity: hidden ? 0 : 1 }]}
        pointerEvents={hidden ? "none" : "auto"}
        importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
      >
        <ScreenContext.Provider value={InnerScreen}>
          {children}
        </ScreenContext.Provider>
      </View>
    );
  },
);

const TAB_COLORS = {
  home: "#007AFF",
  course: "#34C759",
  function: "#AF52DE",
  user: "#FF9500",
} as const;

function TabIcon({
  focused,
  color,
  icon,
  iconOutline,
  activeColor,
}: {
  focused: boolean;
  color: NonNullable<ComponentProps<typeof Ionicons>["color"]>;
  icon: ComponentProps<typeof Ionicons>["name"];
  iconOutline: ComponentProps<typeof Ionicons>["name"];
  activeColor: string;
}) {
  return (
    <Ionicons
      name={focused ? icon : iconOutline}
      size={24}
      color={focused ? activeColor : color}
    />
  );
}

export default function TabLayout() {
  const t = useT();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme === "dark" ? "dark" : "light"];
  const haptic = useHaptics();
  const warmAllTabs = useStartupStore((state) => state.warmAllTabs);

  useEffect(() => {
    if (!hasLaunched) {
      hasLaunched = true;
      if (useSettingsStore.getState().openCourseOnLaunch) {
        router.navigate("/course");
      }
    }
  }, []);

  const tabs = (
    <Tabs
      backBehavior="none"
      detachInactiveScreens={false}
      screenListeners={{
        tabPress: () => haptic(),
      }}
      screenOptions={{
        lazy: !warmAllTabs,
        tabBarActiveTintColor: theme.tint,
        headerShown: false,
        sceneStyle: { backgroundColor: "transparent" },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t("nav.home"),
          tabBarActiveTintColor: TAB_COLORS.home,
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              focused={focused}
              color={
                typeof color === "number"
                  ? theme.tabIconDefault
                  : (color ?? theme.tabIconDefault)
              }
              icon="home"
              iconOutline="home-outline"
              activeColor={TAB_COLORS.home}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="course"
        options={{
          title: t("nav.course"),
          tabBarActiveTintColor: TAB_COLORS.course,
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              focused={focused}
              color={
                typeof color === "number"
                  ? theme.tabIconDefault
                  : (color ?? theme.tabIconDefault)
              }
              icon="calendar"
              iconOutline="calendar-outline"
              activeColor={TAB_COLORS.course}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="function"
        options={{
          title: t("nav.function"),
          tabBarActiveTintColor: TAB_COLORS.function,
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              focused={focused}
              color={
                typeof color === "number"
                  ? theme.tabIconDefault
                  : (color ?? theme.tabIconDefault)
              }
              icon="grid"
              iconOutline="grid-outline"
              activeColor={TAB_COLORS.function}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="user"
        options={{
          title: t("nav.user"),
          tabBarActiveTintColor: TAB_COLORS.user,
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              focused={focused}
              color={
                typeof color === "number"
                  ? theme.tabIconDefault
                  : (color ?? theme.tabIconDefault)
              }
              icon="person"
              iconOutline="person-outline"
              activeColor={TAB_COLORS.user}
            />
          ),
        }}
      />
    </Tabs>
  );

  if (process.env.EXPO_OS !== "android") return tabs;
  return (
    <ScreenContext.Provider value={AndroidTabScene}>
      {tabs}
    </ScreenContext.Provider>
  );
}
