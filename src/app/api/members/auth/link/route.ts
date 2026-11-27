import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { checkAndIncrement } from "@/lib/rate-limit";
import { memberLinkRequestSchema } from "@/lib/member-contract";
import {
  buildMemberAccountProfile,
  claimInvite,
  hashInviteCode,
  inviteRedeemSelect,
  isInviteSpent,
  memberAccountProfileSelect,
  memberError,
  memberJson,
  readJsonBody,
  requireMemberAuth,
} from "@/lib/member-auth";

export const dynamic = "force-dynamic";

/** Signed-in parent adds another child with that child's invite code (issued to the same phone). */
export async function POST(request: NextRequest) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;

  const { limited } = await checkAndIncrement(`member_link:${auth.accountId}`, {
    windowMs: 15 * 60_000,
    max: 10,
  });
  if (limited) return memberError("RATE_LIMITED", 429);

  const parsed = memberLinkRequestSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) return memberError("INVALID_CODE", 400);

  try {
    const [invite, account] = await Promise.all([
      prisma.memberInvite.findUnique({
        where: { codeHash: hashInviteCode(parsed.data.code) },
        select: inviteRedeemSelect,
      }),
      prisma.memberAccount.findUnique({
        where: { id: auth.accountId },
        select: memberAccountProfileSelect,
      }),
    ]);

    if (!account) return memberError("UNAUTHORIZED", 401);
    if (!account.loginEnabled) return memberError("ACCOUNT_DISABLED", 403);
    if (!invite) return memberError("INVALID_CODE", 401);
    // The account already proved this phone, so naming the mismatch reveals nothing new.
    if (invite.phone !== account.phone) return memberError("PHONE_MISMATCH", 403);
    if (isInviteSpent(invite, account.id)) return memberError("CODE_EXPIRED", 410);
    if (!(await claimInvite(prisma, invite, account.id))) return memberError("CODE_EXPIRED", 410);

    await prisma.memberAccountLink.upsert({
      where: { accountId_memberId: { accountId: account.id, memberId: invite.memberId } },
      create: { accountId: account.id, memberId: invite.memberId, relation: invite.relation },
      update: {},
    });

    return memberJson({
      account: buildMemberAccountProfile(account, { member: invite.member, relation: invite.relation }),
      linkedSwimmerId: invite.memberId,
    });
  } catch (err) {
    logger.error("[members/auth/link] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
