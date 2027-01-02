import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { checkAndIncrement } from "@/lib/rate-limit";
import { memberLinkRequestSchema } from "@/lib/member-contract";
import {
  buildMemberAccountProfile,
  claimInvite,
  claimSwimCard,
  hashInviteCode,
  inviteRedeemSelect,
  isInviteSpent,
  memberAccountProfileSelect,
  memberError,
  memberJson,
  readJsonBody,
  requireMemberAuth,
  tooManyCards,
} from "@/lib/member-auth";

export const dynamic = "force-dynamic";

/** Signed-in parent adds another child with that child's card, or with an invite code (issued to the same phone). */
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
  const draft = parsed.data;

  try {
    if ("cardToken" in draft) {
      if (await tooManyCards(request)) return memberError("RATE_LIMITED", 429);
      const readAccount = () =>
        prisma.memberAccount.findUnique({ where: { id: auth.accountId }, select: memberAccountProfileSelect });
      const before = await readAccount();
      if (!before) return memberError("UNAUTHORIZED", 401);
      if (!before.loginEnabled) return memberError("ACCOUNT_DISABLED", 403);
      const claim = await claimSwimCard(draft.cardToken, { accountId: auth.accountId });
      if (!claim.ok) return memberError(claim.error, claim.status);
      return memberJson({
        account: buildMemberAccountProfile((await readAccount()) ?? before),
        linkedSwimmerId: claim.data.memberId,
      });
    }

    const [invite, account] = await Promise.all([
      prisma.memberInvite.findUnique({
        where: { codeHash: hashInviteCode(draft.code) },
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
    // An account opened by a card has no phone to compare: staff gave it the code.
    if (account.phone && invite.phone !== account.phone) return memberError("PHONE_MISMATCH", 403);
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
