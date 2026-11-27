import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState, type AppStateStatus } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { MemberApiError, memberApiClient, type MemberClientErrorCode } from "../api/client";
import {
  memberNewsResponseSchema,
  memberProgressResponseSchema,
  type ChatThreadSummary,
  type MemberAccountProfile,
  type MemberNewsPost,
  type MemberProgressResponse,
  type MemberSwimmerSummary,
} from "../contract";
import {
  isRtlLocale,
  isSupportedLocale,
  translate,
  type SupportedLocale,
} from "../i18n/translations";
import { disableMemberPush, enableMemberPush, type MemberPushState } from "../notifications/push";

const LOCALE_STORAGE_KEY = "aqa_member_v1_locale";
const ACTIVE_SWIMMER_KEY = "aqa_member_v1_active_swimmer";
const PUSH_PREF_KEY = "aqa_member_v1_push_enabled";
const PROGRESS_CACHE_PREFIX = "aqa_member_v1_progress_";
const NEWS_CACHE_KEY = "aqa_member_v1_news";
const NEWS_SEEN_KEY = "aqa_member_v1_news_seen_at";
// Same gate as the coach app: returning to the app refreshes at most once every 2 minutes.
const FOREGROUND_REFRESH_MIN_MS = 120_000;

interface MemberStoreValue {
  isBooting: boolean;
  isRefreshing: boolean;
  locale: SupportedLocale;
  isRtl: boolean;
  account: MemberAccountProfile | null;
  activeSwimmer: MemberSwimmerSummary | null;
  /** Progress of the active swimmer: last fetched, or saved on the phone. */
  progress: MemberProgressResponse | null;
  isLoadingProgress: boolean;
  /** Why the last progress fetch failed, or null. */
  progressError: MemberClientErrorCode | null;
  /** The member's choice in Profile (default on). */
  pushEnabled: boolean;
  /** What actually happened on this phone, or null before the first attempt. */
  pushState: MemberPushState | null;
  setPushEnabled: (enabled: boolean) => Promise<void>;
  /** A progress notification arrived while the app was open. */
  onProgressPush: (swimmerId: string) => void;
  /** A notification was tapped: show that swimmer. */
  openSwimmerFromPush: (swimmerId: string) => Promise<void>;
  /** Changes when a group request answer arrives, so an open Group screen reloads. */
  groupsVersion: number;
  onGroupPush: (swimmerId: string) => void;
  /** AQA news for this family: last fetched, or saved on the phone. */
  news: MemberNewsPost[] | null;
  isLoadingNews: boolean;
  newsError: MemberClientErrorCode | null;
  /** A post newer than the last one seen on this phone exists (tab dot). */
  hasUnreadNews: boolean;
  /** Fetches the feed; without `force`, skips if it was fetched in the last 2 minutes. */
  loadNews: (force?: boolean) => Promise<void>;
  markNewsSeen: () => void;
  /** Conversations this family can use (memory only: chat is not kept on the phone). */
  chatThreads: ChatThreadSummary[] | null;
  isLoadingChat: boolean;
  chatError: MemberClientErrorCode | null;
  /** A conversation has a message not read yet (Messages tab dot). */
  hasUnreadChat: boolean;
  /** Fetches the list; without `force`, skips if it was fetched in the last 2 minutes. */
  loadChatThreads: (force?: boolean) => Promise<void>;
  /** Per thread id, changes when a chat push for it arrives, so an open conversation fetches. */
  chatPushVersion: Record<string, number>;
  onChatPush: (threadId: string) => void;
  /** An open conversation was read up to now. */
  markChatThreadRead: (threadId: string) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
  setLocale: (next: SupportedLocale) => Promise<void>;
  signIn: (phone: string, code: string) => Promise<void>;
  linkSwimmer: (code: string) => Promise<MemberSwimmerSummary | null>;
  setActiveSwimmer: (swimmerId: string) => Promise<void>;
  refreshAccount: () => Promise<void>;
  /** Pull-to-refresh: account and the active swimmer's progress. */
  refreshAll: () => Promise<void>;
  signOut: () => Promise<void>;
}

const MemberStoreContext = createContext<MemberStoreValue | null>(null);

function pickActive(
  account: MemberAccountProfile | null,
  preferredId: string | null
): MemberSwimmerSummary | null {
  if (!account || account.swimmers.length === 0) return null;
  return account.swimmers.find((s) => s.id === preferredId) ?? account.swimmers[0];
}

async function readCachedProgress(swimmerId: string): Promise<MemberProgressResponse | null> {
  try {
    const raw = await AsyncStorage.getItem(`${PROGRESS_CACHE_PREFIX}${swimmerId}`);
    if (!raw) return null;
    const parsed = memberProgressResponseSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

async function clearCachedProgress(swimmerIds: string[]): Promise<void> {
  if (swimmerIds.length === 0) return;
  await AsyncStorage.multiRemove(swimmerIds.map((id) => `${PROGRESS_CACHE_PREFIX}${id}`)).catch(
    () => undefined
  );
}

/**
 * App-wide state: language, the signed-in phone account, which swimmer is shown and its progress.
 * Network calls happen on start, on sign-in actions, on swimmer switch, on pull-to-refresh and when
 * the app returns to the foreground (at most every 2 minutes). No timers, no polling.
 */
export function MemberStoreProvider({ children }: { children: React.ReactNode }) {
  const [isBooting, setIsBooting] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [locale, setLocaleState] = useState<SupportedLocale>("fr");
  const [account, setAccount] = useState<MemberAccountProfile | null>(null);
  const [activeSwimmerId, setActiveSwimmerId] = useState<string | null>(null);
  const [progressById, setProgressById] = useState<Record<string, MemberProgressResponse>>({});
  const [loadingProgressId, setLoadingProgressId] = useState<string | null>(null);
  const [progressError, setProgressError] = useState<MemberClientErrorCode | null>(null);
  const [pushEnabled, setPushEnabledState] = useState(true);
  const [pushState, setPushState] = useState<MemberPushState | null>(null);
  const [groupsVersion, setGroupsVersion] = useState(0);
  const [news, setNews] = useState<MemberNewsPost[] | null>(null);
  const [isLoadingNews, setIsLoadingNews] = useState(false);
  const [newsError, setNewsError] = useState<MemberClientErrorCode | null>(null);
  const [newsLatestAt, setNewsLatestAt] = useState<string | null>(null);
  const [newsSeenAt, setNewsSeenAt] = useState<string | null>(null);
  const newsFetchedAtRef = useRef(0);
  const newsInFlightRef = useRef(false);
  const [chatThreads, setChatThreads] = useState<ChatThreadSummary[] | null>(null);
  const [isLoadingChat, setIsLoadingChat] = useState(false);
  const [chatError, setChatError] = useState<MemberClientErrorCode | null>(null);
  const [chatUnreadFromMe, setChatUnreadFromMe] = useState(false);
  const [chatPushVersion, setChatPushVersion] = useState<Record<string, number>>({});
  const chatFetchedAtRef = useRef(0);
  const chatInFlightRef = useRef(false);

  const refreshingRef = useRef(false);
  const pushEnabledRef = useRef(true);
  const pushStateRef = useRef<MemberPushState | null>(null);
  const localeRef = useRef<SupportedLocale>("fr");
  const progressInFlightRef = useRef(new Set<string>());
  const activeIdRef = useRef<string | null>(null);
  const accountRef = useRef<MemberAccountProfile | null>(null);
  const lastRefreshAtRef = useRef(0);

  const activeSwimmer = useMemo(() => pickActive(account, activeSwimmerId), [account, activeSwimmerId]);

  useEffect(() => {
    activeIdRef.current = activeSwimmer?.id ?? null;
  }, [activeSwimmer]);
  useEffect(() => {
    accountRef.current = account;
  }, [account]);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  const applyPushState = useCallback((next: MemberPushState) => {
    pushStateRef.current = next;
    setPushState(next);
  }, []);

  /** Registers this phone if the member wants notifications. Prompts only when asked to. */
  const syncPush = useCallback(
    async (askPermission: boolean) => {
      if (!pushEnabledRef.current) {
        applyPushState("off");
        return;
      }
      applyPushState(await enableMemberPush(localeRef.current, { askPermission }));
    },
    [applyPushState]
  );

  const resetSignedOut = useCallback(() => {
    void clearCachedProgress((accountRef.current?.swimmers ?? []).map((s) => s.id));
    void AsyncStorage.removeItem(NEWS_CACHE_KEY).catch(() => undefined);
    setAccount(null);
    setActiveSwimmerId(null);
    setProgressById({});
    setProgressError(null);
    setNews(null);
    setNewsError(null);
    setNewsLatestAt(null);
    newsFetchedAtRef.current = 0;
    setChatThreads(null);
    setChatError(null);
    setChatUnreadFromMe(false);
    setChatPushVersion({});
    chatFetchedAtRef.current = 0;
  }, []);

  const loadChatThreads = useCallback(async (force = false) => {
    if (chatInFlightRef.current) return;
    if (!force && Date.now() - chatFetchedAtRef.current < FOREGROUND_REFRESH_MIN_MS) return;
    chatInFlightRef.current = true;
    setIsLoadingChat(true);
    try {
      const threads = await memberApiClient.getChatThreads();
      chatFetchedAtRef.current = Date.now();
      setChatThreads(threads);
      setChatError(null);
      setChatUnreadFromMe(threads.some((t) => t.unread));
    } catch (err) {
      setChatError(err instanceof MemberApiError ? err.code : "SERVER_ERROR");
    } finally {
      chatInFlightRef.current = false;
      setIsLoadingChat(false);
    }
  }, []);

  // A chat push: the open conversation fetches (its counter changes) and the list is refreshed.
  const onChatPush = useCallback(
    (threadId: string) => {
      setChatPushVersion((prev) => ({ ...prev, [threadId]: (prev[threadId] ?? 0) + 1 }));
      setChatUnreadFromMe(true);
      void loadChatThreads(true);
    },
    [loadChatThreads]
  );

  const markChatThreadRead = useCallback((threadId: string) => {
    setChatThreads((prev) => {
      if (!prev) return prev;
      const next = prev.map((t) => (t.threadId === threadId ? { ...t, unread: false } : t));
      setChatUnreadFromMe(next.some((t) => t.unread));
      return next;
    });
  }, []);

  const loadNews = useCallback(async (force = false) => {
    if (newsInFlightRef.current) return;
    if (!force && Date.now() - newsFetchedAtRef.current < FOREGROUND_REFRESH_MIN_MS) return;
    newsInFlightRef.current = true;
    setIsLoadingNews(true);
    try {
      const posts = await memberApiClient.getNews();
      newsFetchedAtRef.current = Date.now();
      setNews(posts);
      setNewsError(null);
      const newest = posts.reduce<string | null>(
        (max, p) => (!max || p.publishedAt > max ? p.publishedAt : max),
        null
      );
      if (newest) setNewsLatestAt((prev) => (!prev || newest > prev ? newest : prev));
      await AsyncStorage.setItem(NEWS_CACHE_KEY, JSON.stringify({ posts })).catch(() => undefined);
    } catch (err) {
      setNewsError(err instanceof MemberApiError ? err.code : "SERVER_ERROR");
    } finally {
      newsInFlightRef.current = false;
      setIsLoadingNews(false);
    }
  }, []);

  const refreshAccount = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setIsRefreshing(true);
    try {
      const me = await memberApiClient.getMe();
      setAccount(me.account);
      setNewsLatestAt(me.newsLatestAt);
      setChatUnreadFromMe(me.chatUnread);
    } catch {
      // Keep the cached account offline; a refused session is handled by onUnauthorized.
    } finally {
      refreshingRef.current = false;
      setIsRefreshing(false);
    }
  }, []);

  const loadProgress = useCallback(
    async (swimmerId: string) => {
      if (progressInFlightRef.current.has(swimmerId)) return;
      progressInFlightRef.current.add(swimmerId);
      setLoadingProgressId(swimmerId);
      try {
        const fresh = await memberApiClient.getProgress(swimmerId);
        setProgressById((prev) => ({ ...prev, [swimmerId]: fresh }));
        if (activeIdRef.current === swimmerId) setProgressError(null);
        await AsyncStorage.setItem(`${PROGRESS_CACHE_PREFIX}${swimmerId}`, JSON.stringify(fresh)).catch(
          () => undefined
        );
      } catch (err) {
        const code = err instanceof MemberApiError ? err.code : "SERVER_ERROR";
        if (activeIdRef.current === swimmerId) setProgressError(code);
        // Staff removed this swimmer from the account: reload the list of swimmers.
        if (code === "NOT_FOUND") {
          await clearCachedProgress([swimmerId]);
          void refreshAccount();
        }
      } finally {
        progressInFlightRef.current.delete(swimmerId);
        setLoadingProgressId((current) => (current === swimmerId ? null : current));
      }
    },
    [refreshAccount]
  );

  // Boot: language, saved account and saved active swimmer.
  useEffect(() => {
    memberApiClient.onUnauthorized = resetSignedOut;

    let cancelled = false;
    (async () => {
      try {
        const [savedLocale, savedActive, savedPush, savedNewsSeen, savedNews, storedProfile] =
          await Promise.all([
            AsyncStorage.getItem(LOCALE_STORAGE_KEY).catch(() => null),
            AsyncStorage.getItem(ACTIVE_SWIMMER_KEY).catch(() => null),
            AsyncStorage.getItem(PUSH_PREF_KEY).catch(() => null),
            AsyncStorage.getItem(NEWS_SEEN_KEY).catch(() => null),
            AsyncStorage.getItem(NEWS_CACHE_KEY).catch(() => null),
            memberApiClient.getStoredProfile(),
          ]);
        if (cancelled) return;
        setNewsSeenAt(savedNewsSeen);
        if (storedProfile && savedNews) {
          try {
            const parsed = memberNewsResponseSchema.safeParse(JSON.parse(savedNews));
            if (parsed.success) setNews(parsed.data.posts);
          } catch {
            // Ignore a corrupt cache.
          }
        }
        if (isSupportedLocale(savedLocale)) {
          setLocaleState(savedLocale);
          localeRef.current = savedLocale;
        }
        setActiveSwimmerId(savedActive);
        pushEnabledRef.current = savedPush !== "false";
        setPushEnabledState(savedPush !== "false");
        if (storedProfile) {
          setAccount(storedProfile);
          lastRefreshAtRef.current = Date.now();
          void refreshAccount();
          // Tokens can change: refresh it silently, without a permission prompt.
          void syncPush(false);
        }
      } finally {
        if (!cancelled) setIsBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshAccount, resetSignedOut, syncPush]);

  // Swimmer shown changed: show what the phone has saved at once, then fetch.
  const activeId = activeSwimmer?.id ?? null;
  useEffect(() => {
    if (!activeId) return;
    setProgressError(null);
    let cancelled = false;
    (async () => {
      const cached = await readCachedProgress(activeId);
      if (cancelled) return;
      if (cached) {
        setProgressById((prev) => (prev[activeId] ? prev : { ...prev, [activeId]: cached }));
      }
      await loadProgress(activeId);
    })();
    return () => {
      cancelled = true;
    };
  }, [activeId, loadProgress]);

  // Back in the foreground after 2 minutes or more: refresh once. Event-driven, not a timer.
  useEffect(() => {
    if (!account) return;
    const onChange = (next: AppStateStatus) => {
      if (next !== "active") return;
      if (Date.now() - lastRefreshAtRef.current < FOREGROUND_REFRESH_MIN_MS) return;
      lastRefreshAtRef.current = Date.now();
      void refreshAccount();
      if (activeIdRef.current) void loadProgress(activeIdRef.current);
    };
    const sub = AppState.addEventListener("change", onChange);
    return () => sub.remove();
  }, [account, refreshAccount, loadProgress]);

  const refreshAll = useCallback(async () => {
    lastRefreshAtRef.current = Date.now();
    await Promise.all([
      refreshAccount(),
      activeIdRef.current ? loadProgress(activeIdRef.current) : Promise.resolve(),
    ]);
  }, [refreshAccount, loadProgress]);

  const setLocale = useCallback(
    async (next: SupportedLocale) => {
      setLocaleState(next);
      localeRef.current = next;
      try {
        await AsyncStorage.setItem(LOCALE_STORAGE_KEY, next);
      } catch {
        // The choice still applies for this run.
      }
      // Notifications are written on the server: tell it the new language.
      if (accountRef.current && pushStateRef.current === "on") void syncPush(false);
    },
    [syncPush]
  );

  const setPushEnabled = useCallback(
    async (enabled: boolean) => {
      pushEnabledRef.current = enabled;
      setPushEnabledState(enabled);
      await AsyncStorage.setItem(PUSH_PREF_KEY, enabled ? "true" : "false").catch(() => undefined);
      if (enabled) {
        await syncPush(true);
      } else {
        await disableMemberPush();
        applyPushState("off");
      }
    },
    [syncPush, applyPushState]
  );

  const onProgressPush = useCallback(
    (swimmerId: string) => {
      if (accountRef.current?.swimmers.some((s) => s.id === swimmerId)) void loadProgress(swimmerId);
    },
    [loadProgress]
  );

  const markNewsSeen = useCallback(() => {
    const newest = newsLatestAt;
    if (!newest) return;
    setNewsSeenAt((prev) => {
      if (prev && prev >= newest) return prev;
      void AsyncStorage.setItem(NEWS_SEEN_KEY, newest).catch(() => undefined);
      return newest;
    });
  }, [newsLatestAt]);

  // An approved request changes the swimmer's groups, which Progression also shows.
  const onGroupPush = useCallback(
    (swimmerId: string) => {
      if (!accountRef.current?.swimmers.some((s) => s.id === swimmerId)) return;
      setGroupsVersion((v) => v + 1);
      void loadProgress(swimmerId);
    },
    [loadProgress]
  );

  const setActiveSwimmer = useCallback(async (swimmerId: string) => {
    setActiveSwimmerId(swimmerId);
    try {
      await AsyncStorage.setItem(ACTIVE_SWIMMER_KEY, swimmerId);
    } catch {
      // The choice still applies for this run.
    }
  }, []);

  const openSwimmerFromPush = useCallback(
    async (swimmerId: string) => {
      if (accountRef.current?.swimmers.some((s) => s.id === swimmerId)) await setActiveSwimmer(swimmerId);
    },
    [setActiveSwimmer]
  );

  // After a code is used, the app opens on the swimmer that code was for, then asks once for
  // notification permission.
  const signIn = useCallback(
    async (phone: string, code: string) => {
      const result = await memberApiClient.redeem(phone, code);
      lastRefreshAtRef.current = Date.now();
      accountRef.current = result.account;
      setAccount(result.account);
      await setActiveSwimmer(result.linkedSwimmerId);
      void syncPush(true);
    },
    [setActiveSwimmer, syncPush]
  );

  const linkSwimmer = useCallback(
    async (code: string) => {
      const result = await memberApiClient.linkSwimmer(code);
      setAccount(result.account);
      await setActiveSwimmer(result.linkedSwimmerId);
      return result.account.swimmers.find((s) => s.id === result.linkedSwimmerId) ?? null;
    },
    [setActiveSwimmer]
  );

  // Signing out removes the swimmers' data saved on this phone.
  const signOut = useCallback(async () => {
    // Ending the device session on the server also stops its notifications.
    await memberApiClient.logout();
    await AsyncStorage.removeItem(ACTIVE_SWIMMER_KEY).catch(() => undefined);
    resetSignedOut();
    pushStateRef.current = null;
    setPushState(null);
  }, [resetSignedOut]);

  const t = useCallback(
    (key: string, params?: Record<string, string | number>) => translate(locale, key, params),
    [locale]
  );

  const progress = activeId ? progressById[activeId] ?? null : null;
  const hasUnreadNews = Boolean(newsLatestAt && (!newsSeenAt || newsLatestAt > newsSeenAt));
  const isLoadingProgress = activeId !== null && loadingProgressId === activeId;

  const value = useMemo<MemberStoreValue>(
    () => ({
      isBooting,
      isRefreshing,
      locale,
      isRtl: isRtlLocale(locale),
      account,
      activeSwimmer,
      progress,
      isLoadingProgress,
      progressError,
      pushEnabled,
      pushState,
      setPushEnabled,
      onProgressPush,
      openSwimmerFromPush,
      groupsVersion,
      onGroupPush,
      news,
      isLoadingNews,
      newsError,
      hasUnreadNews,
      loadNews,
      markNewsSeen,
      chatThreads,
      isLoadingChat,
      chatError,
      hasUnreadChat: chatUnreadFromMe,
      loadChatThreads,
      chatPushVersion,
      onChatPush,
      markChatThreadRead,
      t,
      setLocale,
      signIn,
      linkSwimmer,
      setActiveSwimmer,
      refreshAccount,
      refreshAll,
      signOut,
    }),
    [
      chatThreads,
      isLoadingChat,
      chatError,
      chatUnreadFromMe,
      loadChatThreads,
      chatPushVersion,
      onChatPush,
      markChatThreadRead,
      groupsVersion,
      onGroupPush,
      news,
      isLoadingNews,
      newsError,
      hasUnreadNews,
      loadNews,
      markNewsSeen,
      isBooting,
      isRefreshing,
      locale,
      account,
      activeSwimmer,
      progress,
      isLoadingProgress,
      progressError,
      pushEnabled,
      pushState,
      setPushEnabled,
      onProgressPush,
      openSwimmerFromPush,
      t,
      setLocale,
      signIn,
      linkSwimmer,
      setActiveSwimmer,
      refreshAccount,
      refreshAll,
      signOut,
    ]
  );

  return <MemberStoreContext.Provider value={value}>{children}</MemberStoreContext.Provider>;
}

export function useMemberStore(): MemberStoreValue {
  const ctx = useContext(MemberStoreContext);
  if (!ctx) {
    throw new Error("useMemberStore must be used inside MemberStoreProvider");
  }
  return ctx;
}
