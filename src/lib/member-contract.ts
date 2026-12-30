import { z } from "zod";
import { yellSchema } from "./feed-contract";

/**
 * Shared contract between AQA ERP (/api/members/*) and the AQA Members app.
 * This file is copied byte-for-byte to members-mobile/src/contract/member-contract.ts
 * (src/app/api/members/members-auth.test.ts checks it), so it may only import zod and the other contracts beside it.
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
  /** That post's title, for Home. */
  latestPost: z
    .object({ id: z.string(), title: z.string(), titleAr: z.string().nullable(), publishedAt: z.string() })
    .nullable()
    .optional(),
  /** A chat thread has a message this account has not read yet (Messages tab dot). */
  chatUnread: z.boolean().optional(),
  /** Messages from coaches to every family, last 3 days, for the banner. */
  yells: z.array(yellSchema).optional(),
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

/** One session to come. `startsAt` is the exact moment; date and time are what to show. */
export const memberSessionSchema = z.object({
  startsAt: z.string(),
  date: z.string(),
  time: z.string(),
  location: z.string(),
  groupName: z.string(),
  coachName: z.string().nullable(),
  /** Coach the family can write to about this session; null when that is not possible. */
  coachId: z.string().nullable(),
});
export type MemberSession = z.infer<typeof memberSessionSchema>;

/** AQA Swim card. Strings rather than enums, so a new tier never breaks an installed app. */
export const memberCardSchema = z.object({
  /** "unassigned" | "starter" | "silver" | "gold" | "diamond" | "emerald" */
  tier: z.string(),
  validUntil: z.string().nullable(),
  /** "paid" | "partial" | "unpaid", or null when no payment is expected. Never an amount. */
  paymentStatus: z.string().nullable(),
  /** Null when the swimmer has no active card. */
  qrDataUrl: z.string().nullable(),
});
export type MemberCard = z.infer<typeof memberCardSchema>;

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
  /** What the coach wrote for the family, with the day it was first written. Null when there is none. */
  coachWord: z
    .object({ text: z.string(), coachName: z.string().nullable(), date: z.string() })
    .nullable()
    .optional(),
  attendance: z.object({
    present: z.number(),
    absent: z.number(),
    /** Excused absences: not counted in absent, total or rate. */
    excused: z.number().optional(),
    total: z.number(),
    /** Whole percent, or null before the first session. */
    rate: nullableNumber,
    recent: z.array(
      z.object({
        date: z.string(),
        time: z.string(),
        groupName: z.string().nullable(),
        status: z.enum(["present", "absent"]),
        excused: z.boolean().optional(),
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
  /** "none" (no group), "proposed", "accepted" or "rejected". */
  groupStatus: z.string().optional(),
  /** The next few sessions, soonest first: the phone shows the first one that has not ended. */
  upcoming: z.array(memberSessionSchema).optional(),
  card: memberCardSchema.optional(),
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
  toGroupId: z.string().optional(),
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
  /** "proposed" means staff placed the swimmer in a group the family has not accepted yet; "none" is no group. */
  groupStatus: z.string(),
  current: z.array(memberGroupOptionSchema),
  options: z.array(memberGroupOptionSchema),
  requests: z.array(memberGroupRequestSchema),
  hasPendingRequest: z.boolean(),
});
export type MemberGroupsResponse = z.infer<typeof memberGroupsResponseSchema>;

// ---------------------------------------------------------------------------
// News (written by staff in the ERP or by coaches, plain text)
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
  /** The coach who wrote it; null for AQA. */
  authorName: z.string().nullable().optional(),
});
export type MemberNewsPost = z.infer<typeof memberNewsPostSchema>;

export const memberNewsResponseSchema = z.object({
  posts: z.array(memberNewsPostSchema),
});
export type MemberNewsResponse = z.infer<typeof memberNewsResponseSchema>;

// ---------------------------------------------------------------------------
// AQA Events cards of the family, matched by the signed-in phone number (credits only, no money)
// ---------------------------------------------------------------------------

export const memberEventsCardSchema = z.object({
  cardCode: z.string(),
  holderName: z.string(),
  balance: z.number(),
  qrDataUrl: z.string(),
  history: z.array(z.object({ label: z.string().nullable(), delta: z.number(), date: z.string() })),
});
export type MemberEventsCard = z.infer<typeof memberEventsCardSchema>;

export const memberEventsCardsResponseSchema = z.object({ cards: z.array(memberEventsCardSchema) });

// ---------------------------------------------------------------------------
// Online shop and sea activities
// ---------------------------------------------------------------------------

export const memberStoreProductSchema = z.object({
  id: z.string(),
  /** Article code: the shop's search finds the product by it. */
  code: z.string().nullable(),
  title: z.string(),
  titleAr: z.string().nullable(),
  titleEn: z.string().nullable(),
  brand: z.string().nullable(),
  photoUrl: z.string().nullable(),
  /** Dinars, the cheapest size. Null: no price in the shop. The shop's page has the final word. */
  priceFrom: z.number().nullable(),
  isNew: z.boolean(),
});
export type MemberStoreProduct = z.infer<typeof memberStoreProductSchema>;

export const memberStoreResponseSchema = z.object({
  /** False: the shop could not be read. Not the same as a shop with no product. */
  available: z.boolean(),
  products: z.array(memberStoreProductSchema),
});
export type MemberStoreResponse = z.infer<typeof memberStoreResponseSchema>;

export const memberActivitySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  places: z.string().nullable(),
  duration: z.string().nullable(),
  imageUrl: z.string().nullable(),
  /** Swimmers of this account with a request staff have not handled yet. */
  interestedSwimmerIds: z.array(z.string()),
});
export type MemberActivity = z.infer<typeof memberActivitySchema>;

export const memberActivitiesResponseSchema = z.object({ activities: z.array(memberActivitySchema) });

export const memberActivityInterestRequestSchema = z.object({
  activityId: z.string().min(1).max(64),
  swimmerId: z.string().min(1).max(64),
});

// ---------------------------------------------------------------------------
// Chat: shared with the coach app, see chat-contract.ts (same folder in every copy)
// ---------------------------------------------------------------------------

export * from "./chat-contract";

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
