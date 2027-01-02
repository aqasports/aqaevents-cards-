import type { NextRequest } from "next/server";
import { logger } from "@/lib/logger";
import { checkAndIncrement, getClientIp, refundAttempt } from "@/lib/rate-limit";
import { memberCardSignInRequestSchema } from "@/lib/member-contract";
import { claimSwimCard, hashMemberDeviceKey, memberError, openMemberSession, readJsonBody, tooManyCards } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

/** Sign-in by scanning a PVC swim card. Safe to repeat from the same phone after a lost reply. */
export async function POST(request: NextRequest) {
  const limitKey = `member_card:${getClientIp(request)}`;
  const { limited } = await checkAndIncrement(limitKey, { windowMs: 15 * 60_000, max: 10 });
  if (limited) return memberError("RATE_LIMITED", 429);

  const parsed = memberCardSignInRequestSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) return memberError("INVALID_CARD", 400);
  if (await tooManyCards(request)) return memberError("RATE_LIMITED", 429);

  try {
    const claim = await claimSwimCard(parsed.data.cardToken, {
      deviceKeyHash: hashMemberDeviceKey(parsed.data.deviceKey),
    });
    if (!claim.ok) return memberError(claim.error, claim.status);
    // Families sharing the club Wi-Fi only use up the limit with refused cards.
    const [response] = await Promise.all([openMemberSession(claim.data, parsed.data), refundAttempt(limitKey)]);
    return response;
  } catch (err) {
    logger.error("[members/auth/card] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
