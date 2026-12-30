import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { memberGroupStatus } from "@/lib/member-home";
import { memberGroupResponseRequestSchema } from "@/lib/member-contract";
import { memberError, memberJson, readJsonBody, requireMemberAuth } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

/**
 * Accept or decline a group proposed by staff. Same writes as the public profile page
 * (src/app/api/public/swim/member/[swimId]/route.ts, actions "accept" and "reject"):
 * declining also creates the waiting-list lead used for re-inscription.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!id || id.length > 64) return memberError("NOT_FOUND", 404);

  const parsed = memberGroupResponseRequestSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) return memberError("INVALID_REQUEST", 400);

  try {
    const member = await prisma.swimMember.findFirst({
      where: { id, appAccountLinks: { some: { accountId: auth.accountId } } },
      select: {
        id: true,
        swimId: true,
        groupStatus: true,
        groupId: true,
        notes: true,
        fullName: true,
        phone: true,
        email: true,
        category: true,
        level: true,
        formula: true,
        duration: true,
      },
    });
    if (!member) return memberError("NOT_FOUND", 404);
    if (memberGroupStatus(member) !== "proposed") return memberError("NOTHING_TO_ANSWER", 409);

    if (parsed.data.accept) {
      await prisma.swimMember.update({ where: { id: member.id }, data: { groupStatus: "accepted" } });
      return memberJson({ groupStatus: "accepted" });
    }

    const reason = parsed.data.reason || null;
    await Promise.all([
      prisma.swimMember.update({
        where: { id: member.id },
        data: { groupStatus: "rejected", rejectionReason: reason },
      }),
      prisma.swimLead.create({
        data: {
          fullName: member.fullName,
          phone: member.phone,
          email: member.email,
          category: member.category,
          level: member.level,
          formula: member.formula,
          duration: member.duration,
          preferredDays: null,
          notes: `Re-inscription request from ${member.swimId} (rejected proposed group in the members app: ${reason || "schedule mismatch"})`,
          status: "pending",
        },
      }),
    ]);
    return memberJson({ groupStatus: "rejected" });
  } catch (err) {
    logger.error("[members/swimmers/group-response] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
