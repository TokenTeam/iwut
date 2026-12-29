import { router } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useCallback, useEffect, useRef, useState } from "react";
import { Appearance } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { Colors } from "@/constants/theme";
import { logger } from "@/lib/logger";
import {
  logStartup,
  markRootLayout,
  markSplashReleased,
} from "@/lib/startup-metrics";
import { useStartupStore } from "@/store/startup";

const RENDER_WAIT_MS = 2000;
const log = logger.extend("Startup");
// 在应用内主题覆盖系统外观前，记录原生启动屏的背景色
const backgroundColor =
  Colors[Appearance.getColorScheme() === "dark" ? "dark" : "light"].background;

void SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ duration: 0, fade: false });

export function useStartup({
  assetsReady,
  routeReady,
  inTabs,
  activeTab,
  needsOnboarding,
}: {
  assetsReady: boolean;
  routeReady: boolean;
  inTabs: boolean;
  activeTab: string;
  needsOnboarding: boolean;
}) {
  const [rootLaidOut, setRootLaidOut] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [released, setReleased] = useState(false);
  const reducedMotion = useReducedMotion();
  const [revealFinished, setRevealFinished] = useState(reducedMotion);
  const finishReveal = useCallback(() => setRevealFinished(true), []);
  const ready = released && revealFinished;
  const hiding = useRef(false);
  const screenReady = useStartupStore((state) =>
    activeTab === "index"
      ? state.homeReady
      : activeTab === "course"
        ? state.courseReady
        : true,
  );
  const onRootLayout = useCallback(() => {
    markRootLayout();
    setRootLaidOut(true);
  }, []);

  useEffect(() => {
    if (ready) return logStartup(reducedMotion);
  }, [ready, reducedMotion]);

  useEffect(() => {
    if (!assetsReady || !inTabs || needsOnboarding) return;
    const startup = useStartupStore.getState();
    if (startup.tabsRequested) return;
    startup.requestTabs();
    router.prefetch("/course");
    router.prefetch("/");
  }, [assetsReady, inTabs, needsOnboarding]);

  useEffect(() => {
    if (!ready || !inTabs || needsOnboarding) return;
    const startup = useStartupStore.getState();
    if (startup.warmAllTabs) return;
    // 动画结束后再挂载剩余 Tab 和课表周次滚轮组件
    const idle = requestIdleCallback(startup.requestAllTabs, { timeout: 2000 });
    return () => cancelIdleCallback(idle);
  }, [ready, inTabs, needsOnboarding]);

  useEffect(() => {
    if (!rootLaidOut || released) return;
    // 隐藏页未能完成布局时也要释放启动屏
    const timer = setTimeout(() => setTimedOut(true), RENDER_WAIT_MS);
    return () => clearTimeout(timer);
  }, [released, rootLaidOut]);

  // 只等待启动页面，隐藏页的预热不能阻塞启动
  const canRelease =
    timedOut || (routeReady && (!inTabs || (!needsOnboarding && screenReady)));

  useEffect(() => {
    if (!assetsReady || !rootLaidOut || !canRelease || released) return;
    let secondFrame: number | undefined;
    // 就绪信号之后留出绘制帧，避免启动屏下露出未完成的画面
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        if (hiding.current) return;
        hiding.current = true;
        const { homeReady, courseReady } = useStartupStore.getState();
        log.debug("splash released", {
          activeTab,
          homeReady,
          courseReady,
          timedOut,
        });
        const release = (hideFailed: boolean) => {
          markSplashReleased(timedOut, hideFailed);
          setReleased(true);
        };
        void SplashScreen.hideAsync().then(
          () => release(false),
          () => release(true),
        );
      });
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      if (secondFrame !== undefined) cancelAnimationFrame(secondFrame);
    };
  }, [activeTab, assetsReady, canRelease, released, rootLaidOut, timedOut]);

  return {
    onRootLayout,
    released,
    ready,
    reveal: revealFinished
      ? null
      : { backgroundColor, released, onFinish: finishReveal },
  };
}
