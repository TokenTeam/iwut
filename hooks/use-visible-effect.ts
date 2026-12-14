import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { AppState } from "react-native";

/** 只在页面获得焦点且应用在前台时运行，恢复可见时重新启动 */
export function useVisibleEffect(effect: () => void | (() => void)) {
  useFocusEffect(
    useCallback(() => {
      let cleanup = AppState.currentState === "active" ? effect() : undefined;
      const subscription = AppState.addEventListener("change", (state) => {
        cleanup?.();
        cleanup = state === "active" ? effect() : undefined;
      });
      return () => {
        subscription.remove();
        cleanup?.();
      };
    }, [effect]),
  );
}
