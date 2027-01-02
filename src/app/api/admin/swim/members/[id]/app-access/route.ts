import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { logAdminAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";
import { extractFirstName } from "@/lib/swim-groups";
import {
  formatInviteCode,
  memberAppInviteRequestSchema,
  normalizeMemberPhone,
} from "@/lib/member-contract";
import {
  MEMBER_INVITE_TTL_MS,
  buildMemberInviteMessage,
  buildMemberInviteWhatsAppUrl,
  generateInviteCode,
  hashInviteCode,
  relationForCategory,
} from "@/lib/member-auth";
import { endMemberSessions } from "@/lib/app-access";
import { MEMBERS_DOWNLOAD_PAGE_URL, membersDownload } from "@/lib/members-download";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

function fail(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

const phoneLabel = (phone: string | null) => (phone ? `phone ending ${phone.slice(-4)}` : "signed in by card");

/** App access status for one swimmer: linked phone accounts and the latest invite. */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  const { id } = await params;

  try {
    const member = await prisma.swimMember.findUnique({
      where: { id },
      select: {
        id: true,
        fullName: true,
        phone: true,
        appAccountLinks: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            relation: true,
            createdAt: true,
            account: { select: { phone: true, lastLoginAt: true, loginEnabled: true } },
          },
        },
        appInvites: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { phone: true, expiresAt: true, usedAt: true, createdAt: true },
        },
      },
    });
    if (!member) return fail("Swimmer not found", 404);

    return NextResponse.json(
      {
        memberId: member.id,
        suggestedPhone: normalizeMemberPhone(member.phone),
        links: member.appAccountLinks.map((link) => ({
          id: link.id,
          relation: link.relation,
          linkedAt: link.createdAt,
          phone: link.account.phone,
          lastLoginAt: link.account.lastLoginAt,
          loginEnabled: link.account.loginEnabled,
        })),
        latestInvite: member.appInvites[0] ?? null,
      },
      { headers: NO_STORE }
    );
  } catch (err) {
    logger.error("[admin/app-access] GET failed:", err);
    return fail("Failed to load app access", 500);
  }
}

/** Issues a new invite code (shown once) and expires the swimmer's earlier unused codes. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  const { id } = await params;

  const body = await request.json().catch(() => ({}));
  const parsed = memberAppInviteRequestSchema.safeParse(body ?? {});
  if (!parsed.success) return fail("Invalid request", 400);

  try {
    const member = await prisma.swimMember.findUnique({
      where: { id },
      select: { id: true, swimId: true, fullName: true, phone: true, category: true },
    });
    if (!member) return fail("Swimmer not found", 404);

    const phone = normalizeMemberPhone(parsed.data.phone || member.phone);
    if (!phone) return fail("Enter a valid phone number for this swimmer", 400);

    const code = generateInviteCode();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + MEMBER_INVITE_TTL_MS);
    const adminId = session.user?.id || null;

    await prisma.$transaction([
      prisma.memberInvite.updateMany({
        where: { memberId: member.id, usedAt: null, expiresAt: { gt: now } },
        data: { expiresAt: now },
      }),
      prisma.memberInvite.create({
        data: {
          memberId: member.id,
          phone,
          codeHash: hashInviteCode(code),
          relation: relationForCategory(member.category),
          expiresAt,
          createdByAdminId: adminId,
        },
        select: { id: true },
      }),
    ]);

    // The code itself is never logged.
    await logAdminAction(
      adminId,
      "MEMBER_APP_INVITE",
      member.id,
      `App invite for ${member.swimId}, phone ending ${phone.slice(-4)}`,
      getClientIp(request)
    );

    const formatted = formatInviteCode(code);
    const message = buildMemberInviteMessage(
      extractFirstName(member.fullName),
      formatted,
      membersDownload() ? MEMBERS_DOWNLOAD_PAGE_URL : undefined
    );
    return NextResponse.json(
      {
        code: formatted,
        phone,
        expiresAt,
        message,
        whatsappUrl: buildMemberInviteWhatsAppUrl(phone, message),
      },
      { headers: NO_STORE }
    );
  } catch (err) {
    logger.error("[admin/app-access] POST failed:", err);
    return fail("Failed to create the invite", 500);
  }
}

const phoneActionSchema = z.object({
  linkId: z.string().min(1),
  action: z.enum(["block", "unblock", "sign_out"]),
});

/** Blocks, unblocks or signs out one linked phone. It acts on the whole phone account, so on every swimmer it follows. */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  const { id } = await params;

  const parsed = phoneActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Invalid request", 400);
  const { linkId, action } = parsed.data;

  try {
    const link = await prisma.memberAccountLink.findFirst({
      where: { id: linkId, memberId: id },
      select: { accountId: true, account: { select: { phone: true } } },
    });
    if (!link) return fail("App access not found", 404);

    if (action === "sign_out") await endMemberSessions(link.accountId);
    else await prisma.memberAccount.update({ where: { id: link.accountId }, data: { loginEnabled: action === "unblock" } });

    await logAdminAction(
      session.user?.id || null,
      "MEMBER_APP_ACCESS_CHANGED",
      id,
      `${action}, ${phoneLabel(link.account.phone)}`,
      getClientIp(request)
    );
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (err) {
    logger.error("[admin/app-access] PATCH failed:", err);
    return fail("Failed to change app access", 500);
  }
}

/** Removes one phone account's access to this swimmer. With no swimmer left, its sessions end. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  const { id } = await params;
  const linkId = request.nextUrl.searchParams.get("linkId")?.trim();
  if (!linkId) return fail("linkId is required", 400);

  try {
    const link = await prisma.memberAccountLink.findFirst({
      where: { id: linkId, memberId: id },
      select: { id: true, accountId: true, account: { select: { phone: true } } },
    });
    if (!link) return fail("App access not found", 404);

    const remaining = await prisma.$transaction(async (tx) => {
      await tx.memberAccountLink.delete({ where: { id: link.id } });
      const left = await tx.memberAccountLink.count({ where: { accountId: link.accountId } });
      if (left === 0) {
        await tx.memberAuthSession.updateMany({
          where: { accountId: link.accountId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return left;
    });

    await logAdminAction(
      session.user?.id || null,
      "MEMBER_APP_ACCESS_REMOVED",
      id,
      `${phoneLabel(link.account.phone)}${remaining === 0 ? ", all sessions ended" : ""}`,
      getClientIp(request)
    );

    return NextResponse.json({ removed: true, sessionsRevoked: remaining === 0 }, { headers: NO_STORE });
  } catch (err) {
    logger.error("[admin/app-access] DELETE failed:", err);
    return fail("Failed to remove app access", 500);
  }
}
