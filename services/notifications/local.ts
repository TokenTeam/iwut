import type { NotificationResponse } from "expo-notifications";
import type { Href } from "expo-router";
import { Platform } from "react-native";

import { logger } from "@/lib/logger";
import { getNotificationLinkKind } from "@/lib/notifications";
import { createTaskQueue } from "@/lib/task-queue";

type LocalHref = Href & `/${string}`;

interface LocalNotification {
  id: string;
  title: string;
  body?: string;
  href?: LocalHref;
  scope?: string;
}

interface LocalNotificationTap {
  id: string;
  href: LocalHref;
  scope?: string;
}

const log = logger.extend("LocalNotifications");
const enqueue = createTaskQueue();
let requestedPermission = false;

const notificationModule =
  Platform.OS === "android" || Platform.OS === "ios"
    ? import("expo-notifications").then((notifications) => {
        notifications.setNotificationHandler({
          handleNotification: async ({ request }) => ({
            shouldShowBanner: true,
            shouldShowList: request.content.data?.localNotification === true,
            shouldPlaySound: true,
            shouldSetBadge: false,
          }),
        });
        return notifications;
      })
    : undefined;

void notificationModule?.catch(() => log.warn("notification-handler-failed"));

export function showLocalNotifications(
  notices: readonly LocalNotification[],
  canSend?: () => boolean,
): Promise<void> {
  if (notices.length === 0) return Promise.resolve();
  return enqueue(async () => {
    const notifications = await notificationModule;
    if (!notifications || canSend?.() === false) return;

    let permission = await notifications.getPermissionsAsync();
    if (
      !permission.granted &&
      permission.canAskAgain &&
      !requestedPermission &&
      (Platform.OS === "android" || permission.status === "undetermined")
    ) {
      requestedPermission = true;
      permission = await notifications.requestPermissionsAsync();
    }
    if (
      !permission.granted &&
      permission.ios?.status !==
        notifications.IosAuthorizationStatus.PROVISIONAL
    ) {
      return;
    }
    if (canSend?.() === false) return;

    await Promise.all(
      notices.map(({ id, title, body, href, scope }) =>
        notifications.scheduleNotificationAsync({
          identifier: id,
          content: {
            title,
            body,
            sound: "default",
            data: {
              localNotification: true,
              href: href ?? null,
              scope: scope ?? null,
            },
          },
          trigger: null,
        }),
      ),
    );
  });
}

export function dismissLocalNotifications(scope: string): Promise<void> {
  return enqueue(async () => {
    const notifications = await notificationModule;
    if (!notifications) return;
    const presented = await notifications.getPresentedNotificationsAsync();
    await Promise.all(
      presented
        .filter(({ request }) => request.content.data?.scope === scope)
        .map(({ request }) =>
          notifications.dismissNotificationAsync(request.identifier),
        ),
    );
  });
}

export function subscribeToLocalNotificationTaps(
  open: (tap: LocalNotificationTap) => void,
): () => void {
  let active = true;
  let unsubscribe: (() => void) | undefined;
  let handledIdentifier: string | undefined;

  void notificationModule
    ?.then((notifications) => {
      if (!active) return;

      const handleResponse = (response: NotificationResponse) => {
        const { identifier, content } = response.notification.request;
        if (
          !active ||
          identifier === handledIdentifier ||
          content.data?.localNotification !== true ||
          response.actionIdentifier !== notifications.DEFAULT_ACTION_IDENTIFIER
        ) {
          return;
        }

        handledIdentifier = identifier;
        notifications.clearLastNotificationResponse();
        const { href, scope } = content.data;
        if (
          typeof href !== "string" ||
          getNotificationLinkKind(href) !== "internal"
        )
          return;
        open({
          id: identifier,
          href: href as LocalHref,
          scope: typeof scope === "string" ? scope : undefined,
        });
      };

      const subscription =
        notifications.addNotificationResponseReceivedListener(handleResponse);
      unsubscribe = () => subscription.remove();
      const lastResponse = notifications.getLastNotificationResponse();
      if (lastResponse) handleResponse(lastResponse);
    })
    .catch(() => log.warn("notification-listener-failed"));

  return () => {
    active = false;
    unsubscribe?.();
  };
}
