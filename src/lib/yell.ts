/** YELL: one short message from a coach to everybody, shown as a banner in the apps for 3 days. */
import { Prisma, type CoachYell } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { FeedError, type FeedViewer } from "@/lib/feed";
import { coachPhotoUrl } from "@/lib/media-host";
import { coachThreadsEnabled } from "@/lib/member-chat";
import { sendCoachPushNotification } from "@/lib/coach-push";
import { runAfterResponse, sendMemberPush, type MemberPushLocale } from "@/lib/member-push";
import { YELL_PER_DAY, YELL_VISIBLE_MS, type Yell, type YellAudience, type YellRequest, type YellsResponse } from "@/lib/feed-contract";

/** Midnight in Algeria (UTC+1 all year). */
export function algiersDayStart(now = new Date()): Date {
  const day = new Date(now.getTime() + 60 * 60_000).toISOString().slice(0, 10);
  return new Date(`${day}T00:00:00+01:00`);
}

function toYell(
  row: CoachYell,
  coach: { name: string; photoPublicId: string | null; photoVersion: number | null } | undefined,
  viewer: FeedViewer
): Yell {
  const mine = viewer.kind === "coach" && row.coachId === viewer.coachId;
  return {
    id: row.id,
    coachId: row.coachId,
    coachName: coach?.name ?? "Coach",
    photoUrl: coachPhotoUrl(coach),
    audience: row.audience as YellAudience,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    mine,
    canReply: viewer.kind === "coach" ? !mine : coachThreadsEnabled(),
  };
}

/** The YELLs of the last 3 days for this reader, newest first. A coach also sees their own to families. */
export async function loadYells(viewer: FeedViewer, isAssistant = false): Promise<YellsResponse> {
  const now = new Date();
  const forReader: Prisma.CoachYellWhereInput =
    viewer.kind === "coach"
      ? { OR: [{ audience: { in: ["all", "coaches"] } }, { coachId: viewer.coachId }] }
      : { audience: { in: ["all", "families"] } };
  const [rows, coaches, sentToday] = await Promise.all([
    prisma.coachYell.findMany({
      where: { hiddenAt: null, createdAt: { gt: new Date(now.getTime() - YELL_VISIBLE_MS) }, ...forReader },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.coach.findMany({ select: { id: true, name: true, photoPublicId: true, photoVersion: true } }),
    viewer.kind === "coach" && !isAssistant
      ? prisma.coachYell.count({ where: { coachId: viewer.coachId, createdAt: { gte: algiersDayStart(now) } } })
      : YELL_PER_DAY,
  ]);
  const byId = new Map(coaches.map((c) => [c.id, c]));
  return {
    yells: rows.map((row) => toYell(row, byId.get(row.coachId), viewer)),
    left: Math.max(0, YELL_PER_DAY - sentToday),
  };
}

const PUSH_TITLE: Record<MemberPushLocale, (name: string) => string> = {
  fr: (name) => `YELL de ${name}`,
  en: (name) => `YELL from ${name}`,
  ar: (name) => `نداء من ${name}`,
};

/** Stores and notifies once per id. A removed YELL still counts for the day, so 3 is really 3. */
export async function sendYell(
  coach: { id: string; name: string; photoPublicId: string | null; photoVersion: number | null },
  input: YellRequest
): Promise<{ yell: Yell; created: boolean } | "DAILY_LIMIT"> {
  const viewer: FeedViewer = { kind: "coach", coachId: coach.id };
  const stored = await prisma.coachYell.findUnique({ where: { id: input.id } });
  if (stored) {
    if (stored.coachId !== coach.id) throw new FeedError("INVALID_REQUEST", 409);
    return { yell: toYell(stored, coach, viewer), created: false };
  }
  // shortcut: two phones of the same coach sending at the same instant could pass the count together.
  const sentToday = await prisma.coachYell.count({ where: { coachId: coach.id, createdAt: { gte: algiersDayStart() } } });
  if (sentToday >= YELL_PER_DAY) return "DAILY_LIMIT";

  const row = await prisma.coachYell.create({
    data: { id: input.id, coachId: coach.id, audience: input.audience, body: input.body },
  });
  const data = { type: "yell", yellId: row.id };
  runAfterResponse(async () => {
    const coaches =
      row.audience === "families"
        ? []
        : await prisma.coach.findMany({ where: { active: true, id: { not: coach.id } }, select: { id: true } });
    await Promise.all([
      coaches.length
        ? sendCoachPushNotification({ coachIds: coaches.map((c) => c.id), title: PUSH_TITLE.fr(coach.name), body: row.body, data })
        : null,
      row.audience === "coaches"
        ? null
        : sendMemberPush({ linkWhere: {}, build: (r) => ({ title: PUSH_TITLE[r.locale](coach.name), body: row.body, data }) }),
    ]);
  });
  return { yell: toYell(row, coach, viewer), created: true };
}

/** The sender takes their YELL back. */
export async function removeYell(coachId: string, id: string): Promise<void> {
  const { count } = await prisma.coachYell.updateMany({ where: { id, coachId, hiddenAt: null }, data: { hiddenAt: new Date() } });
  if (count !== 1) throw new FeedError("NOT_FOUND", 404);
}

/** Opens the private conversation between a family and the coach whose YELL it can read. */
export async function openFamilyReply(accountId: string, yellId: string): Promise<string> {
  if (!coachThreadsEnabled()) throw new FeedError("NOT_FOUND", 404);
  const [yell, link] = await Promise.all([
    prisma.coachYell.findFirst({
      where: {
        id: yellId,
        hiddenAt: null,
        audience: { in: ["all", "families"] },
        createdAt: { gt: new Date(Date.now() - YELL_VISIBLE_MS) },
      },
      select: { coachId: true },
    }),
    prisma.memberAccountLink.findFirst({
      where: { accountId, account: { loginEnabled: true } },
      orderBy: { createdAt: "asc" },
      select: { memberId: true },
    }),
  ]);
  if (!yell || !link) throw new FeedError("NOT_FOUND", 404);
  const thread = await prisma.chatThread.upsert({
    where: { memberId_coachId: { memberId: link.memberId, coachId: yell.coachId } },
    create: { kind: "direct", memberId: link.memberId, coachId: yell.coachId },
    update: {},
    select: { id: true },
  });
  return thread.id;
}
