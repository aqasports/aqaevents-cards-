import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import {
  coachLoginRequestSchema,
  submitAttendanceRequestSchema,
  submitReviewRequestSchema,
  replacementRespondSchema,
  coachPushTokenRequestSchema,
  normalizeBootstrapPayload,
  normalizeCoachUser,
  chatLockRequestSchema,
  chatLockResponseSchema,
  chatMessagesResponseSchema,
  chatOpenResponseSchema,
  chatReportRequestSchema,
  chatSendRequestSchema,
  chatSendResponseSchema,
  chatThreadsResponseSchema,
  coachChatOpenRequestSchema,
  type CanonicalMutationType,
  type ChatMessage,
  type ChatMessagesResponse,
  type ChatSendRequest,
  type ChatThreadSummary,
  type CoachChatOpenRequest,
  type CoachBootstrapPayload,
  type CoachLoginRequest,
  type CoachUserProfile,
  type SubmitAttendanceRequest,
  type SubmitReviewRequest,
} from "../contract";
import {
  coachPhotoRequestSchema,
  coachPhotoResponseSchema,
  feedPostResponseSchema,
  feedPublishRequestSchema,
  mediaSignResponseSchema,
  yellRequestSchema,
  yellSchema,
  yellsResponseSchema,
  type FeedPost,
  type MediaSignRequest,
  type MediaSignResponse,
  type UploadedMedia,
  type Yell,
  type YellAudience,
  type YellsResponse,
} from "../contract/feed-contract";
import { CoachOfflineOutbox, createMutationId } from "../sync/outbox";

// Build-time override (EXPO_PUBLIC_ERP_BASE_URL via eas.json) > app.json extra.apiBaseUrl > production.
const DEFAULT_ERP_BASE_URL =
  process.env.EXPO_PUBLIC_ERP_BASE_URL ||
  (Constants.expoConfig?.extra?.apiBaseUrl as string | undefined) ||
  "https://delightful-torte-bcca6a.netlify.app";
const KEY_ACCESS_TOKEN = "aqa_coach_v2_access_token";
const KEY_REFRESH_TOKEN = "aqa_coach_v2_refresh_token";
const KEY_USER_PROFILE = "aqa_coach_v2_user_profile";
// 30 s: production responses were measured at 10-24 s while the database connection is slow.
// At 20 s the app abandoned requests the server was still completing (HTTP 499 in Netlify logs).
// Lower this again once the database latency is fixed.
const REQUEST_TIMEOUT_MS = 30_000;
const RETRY_WINDOW_MS = 10 * 60_000;

export class CoachApiError extends Error {
  readonly status: number | null;
  readonly isNetworkError: boolean;

  /** Server refusal code, when it sends one. */
  readonly code?: string;

  constructor(message: string, status: number | null, isNetworkError: boolean, code?: string) {
    super(message);
    this.code = code;
    this.status = status;
    this.isNetworkError = isNetworkError;
  }
}

/** What to tell the coach: the server's own reason, or that there is no network. */
export function errorText(err: unknown, t: (key: string) => string): string {
  if (err instanceof CoachApiError && err.isNetworkError) return t("messages.offline");
  return err instanceof Error && err.message ? err.message : t("common.error");
}

export class CoachApiClient {
  private readonly baseUrl: string;
  private memoryAccessToken: string | null = null;
  private memoryRefreshToken: string | null = null;
  private refreshPromise: Promise<string | null> | null = null;
  readonly outbox = new CoachOfflineOutbox();
  private readonly unconfirmed = new Map<string, { content: string; id: string; at: number }>();
  onUnauthorized?: () => void;

  constructor(baseUrl?: string) {
    this.baseUrl = (baseUrl || DEFAULT_ERP_BASE_URL).replace(/\/+$/, "");
  }

  async getStoredUser(): Promise<CoachUserProfile | null> {
    try {
      const token = await SecureStore.getItemAsync(KEY_ACCESS_TOKEN);
      const userJson = await SecureStore.getItemAsync(KEY_USER_PROFILE);
      if (!token || !userJson) return null;
      this.memoryAccessToken = token;
      this.memoryRefreshToken = await SecureStore.getItemAsync(KEY_REFRESH_TOKEN);
      const parsed = JSON.parse(userJson) as Record<string, unknown>;
      return normalizeCoachUser(parsed);
    } catch {
      return null;
    }
  }

  async saveSession(
    accessToken: string,
    refreshToken: string,
    user: CoachUserProfile
  ): Promise<void> {
    this.memoryAccessToken = accessToken;
    this.memoryRefreshToken = refreshToken;
    await SecureStore.setItemAsync(KEY_ACCESS_TOKEN, accessToken);
    await SecureStore.setItemAsync(KEY_REFRESH_TOKEN, refreshToken);
    await SecureStore.setItemAsync(KEY_USER_PROFILE, JSON.stringify(user));
  }

  async clearSession(): Promise<void> {
    this.memoryAccessToken = null;
    this.memoryRefreshToken = null;
    await SecureStore.deleteItemAsync(KEY_ACCESS_TOKEN);
    await SecureStore.deleteItemAsync(KEY_REFRESH_TOKEN);
    await SecureStore.deleteItemAsync(KEY_USER_PROFILE);
  }

  private async getAccessToken(): Promise<string | null> {
    if (this.memoryAccessToken) return this.memoryAccessToken;
    this.memoryAccessToken = await SecureStore.getItemAsync(KEY_ACCESS_TOKEN);
    return this.memoryAccessToken;
  }

  // Single fetch with a one-shot abort timer (cleared in finally, not a polling loop).
  // Any transport failure or timeout becomes a network error so callers can queue offline.
  private async send(path: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      return await fetch(`${this.baseUrl}${path}`, { ...init, signal: controller.signal });
    } catch (err) {
      throw new CoachApiError(
        err instanceof Error ? err.message : "Network connection failed",
        null,
        true
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async refreshAccessToken(): Promise<string | null> {
    if (this.refreshPromise) return this.refreshPromise;

    this.refreshPromise = (async () => {
      try {
        const refreshToken =
          this.memoryRefreshToken || (await SecureStore.getItemAsync(KEY_REFRESH_TOKEN));
        if (!refreshToken) {
          await this.clearSession();
          this.onUnauthorized?.();
          return null;
        }

        const res = await this.send("/api/coach/auth/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ refreshToken }),
        });

        if (!res.ok) {
          // Only a rejected refresh token ends the session; 5xx keeps the coach signed in.
          if (res.status === 400 || res.status === 401 || res.status === 403) {
            await this.clearSession();
            this.onUnauthorized?.();
          }
          return null;
        }

        const data = (await res.json()) as {
          token?: string;
          accessToken?: string;
          refreshToken?: string;
        };
        const nextAccess = data.accessToken || data.token || null;
        const nextRefresh = data.refreshToken || refreshToken;

        if (!nextAccess) {
          await this.clearSession();
          this.onUnauthorized?.();
          return null;
        }

        this.memoryAccessToken = nextAccess;
        this.memoryRefreshToken = nextRefresh;
        await SecureStore.setItemAsync(KEY_ACCESS_TOKEN, nextAccess);
        await SecureStore.setItemAsync(KEY_REFRESH_TOKEN, nextRefresh);
        return nextAccess;
      } catch {
        return null;
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  async request<T>(
    path: string,
    options: { method?: "GET" | "POST" | "PUT"; body?: unknown; skipAuth?: boolean } = {}
  ): Promise<T> {
    const method = options.method || "GET";
    const headers: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": "application/json",
    };

    if (!options.skipAuth) {
      const token = await this.getAccessToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }

    const body = options.body !== undefined ? JSON.stringify(options.body) : undefined;
    let res = await this.send(path, { method, headers, body });

    if (res.status === 401 && !options.skipAuth) {
      const refreshed = await this.refreshAccessToken();
      if (refreshed) {
        headers.Authorization = `Bearer ${refreshed}`;
        res = await this.send(path, { method, headers, body });
      }
    }

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const message =
        typeof (json as { error?: unknown }).error === "string"
          ? (json as { error: string }).error
          : `HTTP ${res.status}`;
      const code = (json as { code?: unknown }).code;
      throw new CoachApiError(message, res.status, false, typeof code === "string" ? code : undefined);
    }

    return json as T;
  }

  async login(input: CoachLoginRequest): Promise<CoachUserProfile> {
    const validated = coachLoginRequestSchema.parse({
      ...input,
      email: input.email.trim().toLowerCase(),
    });
    const data = await this.request<{
      token?: string;
      accessToken?: string;
      refreshToken: string;
      coach: CoachUserProfile;
    }>("/api/coach/auth/login", {
      method: "POST",
      body: validated,
      skipAuth: true,
    });

    const accessToken = data.accessToken || data.token || "";
    const normalizedCoach = normalizeCoachUser(
      (data.coach as unknown as Record<string, unknown>) || {}
    );
    await this.saveSession(accessToken, data.refreshToken, normalizedCoach);
    return normalizedCoach;
  }

  /** Reads the profile only: loading the tokens here could put back one that a refresh just replaced. */
  private async currentCoachId(): Promise<string | undefined> {
    try {
      const raw = await SecureStore.getItemAsync(KEY_USER_PROFILE);
      return raw ? normalizeCoachUser(JSON.parse(raw) as Record<string, unknown>).id : undefined;
    } catch {
      return undefined;
    }
  }

  async logout(): Promise<void> {
    const ownerId = await this.currentCoachId();
    try {
      await this.flushOutbox();
      const refreshToken =
        this.memoryRefreshToken || (await SecureStore.getItemAsync(KEY_REFRESH_TOKEN));
      await this.request("/api/coach/auth/logout", {
        method: "POST",
        body: { refreshToken },
      });
    } catch {
      // Ignore network errors during logout after attempting outbox flush
    } finally {
      await this.outbox.clearAllOnLogout(ownerId);
      await this.clearSession();
    }
  }

  async registerPushToken(pushToken: string | null, platform?: "android" | "ios"): Promise<void> {
    const validated = coachPushTokenRequestSchema.parse({ pushToken, platform });
    await this.request("/api/coach/push-token", {
      method: "POST",
      body: validated,
    });
  }

  async getBootstrap(): Promise<CoachBootstrapPayload> {
    const raw = await this.request<Record<string, unknown>>("/api/coach/bootstrap?v=2");
    return normalizeBootstrapPayload(raw);
  }

  async getGroupDetail(groupId: string): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(`/api/coach/groups/${groupId}`);
  }

  async getSessionDetail(sessionId: string): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(`/api/coach/sessions/${sessionId}`);
  }

  async getMemberProfile(memberId: string): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(`/api/coach/members/${memberId}`);
  }

  // ---------------------------------------------------------------------------
  // Messages: fetched when a chat push arrives, on pull-to-refresh, or on return
  // to the app (2-minute gate). No polling.
  // ---------------------------------------------------------------------------

  async getChatThreads(): Promise<ChatThreadSummary[]> {
    const parsed = chatThreadsResponseSchema.safeParse(await this.request("/api/coach/chat/threads?v=2"));
    if (!parsed.success) throw new CoachApiError("Invalid server response", 200, false);
    return parsed.data.threads;
  }

  /** Thread id of a group, a family, another coach or the room of all coaches; created the first time. */
  async openChatThread(input: CoachChatOpenRequest): Promise<string> {
    const body = coachChatOpenRequestSchema.parse(input);
    const raw = await this.request("/api/coach/chat/threads/open", { method: "POST", body });
    const parsed = chatOpenResponseSchema.safeParse(raw);
    if (!parsed.success) throw new CoachApiError("Invalid server response", 200, false);
    return parsed.data.threadId;
  }

  /** Latest messages, or only the ones after `after` (date of the newest message shown). */
  async getChatMessages(threadId: string, after?: string): Promise<ChatMessagesResponse> {
    const query = after ? `?after=${encodeURIComponent(after)}` : "";
    const raw = await this.request(`/api/coach/chat/threads/${encodeURIComponent(threadId)}/messages${query}`);
    const parsed = chatMessagesResponseSchema.safeParse(raw);
    if (!parsed.success) throw new CoachApiError("Invalid server response", 200, false);
    return parsed.data;
  }

  /** Same clientMutationId on a retry: the server stores the message once. */
  async sendChatMessage(threadId: string, input: ChatSendRequest): Promise<ChatMessage> {
    const body = chatSendRequestSchema.parse(input);
    const raw = await this.request(`/api/coach/chat/threads/${encodeURIComponent(threadId)}/messages`, {
      method: "POST",
      body,
    });
    const parsed = chatSendResponseSchema.safeParse(raw);
    if (!parsed.success) throw new CoachApiError("Invalid server response", 200, false);
    return parsed.data.message;
  }

  /** Team threads only: families can read but not write while it is locked. */
  async setChatThreadLocked(threadId: string, locked: boolean): Promise<boolean> {
    const body = chatLockRequestSchema.parse({ locked });
    const raw = await this.request(`/api/coach/chat/threads/${encodeURIComponent(threadId)}/lock`, {
      method: "POST",
      body,
    });
    const parsed = chatLockResponseSchema.safeParse(raw);
    if (!parsed.success) throw new CoachApiError("Invalid server response", 200, false);
    return parsed.data.isLocked;
  }

  async reportChatMessage(messageId: string, reason?: string): Promise<void> {
    const body = chatReportRequestSchema.parse(reason ? { reason } : {});
    await this.request(`/api/coach/chat/messages/${encodeURIComponent(messageId)}/report`, {
      method: "POST",
      body,
    });
  }

  // AQA feed, photo and YELL ------------------------------------------------------------------------
  // Reading, likes and comments are in src/social/store.ts, shared with the members app.

  /** Permission to send one file straight to the media host. */
  async signUpload(input: MediaSignRequest): Promise<MediaSignResponse> {
    return mediaSignResponseSchema.parse(await this.request("/api/coach/media/sign", { method: "POST", body: input }));
  }

  /** Publishes at once. Pressing Publish again after a lost answer sends the same id: one post only. */
  async publishPost(input: { text: string; media: UploadedMedia[] }): Promise<FeedPost> {
    const path = "/api/coach/feed";
    const body = feedPublishRequestSchema.parse({ ...input, id: this.mutationId(path, "post", input) });
    const raw = await this.request(path, { method: "POST", body });
    this.unconfirmed.delete(path);
    return feedPostResponseSchema.parse(raw).post;
  }

  /** The coach's own photo; null takes it away. Answers its address. */
  async setPhoto(photo: UploadedMedia | null): Promise<string | null> {
    const body = coachPhotoRequestSchema.parse({ photo });
    return coachPhotoResponseSchema.parse(await this.request("/api/coach/photo", { method: "POST", body })).photoUrl;
  }

  async getYells(): Promise<YellsResponse> {
    return yellsResponseSchema.parse(await this.request("/api/coach/yells"));
  }

  async sendYell(input: { audience: YellAudience; body: string }): Promise<Yell> {
    const path = "/api/coach/yells";
    const body = yellRequestSchema.parse({ ...input, id: this.mutationId(path, "yell", input) });
    const raw = await this.request<{ yell?: unknown }>(path, { method: "POST", body });
    this.unconfirmed.delete(path);
    return yellSchema.parse(raw.yell);
  }

  async removeYell(id: string): Promise<void> {
    await this.request(`/api/coach/yells/${encodeURIComponent(id)}/remove`, { method: "POST", body: {} });
  }

  /** Keeps the profile saved on the phone in step, without touching the tokens. */
  async saveProfile(user: CoachUserProfile): Promise<void> {
    await SecureStore.setItemAsync(KEY_USER_PROFILE, JSON.stringify(user));
  }

  /**
   * Submits session attendance. Only true network errors queue to the offline outbox;
   * server validation or permission errors (400/403) are thrown immediately so the coach sees them.
   */
  async submitAttendance(
    sessionId: string,
    input: SubmitAttendanceRequest
  ): Promise<{ mode: "online" | "offline"; honorRefused: boolean }> {
    const path = `/api/coach/sessions/${sessionId}/attendance`;
    const id = this.mutationId(path, `att-${sessionId}`, input);
    const payload = submitAttendanceRequestSchema.parse({ ...input, clientMutationId: id });
    const { mode, response } = await this.sendOrQueue("ATTENDANCE_BATCH", "PUT", path, id, payload);
    return { mode, honorRefused: Boolean(response?.honorRefusedReason) };
  }

  /**
   * Submits a swimmer technical review / bilan. Network failures queue to the outbox;
   * server refusals (e.g. locked honor badge) surface immediately.
   */
  async submitReview(
    memberId: string,
    input: SubmitReviewRequest
  ): Promise<{ mode: "online" | "offline" }> {
    const path = `/api/coach/members/${memberId}/reviews`;
    const id = this.mutationId(path, `rev-${memberId}`, input);
    const payload = submitReviewRequestSchema.parse({ ...input, memberId, clientMutationId: id });
    const { mode } = await this.sendOrQueue("TECH_REVIEW", "POST", path, id, payload);
    return { mode };
  }

  /**
   * Pressing Save again after a server error sends the same id, so that a save the server had in fact
   * stored is not counted twice. A changed form, or a later one, gets a new id.
   */
  private mutationId(path: string, prefix: string, input: { clientMutationId?: string | null } | object): string {
    if ("clientMutationId" in input && input.clientMutationId) return input.clientMutationId;
    const content = JSON.stringify(input);
    const last = this.unconfirmed.get(path);
    const isRetry = last?.content === content && Date.now() - last.at < RETRY_WINDOW_MS;
    const id = isRetry ? last.id : createMutationId(prefix);
    this.unconfirmed.set(path, { content, id, at: Date.now() });
    return id;
  }

  private async sendOrQueue(
    type: CanonicalMutationType,
    method: "PUT" | "POST",
    path: string,
    id: string,
    payload: Record<string, unknown>
  ): Promise<{ mode: "online" | "offline"; response?: Record<string, unknown> }> {
    const ownerId = await this.currentCoachId();
    // An older save still waiting must reach the server first, or it would overwrite this one later.
    if (await this.outbox.hasPending(path, ownerId)) await this.flushOutbox();
    if (!(await this.outbox.hasPending(path, ownerId))) {
      try {
        const response = await this.request<Record<string, unknown>>(path, { method, body: payload });
        this.unconfirmed.delete(path);
        return { mode: "online", response };
      } catch (err) {
        if (!(err instanceof CoachApiError && err.isNetworkError)) throw err;
      }
    }
    await this.outbox.enqueue({
      ownerId,
      id,
      type,
      method,
      path,
      payload,
      createdAt: new Date().toISOString(),
    });
    this.unconfirmed.delete(path);
    return { mode: "offline" };
  }

  async respondReplacement(
    replacementId: string,
    accept: boolean,
    declineReason?: string
  ): Promise<void> {
    const body = replacementRespondSchema.parse({
      accept,
      ...(declineReason ? { declineReason } : {}),
    });
    await this.request(`/api/coach/replacements/${replacementId}/respond`, {
      method: "POST",
      body,
    });
  }

  async declareAbsence(input: {
    startsAt?: string;
    endsAt?: string;
    startDate?: string;
    endDate?: string;
    reason: string;
    details?: string;
    notes?: string;
    substituteCoachId?: string;
  }): Promise<Record<string, unknown>> {
    const startDate = input.startDate || input.startsAt || "";
    const endDate = input.endDate || input.endsAt || startDate;
    const notes = input.notes || input.details || "";
    return this.request<Record<string, unknown>>("/api/coach/absences", {
      method: "POST",
      body: {
        startDate,
        endDate,
        startsAt: startDate,
        endsAt: endDate,
        reason: input.reason,
        notes,
        details: notes,
        ...(input.substituteCoachId ? { substituteCoachId: input.substituteCoachId } : {}),
      },
    });
  }

  async flushOutbox(): Promise<{ accepted: number; rejected: number; remaining: number }> {
    const ownerId = await this.currentCoachId();
    return this.outbox.flush(async (item) => {
      try {
        await this.request(item.path, { method: item.method, body: item.payload });
        return { status: 200 };
      } catch (err) {
        if (err instanceof CoachApiError && err.status != null) {
          return { status: err.status, errorMessage: err.message };
        }
        throw err;
      }
    }, ownerId);
  }
}

export const coachApiClient = new CoachApiClient();
