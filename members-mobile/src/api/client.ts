import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import * as Device from "expo-device";
import * as SecureStore from "expo-secure-store";
import {
  chatMessagesResponseSchema,
  chatOpenResponseSchema,
  chatSendRequestSchema,
  chatSendResponseSchema,
  chatThreadsResponseSchema,
  type ChatMessage,
  type ChatMessagesResponse,
  type ChatSendRequest,
  type ChatThreadSummary,
  isMemberApiErrorCode,
  memberAccountProfileSchema,
  memberActivitiesResponseSchema,
  memberAuthResponseSchema,
  memberCardSignInRequestSchema,
  memberEventsCardsResponseSchema,
  memberGroupRequestCreateSchema,
  memberGroupResponseRequestSchema,
  memberGroupsResponseSchema,
  memberLinkRequestSchema,
  memberLinkResponseSchema,
  memberMeResponseSchema,
  memberPasswordSetRequestSchema,
  memberPasswordSignInRequestSchema,
  memberDetailsResponseSchema,
  memberProgressResponseSchema,
  memberPushTokenRequestSchema,
  memberRequestCreateSchema,
  memberRedeemRequestSchema,
  memberStoreResponseSchema,
  memberTokenResponseSchema,
  type MemberAccountProfile,
  type MemberActivity,
  type MemberApiErrorCode,
  type MemberDetails,
  type MemberEventsCard,
  type MemberGroupRequestCreate,
  type MemberGroupsResponse,
  type MemberMeResponse,
  type MemberProgressResponse,
  type MemberRequestCreate,
  type MemberStoreResponse,
} from "../contract";
import type { Yell } from "../contract/feed-contract";

// Build-time override (EXPO_PUBLIC_ERP_BASE_URL via eas.json) > app.json extra.apiBaseUrl > production.
const DEFAULT_ERP_BASE_URL =
  process.env.EXPO_PUBLIC_ERP_BASE_URL ||
  (Constants.expoConfig?.extra?.apiBaseUrl as string | undefined) ||
  "https://delightful-torte-bcca6a.netlify.app";

/** Swimmer photos are stored as full links or as paths on the club server. */
export function resolveMediaUrl(url: string): string {
  return url.startsWith("/") ? `${DEFAULT_ERP_BASE_URL}${url}` : url;
}
const KEY_ACCESS_TOKEN = "aqa_member_v1_access_token";
const KEY_REFRESH_TOKEN = "aqa_member_v1_refresh_token";
const KEY_PROFILE = "aqa_member_v1_profile";
const KEY_DEVICE = "aqa_member_v1_device_key";
// Same as the coach app: production database trips are slow, so a shorter limit abandons
// requests the server is still completing.
const REQUEST_TIMEOUT_MS = 30_000;

/** One id per message: a retry with the same id is stored once by the server. */
export function newMutationId(): string {
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export type MemberClientErrorCode = MemberApiErrorCode | "NETWORK_ERROR";

export type MemberLatestPost = NonNullable<MemberMeResponse["latestPost"]>;

export interface SignedInAccount {
  account: MemberAccountProfile;
  /** The swimmer the code, card or number was for. */
  linkedSwimmerId: string;
}

export class MemberApiError extends Error {
  readonly code: MemberClientErrorCode;
  readonly status: number | null;

  constructor(code: MemberClientErrorCode, status: number | null) {
    super(code);
    this.code = code;
    this.status = status;
  }

  get isNetworkError(): boolean {
    return this.code === "NETWORK_ERROR";
  }
}

/** Random secret of this phone. It stays after signing out, so the phone can come back with its card. */
async function getDeviceKey(): Promise<string> {
  const saved = await SecureStore.getItemAsync(KEY_DEVICE);
  if (saved) return saved;
  const bytes = await Crypto.getRandomBytesAsync(32);
  const key = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  // Saved before it is sent: a retry after a lost reply must present the same one.
  await SecureStore.setItemAsync(KEY_DEVICE, key);
  return key;
}

async function deviceInfo() {
  return {
    deviceKey: await getDeviceKey(),
    platform: Platform.OS === "ios" ? ("ios" as const) : ("android" as const),
    deviceLabel: (Device.modelName || "").slice(0, 80) || undefined,
    appVersion: (Constants.expoConfig?.version || "").slice(0, 20) || undefined,
  };
}

export class MemberApiClient {
  private readonly baseUrl: string;
  private memoryAccessToken: string | null = null;
  private memoryRefreshToken: string | null = null;
  private refreshPromise: Promise<string | null> | null = null;
  onUnauthorized?: () => void;

  constructor(baseUrl?: string) {
    this.baseUrl = (baseUrl || DEFAULT_ERP_BASE_URL).replace(/\/+$/, "");
  }

  async getStoredProfile(): Promise<MemberAccountProfile | null> {
    try {
      const [access, refresh, rawProfile] = await Promise.all([
        SecureStore.getItemAsync(KEY_ACCESS_TOKEN),
        SecureStore.getItemAsync(KEY_REFRESH_TOKEN),
        SecureStore.getItemAsync(KEY_PROFILE),
      ]);
      if (!refresh || !rawProfile) return null;
      const parsed = memberAccountProfileSchema.safeParse(JSON.parse(rawProfile));
      if (!parsed.success) return null;
      this.memoryAccessToken = access;
      this.memoryRefreshToken = refresh;
      return parsed.data;
    } catch {
      return null;
    }
  }

  async saveProfile(profile: MemberAccountProfile): Promise<void> {
    await SecureStore.setItemAsync(KEY_PROFILE, JSON.stringify(profile));
  }

  private async saveTokens(accessToken: string, refreshToken: string): Promise<void> {
    this.memoryAccessToken = accessToken;
    this.memoryRefreshToken = refreshToken;
    await SecureStore.setItemAsync(KEY_ACCESS_TOKEN, accessToken);
    await SecureStore.setItemAsync(KEY_REFRESH_TOKEN, refreshToken);
  }

  async clearSession(): Promise<void> {
    this.memoryAccessToken = null;
    this.memoryRefreshToken = null;
    await Promise.all([
      SecureStore.deleteItemAsync(KEY_ACCESS_TOKEN),
      SecureStore.deleteItemAsync(KEY_REFRESH_TOKEN),
      SecureStore.deleteItemAsync(KEY_PROFILE),
    ]);
  }

  // Single fetch with a one-shot abort timer (cleared in finally, not a polling loop).
  private async send(path: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      return await fetch(`${this.baseUrl}${path}`, { ...init, signal: controller.signal });
    } catch {
      throw new MemberApiError("NETWORK_ERROR", null);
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
        const res = await this.send("/api/members/auth/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ refreshToken }),
        });
        if (!res.ok) {
          // Only a refused refresh token ends the session; a 5xx keeps the member signed in.
          if (res.status === 401 || res.status === 403) {
            await this.clearSession();
            this.onUnauthorized?.();
          }
          return null;
        }
        const parsed = memberTokenResponseSchema.safeParse(await res.json());
        if (!parsed.success) return null;
        await this.saveTokens(parsed.data.accessToken, parsed.data.refreshToken);
        return parsed.data.accessToken;
      } catch {
        return null;
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  /** Also used by the shared feed screens (src/social/host.tsx). */
  async request(
    path: string,
    options: { method?: "GET" | "POST" | "PUT"; body?: unknown; skipAuth?: boolean } = {}
  ): Promise<unknown> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": "application/json",
    };
    if (!options.skipAuth) {
      const token =
        this.memoryAccessToken || (await SecureStore.getItemAsync(KEY_ACCESS_TOKEN));
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    const body = options.body !== undefined ? JSON.stringify(options.body) : undefined;
    const method = options.method || "GET";

    let res = await this.send(path, { method, headers, body });
    if (res.status === 401 && !options.skipAuth) {
      const refreshed = await this.refreshAccessToken();
      if (refreshed) {
        headers.Authorization = `Bearer ${refreshed}`;
        res = await this.send(path, { method, headers, body });
      }
    }

    const json = (await res.json().catch(() => ({}))) as { error?: unknown };
    if (!res.ok) {
      throw new MemberApiError(isMemberApiErrorCode(json.error) ? json.error : "SERVER_ERROR", res.status);
    }
    return json;
  }

  /** First sign-in on this phone: phone number + invite code from AQA staff. */
  async redeem(phone: string, code: string): Promise<SignedInAccount> {
    const payload = memberRedeemRequestSchema.safeParse({ phone, code, ...(await deviceInfo()) });
    if (!payload.success) {
      const codeIssue = payload.error.issues.some((issue) => issue.path[0] === "code");
      throw new MemberApiError(codeIssue ? "INVALID_CODE" : "INVALID_PHONE", 400);
    }
    return this.openSession("/api/members/auth/redeem", payload.data);
  }

  /** Sign-in by scanning a PVC swim card: the first phone that scans it owns it. */
  async signInWithCard(cardToken: string): Promise<SignedInAccount> {
    const payload = memberCardSignInRequestSchema.safeParse({ cardToken, ...(await deviceInfo()) });
    if (!payload.success) throw new MemberApiError("INVALID_CARD", 400);
    return this.openSession("/api/members/auth/card", payload.data);
  }

  async signInWithPassword(swimNumber: string, password: string): Promise<SignedInAccount> {
    const payload = memberPasswordSignInRequestSchema.safeParse({ swimNumber, password, ...(await deviceInfo()) });
    if (!payload.success) throw new MemberApiError("WRONG_PASSWORD", 400);
    return this.openSession("/api/members/auth/password", payload.data);
  }

  /** Chooses or replaces the password. Replacing it signs out the account's other phones. */
  async setPassword(password: string): Promise<void> {
    const payload = memberPasswordSetRequestSchema.safeParse({ password, deviceKey: await getDeviceKey() });
    if (!payload.success) throw new MemberApiError("WEAK_PASSWORD", 400);
    await this.request("/api/members/auth/password", { method: "PUT", body: payload.data });
  }

  private async openSession(path: string, body: unknown): Promise<SignedInAccount> {
    const raw = await this.request(path, { method: "POST", body, skipAuth: true });
    const parsed = memberAuthResponseSchema.safeParse(raw);
    if (!parsed.success) throw new MemberApiError("SERVER_ERROR", 200);
    await this.saveTokens(parsed.data.accessToken, parsed.data.refreshToken);
    await this.saveProfile(parsed.data.account);
    return { account: parsed.data.account, linkedSwimmerId: parsed.data.linkedSwimmerId };
  }

  /** Adds another swimmer to the signed-in account with that swimmer's card or invite code. */
  async linkSwimmer(proof: { code: string } | { cardToken: string }): Promise<SignedInAccount> {
    const payload = memberLinkRequestSchema.safeParse(proof);
    if (!payload.success) throw new MemberApiError("code" in proof ? "INVALID_CODE" : "INVALID_CARD", 400);
    const raw = await this.request("/api/members/auth/link", { method: "POST", body: payload.data });
    const parsed = memberLinkResponseSchema.safeParse(raw);
    if (!parsed.success) throw new MemberApiError("SERVER_ERROR", 200);
    await this.saveProfile(parsed.data.account);
    return { account: parsed.data.account, linkedSwimmerId: parsed.data.linkedSwimmerId };
  }

  /** Saves this device's push token (null turns notifications off) and the app language. */
  async registerPushToken(pushToken: string | null, locale?: "fr" | "en" | "ar"): Promise<void> {
    const payload = memberPushTokenRequestSchema.parse({ pushToken, ...(locale ? { locale } : {}) });
    await this.request("/api/members/push-token", { method: "POST", body: payload });
  }

  async getGroups(swimmerId: string): Promise<MemberGroupsResponse> {
    const raw = await this.request(`/api/members/swimmers/${encodeURIComponent(swimmerId)}/groups`);
    const parsed = memberGroupsResponseSchema.safeParse(raw);
    if (!parsed.success) throw new MemberApiError("SERVER_ERROR", 200);
    return parsed.data;
  }

  /** Sends a request to staff. It never changes groups by itself. */
  async createGroupRequest(swimmerId: string, input: MemberGroupRequestCreate): Promise<void> {
    const body = memberGroupRequestCreateSchema.parse(input);
    await this.request(`/api/members/swimmers/${encodeURIComponent(swimmerId)}/group-requests`, {
      method: "POST",
      body,
    });
  }

  async cancelGroupRequest(requestId: string): Promise<void> {
    await this.request(`/api/members/group-requests/${encodeURIComponent(requestId)}/cancel`, {
      method: "POST",
      body: {},
    });
  }

  /** Accept or decline a group proposed by staff. */
  async answerProposedGroup(swimmerId: string, accept: boolean, reason?: string): Promise<void> {
    const body = memberGroupResponseRequestSchema.parse({ accept, ...(reason ? { reason } : {}) });
    await this.request(`/api/members/swimmers/${encodeURIComponent(swimmerId)}/group-response`, {
      method: "POST",
      body,
    });
  }

  async getProgress(swimmerId: string): Promise<MemberProgressResponse> {
    const raw = await this.request(`/api/members/swimmers/${encodeURIComponent(swimmerId)}/progress`);
    const parsed = memberProgressResponseSchema.safeParse(raw);
    if (!parsed.success) throw new MemberApiError("SERVER_ERROR", 200);
    return parsed.data;
  }

  /** AQA Events cards recorded under the signed-in phone number. */
  /** Ways to pay, longer plans, requests, teammates, freediving, physical check. */
  async getDetails(swimmerId: string): Promise<MemberDetails> {
    const raw = await this.request(`/api/members/swimmers/${encodeURIComponent(swimmerId)}/details`);
    const parsed = memberDetailsResponseSchema.safeParse(raw);
    if (!parsed.success) throw new MemberApiError("SERVER_ERROR", 200);
    return parsed.data;
  }

  /** "I have paid" or a longer plan. Tells staff only: no amount or plan changes by itself. */
  async createRequest(swimmerId: string, input: MemberRequestCreate): Promise<void> {
    const body = memberRequestCreateSchema.parse(input);
    await this.request(`/api/members/swimmers/${encodeURIComponent(swimmerId)}/requests`, { method: "POST", body });
  }

  async cancelRequest(requestId: string): Promise<void> {
    await this.request(`/api/members/requests/${encodeURIComponent(requestId)}/cancel`, { method: "POST", body: {} });
  }

  async getEventsCards(): Promise<MemberEventsCard[]> {
    const parsed = memberEventsCardsResponseSchema.safeParse(await this.request("/api/members/events-cards"));
    if (!parsed.success) throw new MemberApiError("SERVER_ERROR", 200);
    return parsed.data.cards;
  }

  async getStore(): Promise<MemberStoreResponse> {
    const parsed = memberStoreResponseSchema.safeParse(await this.request("/api/members/store"));
    if (!parsed.success) throw new MemberApiError("SERVER_ERROR", 200);
    return parsed.data;
  }

  async getActivities(): Promise<MemberActivity[]> {
    const parsed = memberActivitiesResponseSchema.safeParse(await this.request("/api/members/activities"));
    if (!parsed.success) throw new MemberApiError("SERVER_ERROR", 200);
    return parsed.data.activities;
  }

  /** Tells the club this swimmer is interested. Asking twice keeps one request. */
  async sendActivityInterest(activityId: string, swimmerId: string): Promise<void> {
    await this.request("/api/members/activities", { method: "POST", body: { activityId, swimmerId } });
  }

  /** Opens the private conversation with the coach who sent the YELL. */
  async replyToYell(yellId: string): Promise<string> {
    const parsed = chatOpenResponseSchema.safeParse(
      await this.request(`/api/members/yells/${encodeURIComponent(yellId)}/reply`, { method: "POST", body: {} })
    );
    if (!parsed.success) throw new MemberApiError("SERVER_ERROR", 200);
    return parsed.data.threadId;
  }

  /** The account, its swimmers, the newest news post and the unread chat dot. */
  async getMe(): Promise<{
    account: MemberAccountProfile;
    newsLatestAt: string | null;
    latestPost: MemberLatestPost | null;
    chatUnread: boolean;
    yells: Yell[];
  }> {
    const parsed = memberMeResponseSchema.safeParse(await this.request("/api/members/me"));
    if (!parsed.success) throw new MemberApiError("SERVER_ERROR", 200);
    await this.saveProfile(parsed.data.account);
    return {
      account: parsed.data.account,
      newsLatestAt: parsed.data.newsLatestAt ?? null,
      latestPost: parsed.data.latestPost ?? null,
      chatUnread: parsed.data.chatUnread ?? false,
      yells: parsed.data.yells ?? [],
    };
  }

  async getChatThreads(): Promise<ChatThreadSummary[]> {
    const parsed = chatThreadsResponseSchema.safeParse(await this.request("/api/members/chat/threads"));
    if (!parsed.success) throw new MemberApiError("SERVER_ERROR", 200);
    return parsed.data.threads;
  }

  async openChatThread(input: { groupId: string } | { swimmerId: string; coachId: string }): Promise<string> {
    const raw = await this.request("/api/members/chat/threads/open", { method: "POST", body: input });
    const parsed = chatOpenResponseSchema.safeParse(raw);
    if (!parsed.success) throw new MemberApiError("SERVER_ERROR", 200);
    return parsed.data.threadId;
  }

  /** Latest messages, or only the ones after `after` (ISO date of the newest message shown). */
  async getChatMessages(threadId: string, after?: string): Promise<ChatMessagesResponse> {
    const query = after ? `?after=${encodeURIComponent(after)}` : "";
    const raw = await this.request(`/api/members/chat/threads/${encodeURIComponent(threadId)}/messages${query}`);
    const parsed = chatMessagesResponseSchema.safeParse(raw);
    if (!parsed.success) throw new MemberApiError("SERVER_ERROR", 200);
    return parsed.data;
  }

  async sendChatMessage(threadId: string, input: ChatSendRequest): Promise<ChatMessage> {
    const body = chatSendRequestSchema.parse(input);
    const raw = await this.request(`/api/members/chat/threads/${encodeURIComponent(threadId)}/messages`, {
      method: "POST",
      body,
    });
    const parsed = chatSendResponseSchema.safeParse(raw);
    if (!parsed.success) throw new MemberApiError("SERVER_ERROR", 200);
    return parsed.data.message;
  }

  async reportChatMessage(messageId: string, reason?: string): Promise<void> {
    await this.request(`/api/members/chat/messages/${encodeURIComponent(messageId)}/report`, {
      method: "POST",
      body: reason ? { reason } : {},
    });
  }


  async logout(): Promise<void> {
    try {
      const refreshToken =
        this.memoryRefreshToken || (await SecureStore.getItemAsync(KEY_REFRESH_TOKEN));
      if (refreshToken) {
        await this.request("/api/members/auth/logout", {
          method: "POST",
          body: { refreshToken },
          skipAuth: true,
        });
      }
    } catch {
      // Signing out on the phone must work offline too.
    } finally {
      await this.clearSession();
    }
  }
}

export const memberApiClient = new MemberApiClient();
