import {
  Host,
  ModalBottomSheet,
  type ModalBottomSheetRef,
  RNHostView,
} from "@expo/ui/jetpack-compose";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { StyleSheet } from "react-native";

import { useColorScheme } from "@/hooks/use-color-scheme";
import {
  BottomSheetContent,
  type BottomSheetProps,
} from "./bottom-sheet-content";

export function BottomSheet({
  visible,
  onClose,
  onDismiss,
  disableAndroidSwipe,
  dismissible = true,
  title,
  children,
}: Readonly<BottomSheetProps>) {
  const colorScheme = useColorScheme();
  const sheet = useRef<ModalBottomSheetRef>(null);
  const [mounted, setMounted] = useState(visible);
  const finishDismiss = useEffectEvent(() => onDismiss?.());

  if (visible && !mounted) setMounted(true);

  useEffect(() => {
    if (visible || !mounted || !sheet.current) return;
    let cancelled = false;
    const finish = () => {
      if (cancelled) return;
      setMounted(false);
      finishDismiss();
    };
    void sheet.current.hide().then(finish, finish);
    return () => {
      cancelled = true;
    };
  }, [visible, mounted]);

  if (!mounted) return null;
  return (
    <Host
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      colorScheme={colorScheme}
    >
      <ModalBottomSheet
        ref={sheet}
        onDismissRequest={() => {
          if (visible && dismissible) onClose();
        }}
        skipPartiallyExpanded
        showDragHandle={false}
        sheetGesturesEnabled={dismissible && !disableAndroidSwipe}
        properties={{
          shouldDismissOnBackPress: dismissible,
          shouldDismissOnClickOutside: dismissible,
        }}
        containerColor={colorScheme === "dark" ? "#262626" : "#ffffff"}
      >
        <RNHostView matchContents={{ vertical: true }}>
          <BottomSheetContent
            title={title}
            disableAndroidSwipe={disableAndroidSwipe}
          >
            {children}
          </BottomSheetContent>
        </RNHostView>
      </ModalBottomSheet>
    </Host>
  );
}
