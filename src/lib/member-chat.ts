/**
 * Members app chat: who may read and write a thread, how senders are named, how messages are stored
 * and who is notified. Transport is push-triggered fetch (Rule 6): no polling anywhere.
 *
 * Threads: one team thread per group (families of the group, its current coaches, staff), one
 * family-coach thread per swimmer and coach, one thread per pair of coaches and one room for all
 * coaches. No private thread between families. Staff read coach threads only where a message was reported.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { decodeMemberGroupIds, extractFirstName } from "@/lib/swim-groups";
import { sendCoachPushNotification } from "@/lib/coach-push";
import {
  groupAudience,
  runAfterResponse,
  sendMemberPush,
  type MemberPushLocale,
} from "@/lib/member-push";
import { coachPhotoUrl } from "@/lib/media-host";
import type { ChatMessage } from "@/lib/member-contract";

export const CHAT_PAGE_SIZE = 50;
export const CHAT_AFTER_LIMIT = 100;
export const CHAT_RATE_LIMIT = { windowMs: 10 * 60_000, max: 30 };
const PREVIEW_LENGTH = 120;

/** Family-coach threads. Off switch: MEMBER_CHAT_COACH_THREADS=off. */
export function coachThreadsEnabled(): boolean {
  return process.env.MEMBER_CHAT_COACH_THREADS !== "off";
}

// ---------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------

export interface AccountSwimmer {
  memberId: string;
  fullName: string;
  category: string;
  groupId: string | null;
  notes: string | null;
}

export interface ChatThreadRow {
  id: string;
  kind: string;
  groupId: string | null;
  memberId: string | null;
  coachId: string | null;
  coach2Id?: string | null;
  isLocked: boolean;
}

export const COACHES_ROOM_KEY = "coaches";

/** Same key whoever opens the conversation. */
export function coachPairKey(a: string, b: string): string {
  return `coach:${[a, b].sort().join(":")}`;
}

/** Private to the coaches: staff see reported messages only. */
export function isCoachOnlyThread(kind: string): boolean {
  return kind === "coach_direct" || kind === "coaches";
}

export const chatThreadSelect = {
  id: true,
  kind: true,
  groupId: true,
  memberId: true,
  coachId: true,
  coach2Id: true,
  isLocked: true,
} satisfies Prisma.ChatThreadSelect;

/** The swimmers of an account (with what group matching needs). One query. */
export async function loadAccountSwimmers(accountId: string): Promise<AccountSwimmer[]> {
  const links = await prisma.memberAccountLink.findMany({
    where: { accountId, account: { loginEnabled: true } },
    orderBy: { createdAt: "asc" },
    select: { member: { select: { id: true, fullName: true, category: true, groupId: true, notes: true } } },
  });
  return links.map((l) => ({
    memberId: l.member.id,
    fullName: l.member.fullName,
    category: l.member.category,
    groupId: l.member.groupId,
    notes: l.member.notes,
  }));
}

export function swimmerGroupIds(swimmer: Pick<AccountSwimmer, "groupId" | "notes">): string[] {
  return decodeMemberGroupIds(swimmer.notes, swimmer.groupId);
}

/**
 * The swimmer a family writes for in this thread, or null when the account has no access.
 * Group thread: a swimmer of the account is in the group (primary or secondary).
 * Family-coach thread: the thread is about one of the account's swimmers (and the feature is on).
 */
export function familySwimmerForThread(
  thread: Pick<ChatThreadRow, "kind" | "groupId" | "memberId">,
  swimmers: AccountSwimmer[],
  preferredSwimmerId?: string
): AccountSwimmer | null {
  let eligible: AccountSwimmer[] = [];
  if (thread.kind === "group" && thread.groupId) {
    const groupId = thread.groupId;
    eligible = swimmers.filter((s) => swimmerGroupIds(s).includes(groupId));
  } else if (thread.kind === "direct" && thread.memberId && coachThreadsEnabled()) {
    eligible = swimmers.filter((s) => s.memberId === thread.memberId);
  }
  if (eligible.length === 0) return null;
  return eligible.find((s) => s.memberId === preferredSwimmerId) ?? eligible[0];
}

/**
 * Badge flag for the coach app header: true when one of the coach's threads (team thread of a group
 * they coach now, or a family thread when those are on) has a message newer than their read marker.
 * One query. Never throws: the coach bootstrap must still answer if the chat tables are unavailable.
 */
export async function loadCoachChatUnread(coachId: string, groupIds: string[], withCoachThreads = false): Promise<boolean> {
  try {
    const scopes: Prisma.ChatThreadWhereInput[] = [
      { kind: "group", groupId: { in: groupIds } },
    ];
    if (coachThreadsEnabled()) scopes.push({ kind: "direct", coachId });
    if (withCoachThreads) scopes.push(...coachThreadScopes(coachId));
    const threads = await prisma.chatThread.findMany({
      where: { lastMessageAt: { not: null }, OR: scopes },
      select: {
        lastMessageAt: true,
        reads: { where: { coachId }, select: { lastReadAt: true } },
      },
    });
    return threads.some((t) => {
      const lastRead = t.reads[0]?.lastReadAt;
      return Boolean(t.lastMessageAt && (!lastRead || t.lastMessageAt > lastRead));
    });
  } catch (err) {
    logger.warn("[member-chat] coach unread check failed:", err);
    return false;
  }
}

/** Conversations between coaches that this coach takes part in. */
export function coachThreadScopes(coachId: string): Prisma.ChatThreadWhereInput[] {
  return [
    { kind: "coaches" },
    { kind: "coach_direct", OR: [{ coachId }, { coach2Id: coachId }] },
  ];
}

export function coachCanUseThread(
  thread: Pick<ChatThreadRow, "kind" | "groupId" | "coachId" | "coach2Id">,
  coachId: string,
  coachGroupIds: string[]
): boolean {
  if (thread.kind === "group") return Boolean(thread.groupId && coachGroupIds.includes(thread.groupId));
  if (thread.kind === "direct") return thread.coachId === coachId;
  if (thread.kind === "coach_direct") return thread.coachId === coachId || thread.coach2Id === coachId;
  if (thread.kind === "coaches") return true;
  return false;
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

export const chatMessageSelect = {
  id: true,
  threadId: true,
  senderKind: true,
  senderAccountId: true,
  senderMemberId: true,
  senderCoachId: true,
  body: true,
  hiddenAt: true,
  hiddenReason: true,
  createdAt: true,
} satisfies Prisma.ChatMessageSelect;

export type ChatMessageRow = Prisma.ChatMessageGetPayload<{ select: typeof chatMessageSelect }>;

export interface SenderDirectory {
  members: Map<string, { fullName: string; category: string }>;
  coaches: Map<string, string>;
  coachPhotos?: Map<string, string | null>;
}

/** Names of the swimmers and coaches who wrote these messages. Up to 2 parallel queries. */
export async function loadSenderDirectory(rows: ChatMessageRow[]): Promise<SenderDirectory> {
  const memberIds = Array.from(new Set(rows.map((r) => r.senderMemberId).filter((v): v is string => Boolean(v))));
  const coachIds = Array.from(new Set(rows.map((r) => r.senderCoachId).filter((v): v is string => Boolean(v))));
  const [members, coaches] = await Promise.all([
    memberIds.length > 0
      ? prisma.swimMember.findMany({ where: { id: { in: memberIds } }, select: { id: true, fullName: true, category: true } })
      : Promise.resolve([]),
    coachIds.length > 0
      ? prisma.coach.findMany({ where: { id: { in: coachIds } }, select: { id: true, name: true, photoPublicId: true, photoVersion: true } })
      : Promise.resolve([]),
  ]);
  return {
    members: new Map(members.map((m) => [m.id, { fullName: m.fullName, category: m.category }])),
    coaches: new Map(coaches.map((c) => [c.id, c.name])),
    coachPhotos: new Map(coaches.map((c) => [c.id, coachPhotoUrl(c)])),
  };
}

export type ChatViewer =
  | { kind: "member"; accountId: string }
  | { kind: "coach"; coachId: string }
  | { kind: "staff" };

/**
 * One message as a reader sees it. Families see other families by first name only; hidden messages
 * come without their text (staff read the text in their own view).
 */
export function toChatMessage(row: ChatMessageRow, viewer: ChatViewer, dir: SenderDirectory): ChatMessage {
  let name = "AQA";
  let isParent = false;
  if (row.senderKind === "member") {
    const member = row.senderMemberId ? dir.members.get(row.senderMemberId) : undefined;
    const fullName = member?.fullName ?? "";
    name = viewer.kind === "member" ? extractFirstName(fullName) : fullName;
    isParent = member?.category === "enfants";
  } else if (row.senderKind === "coach") {
    name = (row.senderCoachId && dir.coaches.get(row.senderCoachId)) || "Coach";
  }
  const isMe =
    (viewer.kind === "member" && row.senderKind === "member" && row.senderAccountId === viewer.accountId) ||
    (viewer.kind === "coach" && row.senderKind === "coach" && row.senderCoachId === viewer.coachId);
  const hidden = Boolean(row.hiddenAt);
  const photoUrl = row.senderCoachId ? dir.coachPhotos?.get(row.senderCoachId) : null;
  return {
    id: row.id,
    sender: {
      kind: row.senderKind === "coach" ? "coach" : row.senderKind === "staff" ? "staff" : "member",
      name,
      isParent,
      isMe,
      ...(photoUrl ? { photoUrl } : {}),
    },
    body: hidden ? null : row.body,
    hidden,
    createdAt: row.createdAt.toISOString(),
  };
}

/** The latest messages (oldest first), or the ones newer than `after`. One query. */
export async function loadThreadMessages(threadId: string, after?: Date | null): Promise<ChatMessageRow[]> {
  if (after) {
    return prisma.chatMessage.findMany({
      where: { threadId, createdAt: { gt: after } },
      orderBy: { createdAt: "asc" },
      take: CHAT_AFTER_LIMIT,
      select: chatMessageSelect,
    });
  }
  const latest = await prisma.chatMessage.findMany({
    where: { threadId },
    orderBy: { createdAt: "desc" },
    take: CHAT_PAGE_SIZE,
    select: chatMessageSelect,
  });
  return latest.reverse();
}

export function parseAfter(value: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Records that this reader saw the thread now (unread dots). */
export function markThreadRead(threadId: string, who: { accountId: string } | { coachId: string }) {
  const now = new Date();
  if ("accountId" in who) {
    return prisma.chatReadMarker.upsert({
      where: { threadId_accountId: { threadId, accountId: who.accountId } },
      create: { threadId, accountId: who.accountId, lastReadAt: now },
      update: { lastReadAt: now },
    });
  }
  return prisma.chatReadMarker.upsert({
    where: { threadId_coachId: { threadId, coachId: who.coachId } },
    create: { threadId, coachId: who.coachId, lastReadAt: now },
    update: { lastReadAt: now },
  });
}

export interface NewChatMessage {
  threadId: string;
  senderKind: "member" | "coach" | "staff";
  senderAccountId?: string | null;
  senderMemberId?: string | null;
  senderCoachId?: string | null;
  senderAdminId?: string | null;
  body: string;
  clientMutationId?: string | null;
}

/**
 * Stores a message, moves the thread's last-message time and marks it read for the sender, in one
 * transaction. The same clientMutationId sent twice (retry after a timeout) returns the stored message.
 */
export async function storeChatMessage(input: NewChatMessage): Promise<{ row: ChatMessageRow; created: boolean }> {
  const now = new Date();
  // The sender has read their own message: families and coaches get a read marker, staff do not.
  const readMarkers = [];
  if (input.senderAccountId) {
    readMarkers.push(
      prisma.chatReadMarker.upsert({
        where: { threadId_accountId: { threadId: input.threadId, accountId: input.senderAccountId } },
        create: { threadId: input.threadId, accountId: input.senderAccountId, lastReadAt: now },
        update: { lastReadAt: now },
      })
    );
  } else if (input.senderCoachId) {
    readMarkers.push(
      prisma.chatReadMarker.upsert({
        where: { threadId_coachId: { threadId: input.threadId, coachId: input.senderCoachId } },
        create: { threadId: input.threadId, coachId: input.senderCoachId, lastReadAt: now },
        update: { lastReadAt: now },
      })
    );
  }

  try {
    const [row] = await prisma.$transaction([
      prisma.chatMessage.create({
        data: {
          threadId: input.threadId,
          senderKind: input.senderKind,
          senderAccountId: input.senderAccountId ?? null,
          senderMemberId: input.senderMemberId ?? null,
          senderCoachId: input.senderCoachId ?? null,
          senderAdminId: input.senderAdminId ?? null,
          body: input.body,
          clientMutationId: input.clientMutationId ?? null,
          createdAt: now,
        },
        select: chatMessageSelect,
      }),
      prisma.chatThread.update({ where: { id: input.threadId }, data: { lastMessageAt: now } }),
      ...readMarkers,
    ]);
    return { row: row as ChatMessageRow, created: true };
  } catch (err) {
    if (
      input.clientMutationId &&
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      const existing = await prisma.chatMessage.findUnique({
        where: { clientMutationId: input.clientMutationId },
        select: chatMessageSelect,
      });
      if (existing && existing.threadId === input.threadId) return { row: existing, created: false };
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Push policy
// ---------------------------------------------------------------------------

const CHAT_TITLE: Record<MemberPushLocale, (from: string) => string> = {
  fr: (from) => `Message de ${from}`,
  en: (from) => `Message from ${from}`,
  ar: (from) => `رسالة من ${from}`,
};

export function chatPreview(body: string): string {
  const clean = body.replace(/\s+/g, " ").trim();
  return clean.length > PREVIEW_LENGTH ? `${clean.slice(0, PREVIEW_LENGTH)}...` : clean;
}

/**
 * Who is notified, after the response:
 * - family-coach thread: always the other side;
 * - group thread: families only when a coach or AQA writes; nobody for a family's message;
 * - coach threads: the other coach, or every other active coach in the room.
 */
export function scheduleChatPush(params: {
  thread: Pick<ChatThreadRow, "id" | "kind" | "groupId" | "memberId" | "coachId" | "coach2Id">;
  senderKind: "member" | "coach" | "staff";
  senderCoachId?: string;
  senderName: string;
  body: string;
  groupName?: string | null;
}): void {
  const { thread, senderKind, senderName } = params;
  const preview = chatPreview(params.body);
  const data = { type: "chat", threadId: thread.id };

  if (isCoachOnlyThread(thread.kind)) {
    const from = params.senderCoachId;
    if (senderKind !== "coach" || !from) return;
    runAfterResponse(async () => {
      const coachIds =
        thread.kind === "coaches"
          ? (await prisma.coach.findMany({ where: { active: true, id: { not: from } }, select: { id: true } })).map((c) => c.id)
          : [thread.coachId, thread.coach2Id].filter((id): id is string => Boolean(id) && id !== from);
      await sendCoachPushNotification({
        coachIds,
        title: thread.kind === "coaches" ? `Tous les coachs: ${senderName}` : `Message: ${senderName}`,
        body: preview,
        data,
      });
    });
    return;
  }

  if (thread.kind === "direct") {
    if (senderKind === "member" && thread.coachId) {
      const coachId = thread.coachId;
      runAfterResponse(() =>
        sendCoachPushNotification({ coachIds: [coachId], title: `Message: ${senderName}`, body: preview, data })
      );
    } else if (senderKind !== "member" && thread.memberId) {
      const memberId = thread.memberId;
      runAfterResponse(() =>
        sendMemberPush({
          memberIds: [memberId],
          build: (r) => ({ title: CHAT_TITLE[r.locale](senderName), body: preview, data }),
        })
      );
    }
    return;
  }

  if (thread.kind === "group" && thread.groupId && senderKind !== "member") {
    const title = params.groupName || "AQA";
    const groupId = thread.groupId;
    runAfterResponse(() =>
      sendMemberPush({
        ...groupAudience(groupId),
        build: () => ({ title, body: `${senderName}: ${preview}`, data }),
      })
    );
  }
}
