import { router } from "expo-router";
import Toast from "react-native-toast-message";

import { useHaptics } from "@/hooks/use-haptics";
import { useT } from "@/lib/i18n";
import { needsProfileSync, useUserBindStore } from "@/store/user-bind";

export function useAcademicImport(path: "/browser/exam" | "/browser/grade") {
  const haptic = useHaptics();
  const t = useT();
  return () => {
    haptic();
    if (needsProfileSync(useUserBindStore.getState())) {
      Toast.show({
        type: "info",
        text1: t("user.profileSyncHint"),
        position: "bottom",
      });
      return;
    }
    router.push(path);
  };
}
