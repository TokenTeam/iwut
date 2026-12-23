import { BottomSheet as NativeBottomSheet, Host, RNHostView } from "@expo/ui";
import { Platform } from "react-native";

import { useColorScheme } from "@/hooks/use-color-scheme";

import {
  BottomSheetContent,
  type BottomSheetProps,
} from "./bottom-sheet-content";

export function BottomSheet(props: Readonly<BottomSheetProps>) {
  const colorScheme = useColorScheme();

  return (
    <Host
      style={{ position: "absolute" }}
      pointerEvents="none"
      colorScheme={colorScheme}
    >
      <NativeBottomSheet
        isPresented={props.visible}
        shouldDismissOnBackPress={props.dismissible}
        shouldDismissOnClickOutside={props.dismissible}
        onDismiss={() => {
          if (props.dismissible === false) return;
          props.onClose();
          props.onDismiss?.();
        }}
        contentPadding={0}
        showDragIndicator={Platform.OS !== "android"}
        containerColor={colorScheme === "dark" ? "#262626" : "#ffffff"}
      >
        <RNHostView matchContents={{ vertical: true }}>
          <BottomSheetContent title={props.title}>
            {props.children}
          </BottomSheetContent>
        </RNHostView>
      </NativeBottomSheet>
    </Host>
  );
}
