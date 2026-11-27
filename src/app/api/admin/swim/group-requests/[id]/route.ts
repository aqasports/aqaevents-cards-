import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { decodeMemberGroupIds } from "@/lib/swim-groups";
import { groupIdsAfterRequest } from "@/lib/swim-group-requests";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/** One request, with the groups the swimmer would have once it is applied (pre-fills the ERP form). */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  const { id } = await params;

  try {
    const row = await prisma.swimGroupChangeRequest.findUnique({
      where: { id },
      select: {
        id: true,
        kind: true,
        fromGroupId: true,
        toGroupId: true,
        status: true,
        note: true,
        createdAt: true,
        member: { select: { id: true, swimId: true, groupId: true, notes: true } },
        toGroup: { select: { name: true } },
      },
    });
    if (!row) return NextResponse.json({ error: "Request not found" }, { status: 404, headers: NO_STORE });

    const currentGroupIds = decodeMemberGroupIds(row.member.notes, row.member.groupId);
    return NextResponse.json(
      {
        id: row.id,
        kind: row.kind,
        status: row.status,
        note: row.note,
        createdAt: row.createdAt,
        memberId: row.member.id,
        swimId: row.member.swimId,
        fromGroupId: row.fromGroupId,
        toGroupId: row.toGroupId,
        toGroupName: row.toGroup.name,
        currentGroupIds,
        proposedGroupIds: groupIdsAfterRequest(row, currentGroupIds),
      },
      { headers: NO_STORE }
    );
  } catch (err) {
    logger.error("[admin/group-requests/id] GET failed:", err);
    return NextResponse.json({ error: "Failed to load the request" }, { status: 500, headers: NO_STORE });
  }
}
