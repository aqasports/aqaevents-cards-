import { after } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { decodeMemberGroupIds, extractFirstName } from "@/lib/swim-groups";

/**
 * Event-driven push notifications to members-app phones through the Expo push API.
 * No timers and no receipt polling: tickets returned by the send call are the only feedback used.
 */

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
export const MEMBER_PUSH_CHANNEL_ID = "aqa-swim-members";
// Expo accepts at most 100 messages per request.
const EXPO_BATCH_SIZE = 100;

export type MemberPushLocale = "fr" | "en" | "ar";

export interface MemberPushRecipient {
  locale: MemberPushLocale;
  /** First name of the linked swimmer the push is about ("" when unknown). */
  firstName: string;
  swimmerId: string;
}

export interface MemberPushContent {
  title: string;
  body: string;
  data?: Record<string, string>;
}

function toLocale(value: string | null | undefined): MemberPushLocale {
  return value === "en" || value === "ar" ? value : "fr";
}

export interface MemberPushLinkedSwimmer {
  memberId: string;
  category: string;
  groupId: string | null;
  notes: string | null;
}

/**
 * Sends one notification per phone, written in that account's language. Recipients are the accounts
 * linked to `memberIds`, or to swimmers matching `linkWhere` (for audiences such as "everyone" or a
 * category); `accept` can refine the choice in code (for example secondary groups kept in notes).
 * Never throws, so a push problem never fails the action that triggered it.
 * Returns the number of phones Expo accepted the notification for.
 */
export async function sendMemberPush(params: {
  memberIds?: string[];
  linkWhere?: Prisma.MemberAccountLinkWhereInput;
  accept?: (swimmers: MemberPushLinkedSwimmer[]) => boolean;
  build: (recipient: MemberPushRecipient) => MemberPushContent;
}): Promise<number> {
  let linkWhere: Prisma.MemberAccountLinkWhereInput;
  if (params.linkWhere) {
    linkWhere = params.linkWhere;
  } else {
    const memberIds = Array.from(new Set((params.memberIds ?? []).filter(Boolean)));
    if (memberIds.length === 0) return 0;
    linkWhere = { memberId: { in: memberIds } };
  }

  try {
    const sessions = await prisma.memberAuthSession.findMany({
      where: {
        revokedAt: null,
        expiresAt: { gt: new Date() },
        pushToken: { not: null },
        account: { loginEnabled: true, links: { some: linkWhere } },
      },
      select: {
        pushToken: true,
        account: {
          select: {
            locale: true,
            links: {
              where: linkWhere,
              orderBy: { createdAt: "asc" },
              select: {
                memberId: true,
                member: { select: { fullName: true, category: true, groupId: true, notes: true } },
              },
            },
          },
        },
      },
    });

    const seen = new Set<string>();
    const messages: Array<Record<string, unknown> & { to: string }> = [];
    for (const session of sessions) {
      const token = session.pushToken?.trim();
      if (!token || seen.has(token)) continue;
      if (
        params.accept &&
        !params.accept(
          session.account.links.map((l) => ({
            memberId: l.memberId,
            category: l.member.category,
            groupId: l.member.groupId,
            notes: l.member.notes,
          }))
        )
      ) {
        continue;
      }
      seen.add(token);
      const link = session.account.links[0];
      const content = params.build({
        locale: toLocale(session.account.locale),
        firstName: extractFirstName(link?.member.fullName),
        swimmerId: link?.memberId ?? "",
      });
      messages.push({
        to: token,
        sound: "default",
        channelId: MEMBER_PUSH_CHANNEL_ID,
        title: content.title,
        body: content.body,
        data: content.data ?? {},
      });
    }
    if (messages.length === 0) return 0;

    const headers: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": "application/json",
    };
    if (process.env.EXPO_ACCESS_TOKEN) {
      headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
    }

    let accepted = 0;
    const unregistered: string[] = [];
    for (let i = 0; i < messages.length; i += EXPO_BATCH_SIZE) {
      const batch = messages.slice(i, i + EXPO_BATCH_SIZE);
      try {
        const res = await fetch(EXPO_PUSH_URL, { method: "POST", headers, body: JSON.stringify(batch) });
        if (!res.ok) {
          logger.warn(`[member-push] Expo push returned HTTP ${res.status}`);
          continue;
        }
        const json = (await res.json().catch(() => null)) as { data?: unknown } | null;
        const tickets = Array.isArray(json?.data) ? (json.data as Array<Record<string, unknown>>) : [];
        batch.forEach((message, idx) => {
          const ticket = tickets[idx];
          if (ticket?.status === "ok") {
            accepted += 1;
          } else if ((ticket?.details as { error?: string } | undefined)?.error === "DeviceNotRegistered") {
            unregistered.push(message.to);
          }
        });
      } catch (err) {
        logger.warn("[member-push] Expo push request failed:", err);
      }
    }

    // The app was removed from these phones: stop sending to them.
    if (unregistered.length > 0) {
      await prisma.memberAuthSession
        .updateMany({ where: { pushToken: { in: unregistered } }, data: { pushToken: null } })
        .catch((err: unknown) => logger.warn("[member-push] token cleanup failed:", err));
    }

    return accepted;
  } catch (err) {
    logger.warn("[member-push] sendMemberPush failed:", err);
    return 0;
  }
}

// ---------------------------------------------------------------------------
// Messages (fr, en, ar; Western digits only)
// ---------------------------------------------------------------------------

const PROGRESS_TEXT: Record<MemberPushLocale, { title: string; named: (n: string) => string; unnamed: string }> = {
  fr: {
    title: "Nouvelle évaluation",
    named: (n) => `L'entraîneur a mis à jour la progression de ${n}.`,
    unnamed: "L'entraîneur a mis à jour la progression.",
  },
  en: {
    title: "New evaluation",
    named: (n) => `The coach updated ${n}'s progress.`,
    unnamed: "The coach updated the progress.",
  },
  ar: {
    title: "تقييم جديد",
    named: (n) => `حدّث المدرب تقدم ${n}.`,
    unnamed: "حدّث المدرب التقدم.",
  },
};

const TEST_TEXT: Record<MemberPushLocale, string> = {
  fr: "Notification de test : les notifications fonctionnent sur ce téléphone.",
  en: "Test notification: notifications work on this phone.",
  ar: "إشعار تجريبي: الإشعارات تعمل على هذا الهاتف.",
};

export function buildProgressPushContent(recipient: MemberPushRecipient): MemberPushContent {
  const text = PROGRESS_TEXT[recipient.locale];
  return {
    title: text.title,
    body: recipient.firstName ? text.named(recipient.firstName) : text.unnamed,
    data: { type: "progress", swimmerId: recipient.swimmerId },
  };
}

export function buildTestPushContent(recipient: MemberPushRecipient): MemberPushContent {
  return { title: "AQA Swim", body: TEST_TEXT[recipient.locale], data: { type: "test" } };
}

const GROUP_DECISION_TEXT: Record<
  MemberPushLocale,
  {
    approvedTitle: string;
    approved: (name: string, group: string) => string;
    rejectedTitle: string;
    rejected: (name: string) => string;
  }
> = {
  fr: {
    approvedTitle: "Demande de groupe acceptée",
    approved: (n, g) => (n ? `${n} rejoint le groupe ${g}.` : `Le changement vers le groupe ${g} est accepté.`),
    rejectedTitle: "Demande de groupe non retenue",
    rejected: (n) =>
      n
        ? `La demande pour ${n} n'a pas été retenue. Voir le message dans l'application.`
        : "La demande n'a pas été retenue. Voir le message dans l'application.",
  },
  en: {
    approvedTitle: "Group request approved",
    approved: (n, g) => (n ? `${n} joins the ${g} group.` : `The change to the ${g} group is approved.`),
    rejectedTitle: "Group request not approved",
    rejected: (n) =>
      n
        ? `The request for ${n} was not approved. See the message in the app.`
        : "The request was not approved. See the message in the app.",
  },
  ar: {
    approvedTitle: "تم قبول طلب المجموعة",
    approved: (n, g) => (n ? `${n} ينضم إلى مجموعة ${g}.` : `تم قبول الانتقال إلى مجموعة ${g}.`),
    rejectedTitle: "لم يتم قبول طلب المجموعة",
    rejected: (n) =>
      n ? `لم يتم قبول الطلب الخاص بـ ${n}. اطلع على الرسالة في التطبيق.` : "لم يتم قبول الطلب. اطلع على الرسالة في التطبيق.",
  },
};

export function buildGroupDecisionPushContent(decision: "approved" | "rejected", groupName: string) {
  return (recipient: MemberPushRecipient): MemberPushContent => {
    const text = GROUP_DECISION_TEXT[recipient.locale];
    return decision === "approved"
      ? {
          title: text.approvedTitle,
          body: text.approved(recipient.firstName, groupName),
          data: { type: "group_request", swimmerId: recipient.swimmerId },
        }
      : {
          title: text.rejectedTitle,
          body: text.rejected(recipient.firstName),
          data: { type: "group_request", swimmerId: recipient.swimmerId },
        };
  };
}

export function sendMemberProgressPush(memberId: string): Promise<number> {
  return sendMemberPush({ memberIds: [memberId], build: buildProgressPushContent });
}

export function sendMemberTestPush(memberId: string): Promise<number> {
  return sendMemberPush({ memberIds: [memberId], build: buildTestPushContent });
}

/**
 * Runs a push after the response has gone out (Next.js after(), kept alive by Netlify waitUntil),
 * so the person who triggered it does not wait. Outside a request it runs in the background.
 */
export function runAfterResponse(task: () => Promise<unknown>): void {
  const wrapped = async () => {
    await task();
  };
  try {
    after(wrapped);
  } catch {
    void wrapped();
  }
}

/** "New evaluation" push, sent after the coach's response. */
export function scheduleMemberProgressPush(memberId: string): void {
  runAfterResponse(() => sendMemberProgressPush(memberId));
}

/**
 * Families of a group: primary group in SQL; secondary groups live in the [GROUPS:...] notes tag
 * and are checked in code (a stale tag without the primary group does not count).
 */
export function groupAudience(groupId: string) {
  return {
    linkWhere: { member: { OR: [{ groupId }, { notes: { contains: groupId } }] } } satisfies Prisma.MemberAccountLinkWhereInput,
    accept: (swimmers: MemberPushLinkedSwimmer[]) =>
      swimmers.some((s) => decodeMemberGroupIds(s.notes, s.groupId).includes(groupId)),
  };
}

const NEWS_TITLE: Record<MemberPushLocale, string> = {
  fr: "Actualité AQA",
  en: "AQA news",
  ar: "أخبار AQA",
};

/** News push: the post title in the account language (Arabic version when there is one). */
export function buildNewsPushContent(post: { id: string; title: string; titleAr: string | null }) {
  return (recipient: MemberPushRecipient): MemberPushContent => ({
    title: NEWS_TITLE[recipient.locale],
    body: recipient.locale === "ar" && post.titleAr ? post.titleAr : post.title,
    data: { type: "news", postId: post.id },
  });
}

/** Phones of the families a news post is for: everyone, one category, or one group. */
export function sendNewsPush(post: {
  id: string;
  title: string;
  titleAr: string | null;
  audience: string;
  audienceValue: string | null;
}): Promise<number> {
  const build = buildNewsPushContent(post);
  if (post.audience === "category" && post.audienceValue) {
    return sendMemberPush({ linkWhere: { member: { category: post.audienceValue } }, build });
  }
  if (post.audience === "group" && post.audienceValue) {
    return sendMemberPush({ ...groupAudience(post.audienceValue), build });
  }
  if (post.audience === "all") return sendMemberPush({ linkWhere: {}, build });
  return Promise.resolve(0);
}

/** News push, sent after the staff member's response. */
export function scheduleNewsPush(post: Parameters<typeof sendNewsPush>[0]): void {
  runAfterResponse(() => sendNewsPush(post));
}

/** Group request answer push, sent after the staff member's response. */
export function scheduleGroupDecisionPush(
  memberId: string,
  decision: "approved" | "rejected",
  groupName: string
): void {
  runAfterResponse(() =>
    sendMemberPush({ memberIds: [memberId], build: buildGroupDecisionPushContent(decision, groupName) })
  );
}

type MemberRequestKind = "payment" | "upgrade";

/** Title and text by language, request kind and answer. */
const MEMBER_REQUEST_TEXT: Record<
  MemberPushLocale,
  Record<MemberRequestKind, Record<"approved" | "rejected", { title: string; body: (name: string) => string }>>
> = {
  fr: {
    payment: {
      approved: { title: "Paiement enregistré", body: (n) => (n ? `Merci, le paiement de ${n} est enregistré.` : "Merci, votre paiement est enregistré.") },
      rejected: { title: "Paiement non confirmé", body: () => "L'équipe n'a pas pu confirmer ce paiement. Voir le message dans l'application." },
    },
    upgrade: {
      approved: { title: "Nouvelle formule active", body: (n) => (n ? `La nouvelle formule de ${n} est active.` : "La nouvelle formule est active.") },
      rejected: { title: "Changement de formule non retenu", body: () => "La demande n'a pas été retenue. Voir le message dans l'application." },
    },
  },
  en: {
    payment: {
      approved: { title: "Payment recorded", body: (n) => (n ? `Thank you, the payment for ${n} is recorded.` : "Thank you, your payment is recorded.") },
      rejected: { title: "Payment not confirmed", body: () => "The team could not confirm this payment. See the message in the app." },
    },
    upgrade: {
      approved: { title: "New plan active", body: (n) => (n ? `The new plan for ${n} is active.` : "The new plan is active.") },
      rejected: { title: "Plan change not approved", body: () => "The request was not approved. See the message in the app." },
    },
  },
  ar: {
    payment: {
      approved: { title: "تم تسجيل الدفع", body: (n) => (n ? `شكراً، تم تسجيل دفع ${n}.` : "شكراً، تم تسجيل الدفع.") },
      rejected: { title: "لم يتم تأكيد الدفع", body: () => "لم يتمكن الفريق من تأكيد هذا الدفع. اطلع على الرسالة في التطبيق." },
    },
    upgrade: {
      approved: { title: "تم تفعيل الصيغة الجديدة", body: (n) => (n ? `الصيغة الجديدة الخاصة بـ ${n} مفعلة.` : "الصيغة الجديدة مفعلة.") },
      rejected: { title: "لم يتم قبول تغيير الصيغة", body: () => "لم يتم قبول الطلب. اطلع على الرسالة في التطبيق." },
    },
  },
};

export function buildMemberRequestPushContent(kind: MemberRequestKind, decision: "approved" | "rejected") {
  return (recipient: MemberPushRecipient): MemberPushContent => {
    const text = MEMBER_REQUEST_TEXT[recipient.locale][kind][decision];
    return {
      title: text.title,
      body: text.body(recipient.firstName),
      data: { type: "member_request", swimmerId: recipient.swimmerId },
    };
  };
}

/** Payment or plan request answer push, sent after the staff member's response. */
export function scheduleMemberRequestPush(memberId: string, kind: MemberRequestKind, decision: "approved" | "rejected"): void {
  runAfterResponse(() => sendMemberPush({ memberIds: [memberId], build: buildMemberRequestPushContent(kind, decision) }));
}
