import { z } from "zod";

/**
 * Shared contract between AQA ERP (/api/members/*) and the AQA Swim members app.
 * This file is copied byte-for-byte to members-mobile/src/contract/member-contract.ts
 * (src/app/api/members/members-auth.test.ts checks it), so it may only import zod.
 */

// ---------------------------------------------------------------------------
// Invite codes
// ---------------------------------------------------------------------------

/** 32 characters without the look-alikes 0, O, 1 and I. */
export const MEMBER_INVITE_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const MEMBER_INVITE_CODE_LENGTH = 8;

const INVITE_CODE_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;

/** Uppercases and strips spaces and dashes, so "abcd-efgh" and "ABCD EFGH" both work. */
export function normalizeInviteCode(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]/g, "");
}

/** Shows a code as ABCD-EFGH. */
export function formatInviteCode(code: string): string {
  const clean = normalizeInviteCode(code);
  return clean.length === MEMBER_INVITE_CODE_LENGTH ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

/** Formats a code while it is typed: keeps allowed characters only and adds the dash after 4. */
export function formatInviteCodeInput(raw: string): string {
  const kept = raw
    .toUpperCase()
    .split("")
    .filter((ch) => MEMBER_INVITE_CODE_ALPHABET.includes(ch))
    .join("")
    .slice(0, MEMBER_INVITE_CODE_LENGTH);
  return kept.length > 4 ? `${kept.slice(0, 4)}-${kept.slice(4)}` : kept;
}

export function isValidInviteCode(code: string): boolean {
  return INVITE_CODE_PATTERN.test(normalizeInviteCode(code));
}

// ---------------------------------------------------------------------------
// Phone numbers
// ---------------------------------------------------------------------------

/**
 * Normalises a phone number to international digits without "+", e.g. "213555123456".
 * Accepts 0555 12 34 56, 555123456, +213 555..., 00213 555..., and +213 0555....
 * Foreign numbers are kept as typed (8 to 15 digits). Returns null when unusable.
 */
export function normalizeMemberPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 10 && digits.startsWith("0")) digits = `213${digits.slice(1)}`;
  else if (digits.length === 9 && /^[5-7]/.test(digits)) digits = `213${digits}`;
  else if (digits.length === 13 && digits.startsWith("2130")) digits = `213${digits.slice(4)}`;
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

export const memberInviteCodeSchema = z
  .string()
  .max(32)
  .transform(normalizeInviteCode)
  .pipe(z.string().regex(INVITE_CODE_PATTERN));

export const memberPlatformSchema = z.enum(["android", "ios"]);
export type MemberPlatform = z.infer<typeof memberPlatformSchema>;

export const memberRedeemRequestSchema = z.object({
  phone: z.string().trim().min(8).max(24),
  code: memberInviteCodeSchema,
  platform: memberPlatformSchema.optional(),
  deviceLabel: z.string().trim().max(80).optional(),
  appVersion: z.string().trim().max(20).optional(),
});
export type MemberRedeemRequest = z.input<typeof memberRedeemRequestSchema>;

export const memberLinkRequestSchema = z.object({
  code: memberInviteCodeSchema,
});
export type MemberLinkRequest = z.input<typeof memberLinkRequestSchema>;

export const memberRefreshRequestSchema = z.object({
  refreshToken: z.string().min(32).max(256),
});
export type MemberRefreshRequest = z.infer<typeof memberRefreshRequestSchema>;

export const memberLogoutRequestSchema = memberRefreshRequestSchema;

/** Expo push token, e.g. "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]". */
export const MEMBER_PUSH_TOKEN_PATTERN = /^Expo(nent)?PushToken\[[^\]\s]{10,200}\]$/;

/** `pushToken: null` turns notifications off on this device. */
export const memberPushTokenRequestSchema = z.object({
  pushToken: z.string().regex(MEMBER_PUSH_TOKEN_PATTERN).nullable(),
  locale: z.enum(["fr", "en", "ar"]).optional(),
});
export type MemberPushTokenRequest = z.infer<typeof memberPushTokenRequestSchema>;

export const memberAppInviteRequestSchema = z.object({
  phone: z.string().trim().max(24).optional(),
});

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

export const memberRelationSchema = z.enum(["self", "parent"]);
export type MemberRelation = z.infer<typeof memberRelationSchema>;

export const memberSwimmerSummarySchema = z.object({
  id: z.string(),
  swimId: z.string(),
  firstName: z.string(),
  fullName: z.string(),
  category: z.string(),
  relation: memberRelationSchema,
  photoUrl: z.string().nullable(),
});
export type MemberSwimmerSummary = z.infer<typeof memberSwimmerSummarySchema>;

export const memberAccountProfileSchema = z.object({
  id: z.string(),
  phone: z.string(),
  locale: z.string(),
  swimmers: z.array(memberSwimmerSummarySchema),
});
export type MemberAccountProfile = z.infer<typeof memberAccountProfileSchema>;

export const memberTokenResponseSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresIn: z.number(),
});
export type MemberTokenResponse = z.infer<typeof memberTokenResponseSchema>;

/** Sign-in reply. `linkedSwimmerId` is the swimmer the code was for, shown first in the app. */
export const memberAuthResponseSchema = memberTokenResponseSchema.extend({
  account: memberAccountProfileSchema,
  linkedSwimmerId: z.string(),
});
export type MemberAuthResponse = z.infer<typeof memberAuthResponseSchema>;

export const memberLinkResponseSchema = z.object({
  account: memberAccountProfileSchema,
  linkedSwimmerId: z.string(),
});
export type MemberLinkResponse = z.infer<typeof memberLinkResponseSchema>;

export const memberMeResponseSchema = z.object({
  account: memberAccountProfileSchema,
  /** Newest publication date of a news post for this family, for the tab dot (no extra request). */
  newsLatestAt: z.string().nullable().optional(),
  /** A chat thread has a message this account has not read yet (Messages tab dot). */
  chatUnread: z.boolean().optional(),
});
export type MemberMeResponse = z.infer<typeof memberMeResponseSchema>;

// ---------------------------------------------------------------------------
// Progress (read-only)
// ---------------------------------------------------------------------------

export const MEMBER_STROKE_BAR_KEYS = ["basics", "crawl", "backstroke", "breaststroke", "butterfly"] as const;
export type MemberStrokeBarKey = (typeof MEMBER_STROKE_BAR_KEYS)[number];

export const MEMBER_WEEK_DAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;
export type MemberWeekDay = (typeof MEMBER_WEEK_DAYS)[number];

const nullableNumber = z.number().nullable();

export const memberGroupSlotSchema = z.object({
  day: z.enum(MEMBER_WEEK_DAYS).nullable(),
  time: z.string(),
  location: z.string(),
});

export const memberProgressResponseSchema = z.object({
  swimmer: z.object({
    id: z.string(),
    swimId: z.string(),
    fullName: z.string(),
    firstName: z.string(),
    category: z.string(),
    photoUrl: z.string().nullable(),
  }),
  groups: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      level: z.string(),
      slots: z.array(memberGroupSlotSchema),
    })
  ),
  stageKey: z.string(),
  badgeKey: z.string(),
  unlockedBadgeKeys: z.array(z.string()),
  bars: z.object({
    basics: z.number(),
    crawl: z.number(),
    backstroke: z.number(),
    breaststroke: z.number(),
    butterfly: z.number(),
  }),
  lastTouchedBar: z.string(),
  reviewCount: z.number(),
  lastReviewAt: z.string().nullable(),
  attendance: z.object({
    present: z.number(),
    absent: z.number(),
    total: z.number(),
    /** Whole percent, or null before the first session. */
    rate: nullableNumber,
    recent: z.array(
      z.object({
        date: z.string(),
        time: z.string(),
        groupName: z.string().nullable(),
        status: z.enum(["present", "absent"]),
      })
    ),
  }),
  records: z.object({
    chrono25mSec: nullableNumber,
    chrono50mSec: nullableNumber,
    maxDistanceMeters: nullableNumber,
    totalDistanceMeters: z.number(),
    apneaStaticSec: nullableNumber,
    apneaDynamicMeters: nullableNumber,
  }),
  generatedAt: z.string(),
});
export type MemberProgressResponse = z.infer<typeof memberProgressResponseSchema>;

// ---------------------------------------------------------------------------
// Group change requests (a request for staff, never an instant change)
// ---------------------------------------------------------------------------

export const MEMBER_GROUP_REQUEST_KINDS = ["move", "add"] as const;
export type MemberGroupRequestKind = (typeof MEMBER_GROUP_REQUEST_KINDS)[number];

export const MEMBER_GROUP_REQUEST_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;
export type MemberGroupRequestStatus = (typeof MEMBER_GROUP_REQUEST_STATUSES)[number];

export const MEMBER_GROUP_REQUEST_NOTE_MAX = 500;

export const memberGroupRequestCreateSchema = z.object({
  kind: z.enum(MEMBER_GROUP_REQUEST_KINDS),
  toGroupId: z.string().trim().min(1).max(64),
  fromGroupId: z.string().trim().min(1).max(64).optional(),
  note: z.string().trim().max(MEMBER_GROUP_REQUEST_NOTE_MAX).optional(),
});
export type MemberGroupRequestCreate = z.infer<typeof memberGroupRequestCreateSchema>;

/** Answer to a group proposed by staff: accept, or decline (optionally saying why). */
export const memberGroupResponseRequestSchema = z.object({
  accept: z.boolean(),
  reason: z.string().trim().max(MEMBER_GROUP_REQUEST_NOTE_MAX).optional(),
});

export const memberGroupOptionSchema = z.object({
  id: z.string(),
  name: z.string(),
  level: z.string(),
  slots: z.array(memberGroupSlotSchema),
  placesLeft: z.number(),
});
export type MemberGroupOption = z.infer<typeof memberGroupOptionSchema>;

export const memberGroupRequestSchema = z.object({
  id: z.string(),
  kind: z.enum(MEMBER_GROUP_REQUEST_KINDS),
  fromGroupName: z.string().nullable(),
  toGroupName: z.string(),
  status: z.enum(MEMBER_GROUP_REQUEST_STATUSES),
  note: z.string().nullable(),
  decisionNote: z.string().nullable(),
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
});
export type MemberGroupRequest = z.infer<typeof memberGroupRequestSchema>;

export const memberGroupsResponseSchema = z.object({
  /** "proposed" means staff placed the swimmer in a group that the family has not accepted yet. */
  groupStatus: z.string(),
  current: z.array(memberGroupOptionSchema),
  options: z.array(memberGroupOptionSchema),
  requests: z.array(memberGroupRequestSchema),
  hasPendingRequest: z.boolean(),
});
export type MemberGroupsResponse = z.infer<typeof memberGroupsResponseSchema>;

// ---------------------------------------------------------------------------
// News (written by staff in the ERP, plain text)
// ---------------------------------------------------------------------------

export const memberNewsPostSchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  titleAr: z.string().nullable(),
  bodyAr: z.string().nullable(),
  imageUrl: z.string().nullable(),
  pinned: z.boolean(),
  publishedAt: z.string(),
});
export type MemberNewsPost = z.infer<typeof memberNewsPostSchema>;

export const memberNewsResponseSchema = z.object({
  posts: z.array(memberNewsPostSchema),
});
export type MemberNewsResponse = z.infer<typeof memberNewsResponseSchema>;

// ---------------------------------------------------------------------------
// Chat (team thread per group, family-coach thread per swimmer and coach)
// ---------------------------------------------------------------------------

export const CHAT_MESSAGE_MAX = 2000;
export const CHAT_REPORT_REASON_MAX = 500;

export const chatSendRequestSchema = z.object({
  body: z.string().trim().min(1).max(CHAT_MESSAGE_MAX),
  /** Made by the phone for each message: sending the same message twice stores it once. */
  clientMutationId: z.string().min(8).max(64),
  /** The swimmer the family writes for, when the account follows several in this thread. */
  swimmerId: z.string().min(1).max(64).optional(),
});
export type ChatSendRequest = z.infer<typeof chatSendRequestSchema>;

export const chatOpenRequestSchema = z.union([
  z.object({ groupId: z.string().min(1).max(64) }),
  z.object({ swimmerId: z.string().min(1).max(64), coachId: z.string().min(1).max(64) }),
]);
export type ChatOpenRequest = z.infer<typeof chatOpenRequestSchema>;

export const chatReportRequestSchema = z.object({
  reason: z.string().trim().max(CHAT_REPORT_REASON_MAX).optional(),
});

export const chatSenderSchema = z.object({
  kind: z.enum(["member", "coach", "staff"]),
  /** First name between families, full name for coaches and staff, "AQA" for staff messages. */
  name: z.string(),
  /** A parent writing for a child: shown as "Lina (parent)". */
  isParent: z.boolean(),
  isMe: z.boolean(),
});

export const chatMessageSchema = z.object({
  id: z.string(),
  sender: chatSenderSchema,
  /** null when staff hid the message. */
  body: z.string().nullable(),
  hidden: z.boolean(),
  createdAt: z.string(),
});
export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const chatThreadSummarySchema = z.object({
  /** Stable key: "group:<groupId>" or "direct:<swimmerId>:<coachId>". */
  key: z.string(),
  /** null until the first time someone opens it. */
  threadId: z.string().nullable(),
  kind: z.enum(["group", "direct"]),
  title: z.string(),
  swimmerId: z.string().nullable(),
  swimmerFirstName: z.string().nullable(),
  groupId: z.string().nullable(),
  coachId: z.string().nullable(),
  isLocked: z.boolean(),
  lastMessageAt: z.string().nullable(),
  unread: z.boolean(),
});
export type ChatThreadSummary = z.infer<typeof chatThreadSummarySchema>;

export const chatThreadsResponseSchema = z.object({
  threads: z.array(chatThreadSummarySchema),
});

export const chatOpenResponseSchema = z.object({ threadId: z.string() });

export const chatMessagesResponseSchema = z.object({
  threadId: z.string(),
  kind: z.enum(["group", "direct"]),
  title: z.string(),
  isLocked: z.boolean(),
  /** False when the thread is locked for this reader. */
  canWrite: z.boolean(),
  messages: z.array(chatMessageSchema),
});
export type ChatMessagesResponse = z.infer<typeof chatMessagesResponseSchema>;

export const chatSendResponseSchema = z.object({ message: chatMessageSchema });

/** Error codes returned as { error: CODE } by /api/members/*. The app translates each one. */
export const MEMBER_API_ERROR_CODES = [
  "INVALID_REQUEST",
  "NOT_FOUND",
  "REQUEST_PENDING",
  "GROUP_NOT_AVAILABLE",
  "NOTHING_TO_ANSWER",
  "THREAD_LOCKED",
  "INVALID_PHONE",
  "INVALID_CODE",
  "CODE_EXPIRED",
  "PHONE_MISMATCH",
  "RATE_LIMITED",
  "ACCOUNT_DISABLED",
  "UNAUTHORIZED",
  "SERVER_ERROR",
] as const;
export type MemberApiErrorCode = (typeof MEMBER_API_ERROR_CODES)[number];

export function isMemberApiErrorCode(value: unknown): value is MemberApiErrorCode {
  return typeof value === "string" && (MEMBER_API_ERROR_CODES as readonly string[]).includes(value);
}
