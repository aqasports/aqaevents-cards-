import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdminSession } from "@/lib/api-auth";
import { logger } from "@/lib/logger";
import { swimmerAccess } from "@/lib/app-access";

export const dynamic = "force-dynamic";

/** Every swimmer with the state of its AQA Members access. Invites and changes go through members/[id]/app-access. */
export async function GET() {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  try {
    const members = await prisma.swimMember.findMany({
      // A swimmer that declined its group is listed only while a phone is still linked.
      where: { OR: [{ groupStatus: { not: "rejected" } }, { appAccountLinks: { some: {} } }] },
      orderBy: { fullName: "asc" },
      select: {
        id: true,
        swimId: true,
        fullName: true,
        phone: true,
        appAccountLinks: {
          select: {
            account: {
              select: {
                loginEnabled: true,
                lastLoginAt: true,
                sessions: {
                  where: { revokedAt: null },
                  orderBy: { lastUsedAt: "desc" },
                  take: 10,
                  select: { lastUsedAt: true, expiresAt: true, pushToken: true },
                },
              },
            },
          },
        },
        appInvites: { orderBy: { createdAt: "desc" }, take: 1, select: { usedAt: true, expiresAt: true } },
      },
    });

    return NextResponse.json(
      {
        swimmers: members.map(({ appAccountLinks, appInvites, ...member }) => ({
          ...member,
          ...swimmerAccess(appAccountLinks.map((link) => link.account), appInvites[0] ?? null),
        })),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    logger.error("[admin/member-app] GET failed:", err);
    return NextResponse.json({ error: "FAILED" }, { status: 500 });
  }
}
