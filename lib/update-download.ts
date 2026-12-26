import { Linking } from "react-native";
import Toast from "react-native-toast-message";

import { t } from "@/lib/i18n";

export function buildAndroidDownloadUrl(
  version: string,
  channel: string,
): string {
  return `https://download.tokenteam.dev/iwut/${version}/${encodeURIComponent(channel)}.apk`;
}

export function openUpdateDownload(url: string) {
  Linking.openURL(url).catch(() => {
    Toast.show({
      type: "error",
      text1: t("update.downloadFailed"),
      position: "bottom",
    });
  });
}
