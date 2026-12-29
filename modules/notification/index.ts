import { requireNativeModule } from "expo-modules-core";

interface NotificationNativeModule {
  getCourseDndStatus: () => Promise<CourseDndStatus>;
  updateCourseDnd: (
    enabled: boolean,
    intervalsJson: string,
    name: string,
  ) => Promise<void>;
  openCourseDndSettings: (exactAlarm: boolean) => Promise<void>;
  requestAuthorization?: () => Promise<boolean>;

  createChannel(id: string, name: string, description: string): Promise<void>;

  showCountdown(
    id: number,
    channelId: string,
    title: string,
    body: string,
    targetTimeMs: number,
    ongoing: boolean,
    autoDismiss: boolean,
  ): Promise<void>;

  scheduleCountdown(
    id: number,
    channelId: string,
    title: string,
    body: string,
    triggerAtMs: number,
    targetTimeMs: number,
    ongoing: boolean,
    autoDismiss: boolean,
  ): Promise<void>;

  scheduleNotification: (
    id: number,
    channelId: string,
    title: string,
    body: string,
    triggerAtMs: number,
  ) => Promise<void>;

  cancel(id: number): Promise<void>;

  cancelAll(): Promise<void>;
  cancelScheduled?: () => Promise<void>;
  cancelStaleCountdowns?: (
    channelId: string,
    cutoffMs: number,
    courseIds: number[],
  ) => Promise<void>;
  cancelCountdownsAfter?: (
    channelId: string,
    cutoffMs: number,
  ) => Promise<void>;
  clearExpiredLiveActivities?: () => Promise<void>;
}

const NativeModule =
  requireNativeModule<NotificationNativeModule>("Notification");

export const createChannel = NativeModule.createChannel;
export const requestAuthorization =
  NativeModule.requestAuthorization ?? (async () => true);
export const showCountdown = NativeModule.showCountdown;
export const scheduleCountdown = NativeModule.scheduleCountdown;
export const scheduleNotification = NativeModule.scheduleNotification;
export const cancel = NativeModule.cancel;
export const cancelAll = NativeModule.cancelAll;
export const cancelScheduled = NativeModule.cancelScheduled ?? cancelAll;
export async function cancelStaleCountdowns(
  channelId: string,
  cutoffMs: number,
  courseIds: ReadonlySet<number>,
): Promise<void> {
  if (NativeModule.cancelStaleCountdowns) {
    return NativeModule.cancelStaleCountdowns(channelId, cutoffMs, [
      ...courseIds,
    ]);
  }
  await NativeModule.cancelCountdownsAfter?.(channelId, cutoffMs);
}
export const clearExpiredLiveActivities =
  NativeModule.clearExpiredLiveActivities ?? (async () => {});

export interface CourseDndStatus {
  policyAccess: boolean;
  exactAlarmAccess: boolean;
  ruleEnabled: boolean;
}

export const getCourseDndStatus = NativeModule.getCourseDndStatus;
export const updateCourseDnd = NativeModule.updateCourseDnd;
export const openCourseDndSettings = NativeModule.openCourseDndSettings;
