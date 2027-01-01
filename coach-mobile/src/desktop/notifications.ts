/**
 * The part of expo-notifications the app uses. Windows has no push service for this app: session
 * reminders show while the app is open, and news arrives when the coach comes back to the window.
 */
export const AndroidImportance = { HIGH: 4 };
export const SchedulableTriggerInputTypes = { DATE: "date" };

const granted = { granted: true, canAskAgain: true, status: "granted", expires: "never" };
export const getPermissionsAsync = async () => granted;
export const requestPermissionsAsync = async () => granted;
export const setNotificationHandler = () => {};
export const setNotificationChannelAsync = async () => null;
export const useLastNotificationResponse = () => null;
export const addNotificationReceivedListener = () => ({ remove: () => {} });
/** The caller treats this as "no push here" and registers nothing on the server. */
export const getExpoPushTokenAsync = async () => {
  throw new Error("No push on Windows");
};

const timers = new Map<string, ReturnType<typeof setTimeout>>();

interface Request {
  identifier?: string;
  content: { title?: string; body?: string };
  trigger: { date?: Date } | null;
}
export async function scheduleNotificationAsync({ identifier, content, trigger }: Request): Promise<string> {
  const id = identifier ?? String(Date.now());
  const wait = trigger?.date ? trigger.date.getTime() - Date.now() : 0;
  clearTimeout(timers.get(id));
  timers.set(
    id,
    setTimeout(() => {
      timers.delete(id);
      new Notification(content.title ?? "", { body: content.body });
    }, Math.max(0, wait))
  );
  return id;
}

export async function cancelAllScheduledNotificationsAsync(): Promise<void> {
  timers.forEach((timer) => clearTimeout(timer));
  timers.clear();
}
