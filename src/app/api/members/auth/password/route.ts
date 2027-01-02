import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { checkAndIncrement, getClientIp, refundAttempt } from "@/lib/rate-limit";
import {
  memberPasswordSetRequestSchema,
  memberPasswordSignInRequestSchema,
  normalizeSwimNumber,
} from "@/lib/member-contract";
import {
  findAccountByPassword,
  hashMemberDeviceKey,
  hashMemberPassword,
  memberError,
  memberJson,
  openMemberSession,
  readJsonBody,
  requireMemberAuth,
} from "@/lib/member-auth";

export const dynamic = "force-dynamic";

const LIMIT = { windowMs: 15 * 60_000, max: 10 };

/** Sign-in with the number on the swim card and the password the client chose. */
export async function POST(request: NextRequest) {
  const parsed = memberPasswordSignInRequestSchema.safeParse(await readJsonBody(request));
  const swimNumber = parsed.success ? normalizeSwimNumber(parsed.data.swimNumber) : null;
  if (!parsed.success || !swimNumber) return memberError("WRONG_PASSWORD", 401);

  // The number is public, so guesses are also counted per swimmer, whatever address they come from.
  const keys = [`member_password:${getClientIp(request)}`, `member_password:${swimNumber}`];
  const limits = await Promise.all(keys.map((key) => checkAndIncrement(key, LIMIT)));
  if (limits.some((l) => l.limited)) return memberError("RATE_LIMITED", 429);

  try {
    const found = await findAccountByPassword(swimNumber, parsed.data.password);
    // Unknown number, no password yet and wrong password get the same answer.
    if (!found) return memberError("WRONG_PASSWORD", 401);
    const [response] = await Promise.all([openMemberSession(found, parsed.data), ...keys.map(refundAttempt)]);
    return response;
  } catch (err) {
    logger.error("[members/auth/password] sign-in failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}

/** The signed-in client chooses or replaces the password. Replacing it signs out the account's other phones. */
export async function PUT(request: NextRequest) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;

  const { limited } = await checkAndIncrement(`member_password_set:${auth.accountId}`, LIMIT);
  if (limited) return memberError("RATE_LIMITED", 429);

  const parsed = memberPasswordSetRequestSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) return memberError("WEAK_PASSWORD", 400);

  try {
    const passwordHash = await hashMemberPassword(parsed.data.password);
    const { deviceKey } = parsed.data;
    const saved = await prisma.$transaction(async (tx) => {
      const before = await tx.memberAccount.findUnique({ where: { id: auth.accountId }, select: { passwordHash: true } });
      // The session too: a phone signed out by staff keeps its access token for up to an hour.
      const { count } = await tx.memberAccount.updateMany({
        where: {
          id: auth.accountId,
          loginEnabled: true,
          sessions: { some: { id: auth.sessionId, revokedAt: null, expiresAt: { gt: new Date() } } },
        },
        // Another phone that signed in later must not come back with the card alone.
        data: { passwordHash, deviceKeyHash: deviceKey ? hashMemberDeviceKey(deviceKey) : null },
      });
      if (count === 0) return false;
      if (!before?.passwordHash) return true;
      // They expire instead of being revoked, as in endMemberSessions.
      await tx.memberAuthSession.updateMany({
        where: { accountId: auth.accountId, id: { not: auth.sessionId }, revokedAt: null, expiresAt: { gt: new Date() } },
        data: { expiresAt: new Date() },
      });
      return true;
    });
    return saved ? memberJson({ ok: true }) : memberError("UNAUTHORIZED", 401);
  } catch (err) {
    logger.error("[members/auth/password] change failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
