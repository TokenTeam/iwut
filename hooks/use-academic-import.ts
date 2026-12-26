import Toast from "react-native-toast-message";

import { useHaptics } from "@/hooks/use-haptics";
import { useT } from "@/lib/i18n";
import { needsProfileSync, useUserBindStore } from "@/store/user-bind";

export function useAcademicImport(onImport: () => void) {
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
    onImport();
  };
}
