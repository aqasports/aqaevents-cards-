import { z } from "zod";

/**
 * Chat contract shared by AQA ERP (/api/members/chat/*, /api/coach/chat/*), the members app and the
 * coach app. Copied byte-for-byte to members-mobile/src/contract/chat-contract.ts and
 * coach-mobile/src/contract/chat-contract.ts (root tests check both), so it may only import zod.
 *
 * Threads: one team thread per group, one family-coach thread per swimmer and coach.
 */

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

/** Members app: a group of one of the family's swimmers, or a swimmer and one of the swimmer's coaches. */
export const chatOpenRequestSchema = z.union([
  z.object({ groupId: z.string().min(1).max(64) }),
  z.object({ swimmerId: z.string().min(1).max(64), coachId: z.string().min(1).max(64) }),
]);
export type ChatOpenRequest = z.infer<typeof chatOpenRequestSchema>;

/** Coach app: a group the coach coaches, or a swimmer of one of those groups. */
export const coachChatOpenRequestSchema = z.union([
  z.object({ groupId: z.string().min(1).max(64) }),
  z.object({ swimmerId: z.string().min(1).max(64) }),
]);
export type CoachChatOpenRequest = z.infer<typeof coachChatOpenRequestSchema>;

/** Coach app: make a team thread read-only for families, or open it again. */
export const chatLockRequestSchema = z.object({ locked: z.boolean() });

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
  /** Coach app, family thread: false when no family signs in for this swimmer yet. */
  familyLinked: z.boolean().optional(),
  messages: z.array(chatMessageSchema),
});
export type ChatMessagesResponse = z.infer<typeof chatMessagesResponseSchema>;

export const chatSendResponseSchema = z.object({ message: chatMessageSchema });

export const chatLockResponseSchema = z.object({ ok: z.boolean(), isLocked: z.boolean() });
