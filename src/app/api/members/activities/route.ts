import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { checkAndIncrement } from "@/lib/rate-limit";
import { memberActivityInterestRequestSchema } from "@/lib/member-contract";
import { memberError, memberJson, readJsonBody, requireMemberAuth } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

const TITLE_PREFIX = "Intérêt : ";

/** Name staff see on the request. The swim ID keeps two children of one phone apart. */
const requester = (s: { fullName: string; swimId: string }) => `${s.fullName} (${s.swimId})`;

const accountSelect = {
  phone: true,
  loginEnabled: true,
  links: { select: { member: { select: { id: true, fullName: true, swimId: true, phone: true } } } },
} as const;

/** Sea activities open today, and which of the family's swimmers already asked about each. */
export async function GET(request: NextRequest) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;

  try {
    const [account, activities] = await Promise.all([
      prisma.memberAccount.findUnique({ where: { id: auth.accountId }, select: accountSelect }),
      prisma.activity.findMany({
        where: { active: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true, description: true, places: true, duration: true, imageUrl: true },
      }),
    ]);
    if (!account) return memberError("UNAUTHORIZED", 401);
    if (!account.loginEnabled) return memberError("ACCOUNT_DISABLED", 403);

    const asked = await prisma.activityProposal.findMany({
      where: {
        userName: { in: account.links.map(({ member }) => requester(member)) },
        status: "pending",
        title: { startsWith: TITLE_PREFIX },
      },
      select: { title: true, userName: true },
    });
    return memberJson({
      activities: activities.map((a) => ({
        ...a,
        interestedSwimmerIds: account.links
          .filter(({ member }) =>
            asked.some((p) => p.title === TITLE_PREFIX + a.name && p.userName === requester(member))
          )
          .map(({ member }) => member.id),
      })),
    });
  } catch (err) {
    logger.error("[members/activities] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}

/** "I'm interested": lands in the ERP's activity proposals, which staff already follow. Books nothing. */
export async function POST(request: NextRequest) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;

  const parsed = memberActivityInterestRequestSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) return memberError("INVALID_REQUEST", 400);
  const { activityId, swimmerId } = parsed.data;

  const { limited } = await checkAndIncrement(`member_activity_interest:${auth.accountId}`, {
    windowMs: 24 * 60 * 60_000,
    max: 20,
  });
  if (limited) return memberError("RATE_LIMITED", 429);

  try {
    const [account, activity] = await Promise.all([
      prisma.memberAccount.findUnique({ where: { id: auth.accountId }, select: accountSelect }),
      prisma.activity.findFirst({ where: { id: activityId, active: true }, select: { name: true } }),
    ]);
    if (!account) return memberError("UNAUTHORIZED", 401);
    if (!account.loginEnabled) return memberError("ACCOUNT_DISABLED", 403);
    const swimmer = account.links.find(({ member }) => member.id === swimmerId)?.member;
    if (!swimmer || !activity) return memberError("NOT_FOUND", 404);

    const interest = {
      title: TITLE_PREFIX + activity.name,
      userName: requester(swimmer),
      status: "pending",
    };
    // Asked twice (a retry after a lost reply): one request for staff.
    if (!(await prisma.activityProposal.findFirst({ where: interest, select: { id: true } }))) {
      await prisma.activityProposal.create({
        data: {
          ...interest,
          // An account opened by a card has no number: staff call the one on the swimmer's file.
          userPhone: account.phone ?? swimmer.phone,
          description: `Demande envoyée depuis l'application membres : ${requester(swimmer)} est intéressé(e) par l'activité « ${activity.name} ». À rappeler.`,
        },
      });
    }
    return memberJson({ ok: true }, 201);
  } catch (err) {
    logger.error("[members/activities] interest failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
