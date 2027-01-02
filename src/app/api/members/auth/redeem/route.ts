import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { checkAndIncrement, getClientIp, refundAttempt } from "@/lib/rate-limit";
import { memberRedeemRequestSchema, normalizeMemberPhone } from "@/lib/member-contract";
import {
  buildMemberAccountProfile,
  claimInvite,
  createMemberAuthSession,
  hashInviteCode,
  hashMemberDeviceKey,
  inviteRedeemSelect,
  isInviteSpent,
  memberAccountProfileSelect,
  memberError,
  memberJson,
  readJsonBody,
} from "@/lib/member-auth";

export const dynamic = "force-dynamic";

/**
 * First sign-in on a device: phone number + invite code issued by staff in the ERP.
 * Creates the phone account if needed, links the swimmer and opens a device session.
 * Steps are ordered so a retry after a phone-side timeout succeeds instead of failing.
 */
export async function POST(request: NextRequest) {
  // Counted before the check so parallel guesses all count, and given back on success: families
  // sharing the club Wi-Fi only use up the limit with wrong codes.
  const limitKey = `member_redeem:${getClientIp(request)}`;
  const { limited } = await checkAndIncrement(limitKey, {
    windowMs: 15 * 60_000,
    max: 10,
  });
  if (limited) return memberError("RATE_LIMITED", 429);

  const parsed = memberRedeemRequestSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    const codeIssue = parsed.error.issues.some((issue) => issue.path[0] === "code");
    return memberError(codeIssue ? "INVALID_CODE" : "INVALID_REQUEST", 400);
  }
  const phone = normalizeMemberPhone(parsed.data.phone);
  if (!phone) return memberError("INVALID_PHONE", 400);

  try {
    const invite = await prisma.memberInvite.findUnique({
      where: { codeHash: hashInviteCode(parsed.data.code) },
      select: inviteRedeemSelect,
    });
    // Unknown code and wrong phone get the same answer, so a reply never confirms that a code exists.
    if (!invite || invite.phone !== phone) return memberError("INVALID_CODE", 401);
    if (invite.expiresAt <= new Date()) return memberError("CODE_EXPIRED", 410);

    const now = new Date();
    const { deviceKey } = parsed.data;
    const account = await prisma.memberAccount.upsert({
      where: { phone },
      create: { phone, lastLoginAt: now },
      update: { lastLoginAt: now },
      select: memberAccountProfileSelect,
    });
    if (!account.loginEnabled) return memberError("ACCOUNT_DISABLED", 403);
    if (isInviteSpent(invite, account.id, now)) return memberError("CODE_EXPIRED", 410);
    if (!(await claimInvite(prisma, invite, account.id))) return memberError("CODE_EXPIRED", 410);

    // Independent writes, both safe to repeat: run them together to save a round trip.
    const [, , session] = await Promise.all([
      prisma.memberAccountLink.upsert({
        where: { accountId_memberId: { accountId: account.id, memberId: invite.memberId } },
        create: { accountId: account.id, memberId: invite.memberId, relation: invite.relation },
        update: {},
      }),
      // Only now that the code is accepted: this phone may later come back by scanning its card.
      deviceKey
        ? prisma.memberAccount.update({
            where: { id: account.id },
            data: { deviceKeyHash: hashMemberDeviceKey(deviceKey) },
            select: { id: true },
          })
        : null,
      createMemberAuthSession(prisma, account.id, {
        platform: parsed.data.platform,
        deviceLabel: parsed.data.deviceLabel,
        appVersion: parsed.data.appVersion,
      }),
      refundAttempt(limitKey),
    ]);

    return memberJson({
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      expiresIn: session.expiresIn,
      account: buildMemberAccountProfile(account, { member: invite.member, relation: invite.relation }),
      linkedSwimmerId: invite.memberId,
    });
  } catch (err) {
    logger.error("[members/auth/redeem] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
