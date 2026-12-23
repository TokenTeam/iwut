import { Stack } from "expo-router";
import { useRef, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
} from "react-native";
import Toast from "react-native-toast-message";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { MenuGroup, MenuItem } from "@/components/ui/menu-item";
import { BUILTIN_PALETTE_NAME_KEYS } from "@/constants/course-palettes";
import { Colors } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useHaptics } from "@/hooks/use-haptics";
import { useMarkRouteInteractive } from "@/hooks/use-mark-route-interactive";
import { type Lang, languages, supportedLanguages, useT } from "@/lib/i18n";
import { reportError } from "@/lib/report";
import { useScheduleStore } from "@/store/schedule";
import { useSettingsStore } from "@/store/settings";
import { type ThemeMode, useThemeStore } from "@/store/theme";

function isCropCancelled(error: unknown) {
  const re = /cancell?ed/i;
  if (error && typeof error === "object" && "code" in error) {
    if (re.test(String((error as { code: unknown }).code))) return true;
  }
  if (error instanceof Error) return re.test(error.message);
  if (typeof error === "string") return re.test(error);
  return false;
}

export default function AppearanceScreen() {
  useMarkRouteInteractive();
  const t = useT();
  const haptic = useHaptics();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const scheme = useColorScheme();
  const iconColor = Colors[scheme === "dark" ? "dark" : "light"].icon;
  const tintColor = Colors[scheme === "dark" ? "dark" : "light"].tint;
  const themeMode = useThemeStore((s) => s.themeMode);
  const setThemeMode = useThemeStore((s) => s.setThemeMode);
  const language = useSettingsStore((s) => s.language);
  const setLanguage = useSettingsStore((s) => s.setLanguage);
  const backgroundImageUri = useScheduleStore((s) => s.backgroundImageUri);
  const setBackgroundImageUri = useScheduleStore(
    (s) => s.setBackgroundImageUri,
  );
  const [showThemePicker, setShowThemePicker] = useState(false);
  const [showLangPicker, setShowLangPicker] = useState(false);
  const [showBgPicker, setShowBgPicker] = useState(false);
  const paletteName = useScheduleStore((s) => s.colorPalette.name);
  const paletteKey = BUILTIN_PALETTE_NAME_KEYS[paletteName];
  const paletteDisplayName = paletteKey ? t(paletteKey) : paletteName;
  const pendingImagePick = useRef(false);
  const imagePickInProgress = useRef(false);

  const deleteBgFile = async (uri: string | null) => {
    if (!uri) return;
    try {
      const { File } = await import("expo-file-system");
      // 删除文件前去掉用于缓存刷新的查询参数
      const old = new File(uri.split("?")[0]);
      if (old.exists) old.delete();
    } catch {}
  };

  const pickImage = async () => {
    let tempCroppedUri: string | null = null;
    try {
      const ImagePicker = await import("expo-image-picker");
      const { File, Paths } = await import("expo-file-system");
      const ExpoImageCropTool = (await import("@bsky.app/expo-image-crop-tool"))
        .default;

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 1,
      });
      if (result.canceled) return;

      const asset = result.assets[0];
      const cropped = await ExpoImageCropTool.openCropperAsync({
        imageUri: asset.uri,
        shape: "rectangle",
        aspectRatio:
          windowWidth > 0 && windowHeight > 0
            ? windowWidth / windowHeight
            : undefined,
        format: "jpeg",
        compressImageQuality: 0.85,
        cancelButtonText: t("appearance.bgPickerCancel"),
        doneButtonText: t("appearance.bgPickerDone"),
      });

      tempCroppedUri = cropped.path;
      const source = new File(cropped.path);

      const dest = new File(Paths.document, "bg.jpg");
      if (dest.exists) dest.delete();
      await source.copy(dest);

      // 文件路径不变时通过查询参数刷新图片缓存
      setBackgroundImageUri(`${dest.uri}?v=${Date.now()}`);
      Toast.show({
        type: "success",
        text1: t("appearance.bgSetSuccess"),
        position: "bottom",
      });
    } catch (error) {
      if (isCropCancelled(error)) return;
      reportError(error, { module: "appearance", action: "set-background" });
      Toast.show({
        type: "error",
        text1: t("appearance.bgSetFailed"),
        text2: t("appearance.bgSetFailedSub"),
        position: "bottom",
      });
    } finally {
      if (tempCroppedUri) {
        try {
          const { File } = await import("expo-file-system");
          const temp = new File(tempCroppedUri);
          if (temp.exists) temp.delete();
        } catch {}
      }
      imagePickInProgress.current = false;
    }
  };

  const handlePickImage = () => {
    if (imagePickInProgress.current) return;
    imagePickInProgress.current = true;
    haptic();
    pendingImagePick.current = Platform.OS !== "web";
    setShowBgPicker(false);
    if (Platform.OS === "web") void pickImage();
  };

  const handleBgPickerDismiss = () => {
    if (!pendingImagePick.current) return;
    pendingImagePick.current = false;
    void pickImage();
  };

  const handleRemoveBg = async () => {
    haptic();
    await deleteBgFile(backgroundImageUri);
    setBackgroundImageUri(null);
    setShowBgPicker(false);
    Toast.show({
      type: "success",
      text1: t("appearance.bgRemoved"),
      position: "bottom",
    });
  };

  const themeOptions: { mode: ThemeMode; icon: string; label: string }[] = [
    {
      mode: "system",
      icon: "brightness-auto",
      label: t("appearance.themeSystem"),
    },
    { mode: "light", icon: "light-mode", label: t("appearance.themeLight") },
    { mode: "dark", icon: "dark-mode", label: t("appearance.themeDark") },
  ];

  const themeLabelMap: Record<ThemeMode, string> = {
    system: t("appearance.themeSystem"),
    light: t("appearance.themeLight"),
    dark: t("appearance.themeDark"),
  };

  const langOptions: { lang: Lang; icon: string; label: string }[] = [
    {
      lang: "system",
      icon: "brightness-auto",
      label: t("appearance.langSystem"),
    },
    ...supportedLanguages.map((lang) => ({
      lang,
      icon: "translate",
      label: t(languages[lang].labelKey),
    })),
  ];

  const languageLabel =
    language === "system"
      ? t("appearance.langSystem")
      : t(languages[language].labelKey);

  return (
    <>
      <Stack.Screen options={{ title: t("appearance.title") }} />
      <ScrollView
        className="flex-1 bg-neutral-100 dark:bg-neutral-900"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="px-4 pt-4"
      >
        <MenuGroup title={t("appearance.themeGroup")}>
          <MenuItem
            icon="palette"
            iconBg="#5856D6"
            label={t("appearance.theme")}
            value={themeLabelMap[themeMode]}
            onPress={() => setShowThemePicker(true)}
          />
          <MenuItem
            icon="image"
            iconBg="#FF2D55"
            label={t("appearance.bg")}
            value={
              backgroundImageUri
                ? t("appearance.bgSet")
                : t("appearance.bgNone")
            }
            onPress={() => setShowBgPicker(true)}
          />
        </MenuGroup>

        <MenuGroup title={t("appearance.customGroup")}>
          <MenuItem
            icon="palette"
            iconBg="#5856D6"
            label={t("appearance.palette")}
            value={paletteDisplayName}
            href="/settings/course/palette"
          />
          <MenuItem
            icon="tune"
            iconBg="#0EA5E9"
            label={t("scheduleVisual.title")}
            href="/settings/schedule-visual"
          />
        </MenuGroup>

        <MenuGroup title={t("appearance.languageGroup")}>
          <MenuItem
            icon="translate"
            iconBg="#0d9488"
            label={t("appearance.language")}
            value={languageLabel}
            onPress={() => setShowLangPicker(true)}
          />
        </MenuGroup>
      </ScrollView>

      <BottomSheet
        visible={showBgPicker}
        onClose={() => setShowBgPicker(false)}
        onDismiss={handleBgPickerDismiss}
        title={t("appearance.bgSheetTitle")}
      >
        <Pressable
          className="flex-row items-center px-5 py-3.5 active:bg-neutral-100 dark:active:bg-neutral-700"
          onPress={handlePickImage}
        >
          <IconSymbol name="photo-library" size={22} color={iconColor} />
          <Text className="ml-3 flex-1 text-base text-neutral-800 dark:text-neutral-200">
            {t("appearance.bgPickFromAlbum")}
          </Text>
        </Pressable>
        {backgroundImageUri && (
          <Pressable
            className="flex-row items-center px-5 py-3.5 active:bg-neutral-100 dark:active:bg-neutral-700"
            onPress={handleRemoveBg}
          >
            <IconSymbol name="delete-outline" size={22} color="#ef4444" />
            <Text className="ml-3 flex-1 text-base text-red-500">
              {t("appearance.bgRemove")}
            </Text>
          </Pressable>
        )}
      </BottomSheet>

      <BottomSheet
        visible={showThemePicker}
        onClose={() => setShowThemePicker(false)}
      >
        {themeOptions.map((opt) => (
          <Pressable
            key={opt.mode}
            className="flex-row items-center px-5 py-3.5 active:bg-neutral-100 dark:active:bg-neutral-700"
            onPress={() => {
              haptic();
              setThemeMode(opt.mode);
              setShowThemePicker(false);
            }}
          >
            <IconSymbol
              name={opt.icon as any}
              size={22}
              color={themeMode === opt.mode ? tintColor : iconColor}
            />
            <Text
              className={`ml-3 flex-1 text-base ${
                themeMode === opt.mode
                  ? "font-medium text-sky-600 dark:text-white"
                  : "text-neutral-800 dark:text-neutral-200"
              }`}
            >
              {opt.label}
            </Text>
            {themeMode === opt.mode && (
              <IconSymbol name="check" size={20} color={tintColor} />
            )}
          </Pressable>
        ))}
      </BottomSheet>

      <BottomSheet
        visible={showLangPicker}
        onClose={() => setShowLangPicker(false)}
      >
        {langOptions.map((opt) => (
          <Pressable
            key={opt.lang}
            className="flex-row items-center px-5 py-3.5 active:bg-neutral-100 dark:active:bg-neutral-700"
            onPress={() => {
              haptic();
              setLanguage(opt.lang);
              setShowLangPicker(false);
            }}
          >
            <IconSymbol
              name={opt.icon as any}
              size={22}
              color={language === opt.lang ? tintColor : iconColor}
            />
            <Text
              className={`ml-3 flex-1 text-base ${
                language === opt.lang
                  ? "font-medium text-sky-600 dark:text-white"
                  : "text-neutral-800 dark:text-neutral-200"
              }`}
            >
              {opt.label}
            </Text>
            {language === opt.lang && (
              <IconSymbol name="check" size={20} color={tintColor} />
            )}
          </Pressable>
        ))}
      </BottomSheet>
    </>
  );
}
