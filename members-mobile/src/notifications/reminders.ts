import * as Notifications from "expo-notifications";
import { MEMBER_PUSH_CHANNEL_ID, ensureAndroidChannel } from "./push";

const ID_PREFIX = "aqa-reminder|";

export interface ReminderNotice {
  id: string;
  at: Date;
  title: string;
  body: string;
  data: { type: "session_reminder" | "renewal_reminder"; swimmerId: string };
}

async function replaceAll(notices: ReminderNotice[]): Promise<void> {
  const wanted = new Set(notices.map((n) => ID_PREFIX + n.id));
  for (const { identifier } of await Notifications.getAllScheduledNotificationsAsync()) {
    if (identifier.startsWith(ID_PREFIX) && !wanted.has(identifier)) {
      await Notifications.cancelScheduledNotificationAsync(identifier);
    }
  }
  // Never asks: the permission is requested at sign-in and from the switch in Profile.
  if (notices.length === 0 || (await Notifications.getPermissionsAsync()).status !== "granted") return;
  await ensureAndroidChannel();
  for (const n of notices) {
    // The same identifier replaces the one already scheduled, so a new hour or language takes over.
    await Notifications.scheduleNotificationAsync({
      identifier: ID_PREFIX + n.id,
      content: { title: n.title, body: n.body, data: n.data, sound: true },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: n.at,
        channelId: MEMBER_PUSH_CHANNEL_ID,
      },
    });
  }
}

let queue: Promise<void> = Promise.resolve();

/**
 * Makes the reminders kept by this phone exactly these. One call at a time and in order, so signing out
 * always clears what an earlier call was still adding. Works offline, and without the server.
 */
export function syncReminders(build: () => Promise<ReminderNotice[]>): void {
  queue = queue.then(async () => replaceAll(await build())).catch(() => undefined);
}
