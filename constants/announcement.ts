import type Ionicons from "@expo/vector-icons/Ionicons";
import type { ComponentProps } from "react";

import type { AnnouncementType } from "@/services/announcements";

export const ANNOUNCEMENT_STYLES: Record<
  AnnouncementType,
  { icon: ComponentProps<typeof Ionicons>["name"]; color: string }
> = {
  info: { icon: "information-circle-outline", color: "#3b82f6" },
  warning: { icon: "warning-outline", color: "#ca8a04" },
  event: { icon: "megaphone-outline", color: "#10b981" },
  maintenance: { icon: "construct-outline", color: "#737373" },
};
