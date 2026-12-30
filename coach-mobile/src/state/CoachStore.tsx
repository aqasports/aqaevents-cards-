import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState, type AppStateStatus } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as LocalAuthentication from "expo-local-authentication";
import * as Notifications from "expo-notifications";
import { coachApiClient } from "../api/client";
import {
  normalizeBootstrapPayload,
  type ChatThreadSummary,
  type CoachBootstrapPayload,
  type CoachUserProfile,
} from "../contract";
import { applyGroupScope, knownGroupScope, toggleGroupScope, type GroupScope } from "../contract/rules";
import {
  isRtlLocale,
  translate,
  type SupportedLocale,
} from "../i18n/translations";
import {
  readCoachPush,
  registerCoachPushNotifications,
  scheduleLocalSessionReminders,
} from "../notifications/push";
import type { Yell } from "../contract/feed-contract";
import { feedChanged, resetFeed } from "../social/store";
import type { OutboxMutation } from "../sync/outbox";

const BOOTSTRAP_CACHE_KEY = "aqa_coach_v2_bootstrap_cache";
const LOCALE_STORAGE_KEY = "aqa_coach_v2_locale";
const BIOMETRIC_PREF_KEY = "aqa_coach_v2_biometric_enabled";
const REMINDERS_PREF_KEY = "aqa_coach_v2_local_reminders_enabled";
const NOTIFY_SETTINGS_KEY = "aqa_coach_v2_notify_settings";
const GROUP_SCOPE_KEY = "aqa_coach_v2_group_scope";
const FOREGROUND_REFRESH_MIN_MS = 120_000;
const BIOMETRIC_RELOCK_MS = 5 * 60_000;

export interface CoachNotificationSettings {
  isAuthorized: boolean;
  notifyNewClient: boolean;
  notifyGroupMovement: boolean;
  notifyReplacements: boolean;
  notifySessionReminder: boolean;
  dismissedIds: string[];
}

const DEFAULT_NOTIFY_SETTINGS: CoachNotificationSettings = {
  isAuthorized: true,
  notifyNewClient: true,
  notifyGroupMovement: true,
  notifyReplacements: true,
  notifySessionReminder: true,
  dismissedIds: [],
};

/** Groups the head coach chose to see, saved per coach on this phone. Other roles always see their own. */
async function readGroupScope(coach: CoachUserProfile): Promise<GroupScope> {
  if (!coach.isHeadCoach) return null;
  try {
    const saved: unknown = JSON.parse((await AsyncStorage.getItem(`${GROUP_SCOPE_KEY}:${coach.coachId}`)) ?? "null");
    return Array.isArray(saved) && saved.length > 0 ? saved.map(String) : null;
  } catch {
    return null;
  }
}

function usableScope(data: CoachBootstrapPayload, scope: GroupScope) {
  return knownGroupScope(scope, [data.coach.coachId, ...data.allCoaches.map((c) => c.id)]);
}

function scoped(data: CoachBootstrapPayload, scope: GroupScope) {
  return applyGroupScope(data, scope, data.coach.coachId);
}

interface CoachStoreValue {
  isBooting: boolean;
  isRefreshing: boolean;
  isBiometricLocked: boolean;
  biometricEnabled: boolean;
  localRemindersEnabled: boolean;
  notifySettings: CoachNotificationSettings;
  locale: SupportedLocale;
  isRtl: boolean;
  user: CoachUserProfile | null;
  bootstrap: CoachBootstrapPayload | null;
  /** What the tabs list: `bootstrap` narrowed to the groups the head coach chose. */
  shown: Pick<CoachBootstrapPayload, "groups" | "sessions" | "swimmers">;
  groupScope: GroupScope;
  /** Ticks a coach on or off; null shows every group. */
  chooseGroups: (coachId: string | null) => Promise<void>;
  outboxItems: OutboxMutation[];
  rejectedItems: OutboxMutation[];
  t: (key: string, params?: Record<string, string | number>) => string;
  setLocale: (next: SupportedLocale) => Promise<void>;
  setBiometricEnabled: (enabled: boolean) => Promise<void>;
  setLocalRemindersEnabled: (enabled: boolean) => Promise<void>;
  updateNotifySettings: (patch: Partial<CoachNotificationSettings>) => Promise<void>;
  dismissNotification: (id: string) => Promise<void>;
  dismissAllNotifications: (ids: string[]) => Promise<void>;
  sendTestLocalNotification: () => Promise<boolean>;
  unlockWithBiometrics: () => Promise<boolean>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  flushOfflineOutbox: () => Promise<void>;
  clearRejectedQueue: () => Promise<void>;
  /** Team and family conversations (memory only: messages are not kept on the phone). */
  chatThreads: ChatThreadSummary[] | null;
  isLoadingChat: boolean;
  chatLoadFailed: boolean;
  /** Messages dot in the header: from the bootstrap, the thread list and chat pushes. */
  hasUnreadChat: boolean;
  /** Fetches the list, at most once every 2 minutes unless forced (no polling). */
  loadChatThreads: (force?: boolean) => Promise<void>;
  /** Per thread id, changes when a chat push for it arrives, so an open conversation fetches. */
  chatPushVersion: Record<string, number>;
  onChatPush: (threadId: string) => void;
  /** The coach saw the thread up to its newest message (server date): clears its dot. */
  markChatThreadRead: (threadId: string, newestMessageAt: string | null) => void;
  /** A team thread was locked or opened again from its screen. */
  setChatThreadLockedLocal: (threadId: string, isLocked: boolean) => void;
  /** Fetches the YELLs: after a push, or when the YELL screen opens. */
  loadYells: () => Promise<void>;
  /** A YELL was sent or taken back on this phone. */
  setYells: (change: (yells: Yell[]) => Yell[], left?: number) => void;
  /** The coach chose or removed their photo. */
  setMyPhoto: (photoUrl: string | null) => Promise<void>;
}

const CoachStoreContext = createContext<CoachStoreValue | null>(null);

export function CoachStoreProvider({ children }: { children: React.ReactNode }) {
  const [isBooting, setIsBooting] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isBiometricLocked, setIsBiometricLocked] = useState(false);
  const [biometricEnabled, setBiometricEnabledState] = useState(false);
  const [localRemindersEnabled, setLocalRemindersEnabledState] = useState(true);
  const [notifySettings, setNotifySettings] =
    useState<CoachNotificationSettings>(DEFAULT_NOTIFY_SETTINGS);
  const [locale, setLocaleState] = useState<SupportedLocale>("fr");
  const [user, setUser] = useState<CoachUserProfile | null>(null);
  const [bootstrap, setBootstrap] = useState<CoachBootstrapPayload | null>(null);
  const [groupScope, setGroupScope] = useState<GroupScope>(null);
  const [outboxItems, setOutboxItems] = useState<OutboxMutation[]>([]);
  const [rejectedItems, setRejectedItems] = useState<OutboxMutation[]>([]);
  // Refs keep refreshWorkspace stable so the boot effect runs exactly once.
  const remindersOnRef = useRef(true);
  const localeRef = useRef<SupportedLocale>("fr");
  const lastRefreshAtRef = useRef(0);
  const backgroundedAtRef = useRef<number | null>(null);
  const [chatThreads, setChatThreads] = useState<ChatThreadSummary[] | null>(null);
  const [isLoadingChat, setIsLoadingChat] = useState(false);
  const [chatLoadFailed, setChatLoadFailed] = useState(false);
  const [hasUnreadChat, setHasUnreadChat] = useState(false);
  const [chatPushVersion, setChatPushVersion] = useState<Record<string, number>>({});
  const chatFetchedAtRef = useRef(0);
  const chatInFlightRef = useRef(false);
  // Newest message (server date) the coach saw per thread: a list fetched before the read marker was
  // stored must not bring the dot back.
  const chatSeenUpToRef = useRef(new Map<string, string>());

  const applySeen = useCallback((threads: ChatThreadSummary[]) => {
    const seen = chatSeenUpToRef.current;
    return threads.map((thread) => {
      const upTo = thread.threadId ? seen.get(thread.threadId) : undefined;
      if (!thread.unread || !upTo || !thread.lastMessageAt) return thread;
      return thread.lastMessageAt <= upTo ? { ...thread, unread: false } : thread;
    });
  }, []);

  const resetChat = useCallback(() => {
    setChatThreads(null);
    setChatLoadFailed(false);
    setHasUnreadChat(false);
    setChatPushVersion({});
    chatFetchedAtRef.current = 0;
    chatSeenUpToRef.current = new Map();
  }, []);

  const loadChatThreads = useCallback(
    async (force = false) => {
      if (chatInFlightRef.current) return;
      if (!force && Date.now() - chatFetchedAtRef.current < FOREGROUND_REFRESH_MIN_MS) return;
      chatInFlightRef.current = true;
      setIsLoadingChat(true);
      try {
        const threads = applySeen(await coachApiClient.getChatThreads());
        chatFetchedAtRef.current = Date.now();
        setChatThreads(threads);
        setChatLoadFailed(false);
        setHasUnreadChat(threads.some((thread) => thread.unread));
      } catch {
        setChatLoadFailed(true);
      } finally {
        chatInFlightRef.current = false;
        setIsLoadingChat(false);
      }
    },
    [applySeen]
  );

  // A chat push: the open conversation fetches (its counter changes) and the list is refreshed.
  const onChatPush = useCallback(
    (threadId: string) => {
      setChatPushVersion((prev) => ({ ...prev, [threadId]: (prev[threadId] ?? 0) + 1 }));
      setHasUnreadChat(true);
      void loadChatThreads(true);
    },
    [loadChatThreads]
  );

  const markChatThreadRead = useCallback((threadId: string, newestMessageAt: string | null) => {
    if (newestMessageAt) {
      const before = chatSeenUpToRef.current.get(threadId);
      if (!before || newestMessageAt > before) chatSeenUpToRef.current.set(threadId, newestMessageAt);
    }
    setChatThreads((prev) => {
      if (!prev) return prev;
      const next = prev.map((thread) =>
        thread.threadId === threadId ? { ...thread, unread: false } : thread
      );
      setHasUnreadChat(next.some((thread) => thread.unread));
      return next;
    });
  }, []);

  const setChatThreadLockedLocal = useCallback((threadId: string, isLocked: boolean) => {
    setChatThreads((prev) =>
      prev ? prev.map((thread) => (thread.threadId === threadId ? { ...thread, isLocked } : thread)) : prev
    );
  }, []);

  const setYells = useCallback((change: (yells: Yell[]) => Yell[], left?: number) => {
    setBootstrap((prev) =>
      prev ? { ...prev, yells: change(prev.yells), yellsLeft: left ?? prev.yellsLeft } : prev
    );
  }, []);

  const loadYells = useCallback(async () => {
    const { yells, left } = await coachApiClient.getYells();
    setYells(() => yells, left);
  }, [setYells]);

  const setMyPhoto = useCallback(
    async (photoUrl: string | null) => {
      if (!user) return;
      const next = { ...user, photoUrl };
      setUser(next);
      setBootstrap((prev) => {
        if (!prev) return prev;
        const allCoaches = prev.allCoaches.map((c) => (c.id === next.coachId ? { ...c, photoUrl } : c));
        return { ...prev, coach: next, allCoaches, colleagues: allCoaches };
      });
      await coachApiClient.saveProfile(next);
      // The coach's posts and comments carry the photo.
      feedChanged();
    },
    [user]
  );

  useEffect(() => {
    remindersOnRef.current = localRemindersEnabled && notifySettings.notifySessionReminder;
  }, [localRemindersEnabled, notifySettings.notifySessionReminder]);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  const reloadQueues = useCallback(async () => {
    const [pending, rejected] = await Promise.all([
      coachApiClient.outbox.getOutbox(),
      coachApiClient.outbox.getRejected(),
    ]);
    setOutboxItems(pending);
    setRejectedItems(rejected);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    lastRefreshAtRef.current = Date.now();
    setIsRefreshing(true);
    try {
      await coachApiClient.flushOutbox();
      await reloadQueues();
      const fresh = await coachApiClient.getBootstrap();
      const scope = usableScope(fresh, await readGroupScope(fresh.coach));
      setGroupScope(scope);
      setBootstrap(fresh);
      setUser(fresh.coach);
      setHasUnreadChat(fresh.chatUnread);
      await AsyncStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify(fresh));
      if (remindersOnRef.current) {
        await scheduleLocalSessionReminders(
          scoped(fresh, scope).sessions,
          Number(fresh.appConfig.reminderMinutes) || 10,
          localeRef.current
        );
      }
    } catch {
      await reloadQueues();
    } finally {
      setIsRefreshing(false);
    }
  }, [reloadQueues]);

  useEffect(() => {
    coachApiClient.onUnauthorized = () => {
      // The next coach on this phone must not see the cached swimmers.
      void AsyncStorage.removeItem(BOOTSTRAP_CACHE_KEY);
      void Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
      setUser(null);
      setBootstrap(null);
      resetChat();
      resetFeed();
    };

    (async () => {
      try {
        const [savedLocale, bioPref, remPref, rawNotify, storedUser, cachedBoot] =
          await Promise.all([
            AsyncStorage.getItem(LOCALE_STORAGE_KEY),
            AsyncStorage.getItem(BIOMETRIC_PREF_KEY),
            AsyncStorage.getItem(REMINDERS_PREF_KEY),
            AsyncStorage.getItem(NOTIFY_SETTINGS_KEY),
            coachApiClient.getStoredUser(),
            AsyncStorage.getItem(BOOTSTRAP_CACHE_KEY),
          ]);

        if (savedLocale === "fr" || savedLocale === "en" || savedLocale === "ar") {
          setLocaleState(savedLocale);
          localeRef.current = savedLocale;
        }
        const bioOn = bioPref === "true";
        setBiometricEnabledState(bioOn);
        setLocalRemindersEnabledState(remPref !== "false");

        let sessionReminderOn = true;
        let pushOn = true;
        if (rawNotify) {
          try {
            const parsed = JSON.parse(rawNotify) as Partial<CoachNotificationSettings>;
            setNotifySettings({ ...DEFAULT_NOTIFY_SETTINGS, ...parsed });
            sessionReminderOn = parsed.notifySessionReminder !== false;
            pushOn = parsed.isAuthorized !== false;
          } catch {
            // Keep default settings
          }
        }
        remindersOnRef.current = remPref !== "false" && sessionReminderOn;

        if (storedUser) {
          setGroupScope(await readGroupScope(storedUser));
          setUser(storedUser);
          if (bioOn) setIsBiometricLocked(true);
          if (cachedBoot) {
            try {
              const rawBoot = JSON.parse(cachedBoot) as Record<string, unknown>;
              const cached = normalizeBootstrapPayload(rawBoot);
              setBootstrap(cached);
              setHasUnreadChat(cached.chatUnread);
            } catch {
              // Ignore corrupt cache
            }
          }
          await reloadQueues();
          void refreshWorkspace();
          if (pushOn) void registerCoachPushNotifications();
        }
      } finally {
        setIsBooting(false);
      }
    })();
  }, [refreshWorkspace, reloadQueues, resetChat]);

  // Event-driven foreground gate: refresh only when returning to active foreground or receiving a push.
  useEffect(() => {
    if (!user) return;

    const handleAppState = (nextState: AppStateStatus) => {
      if (nextState === "background") {
        backgroundedAtRef.current = Date.now();
        return;
      }
      if (nextState === "active") {
        const awayMs = backgroundedAtRef.current ? Date.now() - backgroundedAtRef.current : 0;
        backgroundedAtRef.current = null;
        if (biometricEnabled && awayMs >= BIOMETRIC_RELOCK_MS) setIsBiometricLocked(true);
        if (Date.now() - lastRefreshAtRef.current >= FOREGROUND_REFRESH_MIN_MS) {
          void refreshWorkspace();
        }
      }
    };

    const appStateSub = AppState.addEventListener("change", handleAppState);
    const pushSub = Notifications.addNotificationReceivedListener((notification) => {
      // A message, a post or a YELL needs only its own data, not the whole workspace.
      const push = readCoachPush(notification);
      if (push?.type === "chat") return onChatPush(push.threadId);
      if (push?.type === "feed") return feedChanged();
      if (push?.type === "yell") return void loadYells().catch(() => {});
      if (AppState.currentState === "active") {
        void refreshWorkspace();
      }
    });

    return () => {
      appStateSub.remove();
      pushSub.remove();
    };
  }, [user, refreshWorkspace, biometricEnabled, onChatPush, loadYells]);

  const chooseGroups = useCallback(
    async (coachId: string | null) => {
      if (!user || !bootstrap) return;
      const next = coachId ? toggleGroupScope(groupScope, coachId) : null;
      setGroupScope(next);
      await AsyncStorage.setItem(`${GROUP_SCOPE_KEY}:${user.coachId}`, JSON.stringify(next));
      if (remindersOnRef.current) {
        await scheduleLocalSessionReminders(
          scoped(bootstrap, next).sessions,
          Number(bootstrap.appConfig.reminderMinutes) || 10,
          localeRef.current
        );
      }
    },
    [user, bootstrap, groupScope]
  );

  const shown = useMemo(
    () => (bootstrap ? scoped(bootstrap, groupScope) : { groups: [], sessions: [], swimmers: [] }),
    [bootstrap, groupScope]
  );

  const setLocale = useCallback(async (next: SupportedLocale) => {
    setLocaleState(next);
    await AsyncStorage.setItem(LOCALE_STORAGE_KEY, next);
  }, []);

  const setBiometricEnabled = useCallback(async (enabled: boolean) => {
    setBiometricEnabledState(enabled);
    await AsyncStorage.setItem(BIOMETRIC_PREF_KEY, enabled ? "true" : "false");
  }, []);

  const setLocalRemindersEnabled = useCallback(async (enabled: boolean) => {
    setLocalRemindersEnabledState(enabled);
    await AsyncStorage.setItem(REMINDERS_PREF_KEY, enabled ? "true" : "false");
    if (!enabled) {
      await Notifications.cancelAllScheduledNotificationsAsync();
    }
  }, []);

  const updateNotifySettings = useCallback(
    async (patch: Partial<CoachNotificationSettings>) => {
      // The server pushes to whatever token it holds, so the main switch has to remove it.
      if (patch.isAuthorized === false) void coachApiClient.registerPushToken(null).catch(() => {});
      if (patch.isAuthorized === true) void registerCoachPushNotifications();
      setNotifySettings((prev) => {
        const next = { ...prev, ...patch };
        void AsyncStorage.setItem(NOTIFY_SETTINGS_KEY, JSON.stringify(next));
        if (patch.notifySessionReminder === false) {
          void Notifications.cancelAllScheduledNotificationsAsync();
        }
        return next;
      });
    },
    []
  );

  const dismissNotification = useCallback(async (id: string) => {
    setNotifySettings((prev) => {
      if (prev.dismissedIds.includes(id)) return prev;
      const next = {
        ...prev,
        dismissedIds: [...prev.dismissedIds, id],
      };
      void AsyncStorage.setItem(NOTIFY_SETTINGS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const dismissAllNotifications = useCallback(async (ids: string[]) => {
    setNotifySettings((prev) => {
      const merged = Array.from(new Set([...prev.dismissedIds, ...ids]));
      const next = {
        ...prev,
        dismissedIds: merged,
      };
      void AsyncStorage.setItem(NOTIFY_SETTINGS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const sendTestLocalNotification = useCallback(async (): Promise<boolean> => {
    try {
      const perm = await Notifications.getPermissionsAsync();
      let granted = perm.granted;
      if (!granted) {
        const req = await Notifications.requestPermissionsAsync();
        granted = req.granted;
      }
      if (!granted) return false;
      await Notifications.scheduleNotificationAsync({
        content: {
          title: "AQA Swim Coaches Pro",
          body:
            locale === "ar"
              ? "إشعار تجريبي: نظام تنبيهات AQA يعمل بنجاح."
              : locale === "en"
              ? "Test alert: AQA Coaches notification channel is active."
              : "Alerte de test : Le canal de notification AQA Coaches est actif.",
          sound: true,
        },
        trigger: null,
      });
      return true;
    } catch {
      return false;
    }
  }, [locale]);

  const unlockWithBiometrics = useCallback(async (): Promise<boolean> => {
    const [hasHardware, level] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.getEnrolledLevelAsync(),
    ]);
    // No sensor or no device lock at all: the OS cannot verify anyone, so the gate cannot work.
    if (!hasHardware || level === LocalAuthentication.SecurityLevel.NONE) {
      setIsBiometricLocked(false);
      return true;
    }
    const res = await LocalAuthentication.authenticateAsync({
      promptMessage: translate(locale, "auth.biometric_unlock"),
    });
    if (res.success) {
      setIsBiometricLocked(false);
      return true;
    }
    return false;
  }, [locale]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const loggedIn = await coachApiClient.login({ email, password });
      setUser(loggedIn);
      await refreshWorkspace();
      if (notifySettings.isAuthorized) void registerCoachPushNotifications();
    },
    [refreshWorkspace, notifySettings.isAuthorized]
  );

  const signOut = useCallback(async () => {
    await coachApiClient.logout();
    await AsyncStorage.removeItem(BOOTSTRAP_CACHE_KEY);
    await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
    setUser(null);
    setBootstrap(null);
    setOutboxItems([]);
    setRejectedItems([]);
    resetChat();
    resetFeed();
  }, [resetChat]);

  const flushOfflineOutbox = useCallback(async () => {
    await coachApiClient.flushOutbox();
    await reloadQueues();
    await refreshWorkspace();
  }, [refreshWorkspace, reloadQueues]);

  const clearRejectedQueue = useCallback(async () => {
    await coachApiClient.outbox.clearRejected();
    await reloadQueues();
  }, [reloadQueues]);

  const t = useCallback(
    (key: string, params?: Record<string, string | number>) =>
      translate(locale, key, params),
    [locale]
  );

  return (
    <CoachStoreContext.Provider
      value={{
        isBooting,
        isRefreshing,
        isBiometricLocked,
        biometricEnabled,
        localRemindersEnabled,
        notifySettings,
        locale,
        isRtl: isRtlLocale(locale),
        user,
        bootstrap,
        shown,
        groupScope,
        chooseGroups,
        outboxItems,
        rejectedItems,
        t,
        setLocale,
        setBiometricEnabled,
        setLocalRemindersEnabled,
        updateNotifySettings,
        dismissNotification,
        dismissAllNotifications,
        sendTestLocalNotification,
        unlockWithBiometrics,
        signIn,
        signOut,
        refreshWorkspace,
        flushOfflineOutbox,
        clearRejectedQueue,
        chatThreads,
        isLoadingChat,
        chatLoadFailed,
        hasUnreadChat,
        loadChatThreads,
        chatPushVersion,
        onChatPush,
        markChatThreadRead,
        setChatThreadLockedLocal,
        loadYells,
        setYells,
        setMyPhoto,
      }}
    >
      {children}
    </CoachStoreContext.Provider>
  );
}

export function useCoachStore(): CoachStoreValue {
  const ctx = useContext(CoachStoreContext);
  if (!ctx) {
    throw new Error("useCoachStore must be used inside CoachStoreProvider");
  }
  return ctx;
}
