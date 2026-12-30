import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { memberApiClient } from "../api/client";
import type { SupportedLocale } from "../i18n/translations";

// Must match MEMBER_PUSH_CHANNEL_ID in src/lib/member-push.ts on the server.
export const MEMBER_PUSH_CHANNEL_ID = "aqa-swim-members";

/** on: registered; off: turned off in the app; denied: refused in phone settings; unavailable: this
 * build or device cannot get a push token; error: AQA could not be reached to save it. */
export type MemberPushState = "on" | "off" | "denied" | "unavailable" | "error";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(MEMBER_PUSH_CHANNEL_ID, {
    name: "AQA Members",
    importance: Notifications.AndroidImportance.HIGH,
    lightColor: "#00C8E6",
  });
}

function getProjectId(): string | undefined {
  return (
    (Constants.expoConfig?.extra?.eas?.projectId as string | undefined) ??
    Constants.easConfig?.projectId ??
    undefined
  );
}

/**
 * Registers this phone for notifications. With `askPermission` false nothing is shown to the user:
 * used on start to refresh a token that may have changed.
 */
export async function enableMemberPush(
  locale: SupportedLocale,
  options: { askPermission: boolean }
): Promise<MemberPushState> {
  if (!Device.isDevice) return "unavailable";

  let token: string;
  try {
    const current = await Notifications.getPermissionsAsync();
    let status = current.status;
    if (status !== "granted") {
      if (!options.askPermission) return current.canAskAgain ? "off" : "denied";
      status = (await Notifications.requestPermissionsAsync()).status;
    }
    if (status !== "granted") return "denied";

    await ensureAndroidChannel();
    const projectId = getProjectId();
    // Push tokens need the Expo project id created by `eas init`.
    if (!projectId) return "unavailable";
    token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch {
    return "unavailable";
  }

  try {
    await memberApiClient.registerPushToken(token, locale);
    return "on";
  } catch {
    return "error";
  }
}

/** Stops notifications to this phone. Works offline too: the token is then cleared at sign-out. */
export async function disableMemberPush(): Promise<void> {
  try {
    await memberApiClient.registerPushToken(null);
  } catch {
    // Signing out also ends this device session, which stops its notifications.
  }
}

export interface MemberPushData {
  type?: string;
  swimmerId?: string;
  postId?: string;
  threadId?: string;
}

export function readPushData(notification: Notifications.Notification): MemberPushData {
  const data = notification.request.content.data as Record<string, unknown> | null | undefined;
  return {
    type: typeof data?.type === "string" ? data.type : undefined,
    swimmerId: typeof data?.swimmerId === "string" ? data.swimmerId : undefined,
    postId: typeof data?.postId === "string" ? data.postId : undefined,
    threadId: typeof data?.threadId === "string" ? data.threadId : undefined,
  };
}
