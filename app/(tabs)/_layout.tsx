import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { Tabs, type TabsScreenOptions } from "expo-router/js-tabs";
import { type ComponentRef, forwardRef, useEffect } from "react";
import { View } from "react-native";
import {
  InnerScreen,
  ScreenContext,
  type ScreenProps,
} from "react-native-screens";

import { TabButton, type TabIcon } from "@/components/layout/tab-button";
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

function tabOptions(
  title: string,
  icon: TabIcon,
  activeColor: string,
): TabsScreenOptions {
  if (process.env.EXPO_OS === "android") {
    return {
      title,
      tabBarButton: (props) => (
        <TabButton
          {...props}
          label={title}
          icon={icon}
          activeColor={activeColor}
        />
      ),
    };
  }

  return {
    title,
    tabBarActiveTintColor: activeColor,
    tabBarIcon: ({ color, focused }) => (
      <Ionicons
        name={focused ? icon : `${icon}-outline`}
        size={24}
        style={{ color }}
      />
    ),
  };
}

export default function TabLayout() {
  const t = useT();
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
        headerShown: false,
        sceneStyle: { backgroundColor: "transparent" },
      }}
    >
      <Tabs.Screen
        name="index"
        options={tabOptions(t("nav.home"), "home", TAB_COLORS.home)}
      />
      <Tabs.Screen
        name="course"
        options={tabOptions(t("nav.course"), "calendar", TAB_COLORS.course)}
      />
      <Tabs.Screen
        name="function"
        options={tabOptions(t("nav.function"), "grid", TAB_COLORS.function)}
      />
      <Tabs.Screen
        name="user"
        options={tabOptions(t("nav.user"), "person", TAB_COLORS.user)}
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
