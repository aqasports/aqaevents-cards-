import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { memberPushTokenRequestSchema } from "@/lib/member-contract";
import { memberError, memberJson, readJsonBody, requireMemberAuth } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

/**
 * Saves (or clears, with null) this device's Expo push token and the app language.
 * One round trip: the writes run in parallel.
 */
export async function POST(request: NextRequest) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;

  const parsed = memberPushTokenRequestSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) return memberError("INVALID_REQUEST", 400);
  const { pushToken, locale } = parsed.data;

  try {
    const [own] = await Promise.all([
      prisma.memberAuthSession.updateMany({
        where: { id: auth.sessionId, accountId: auth.accountId, revokedAt: null },
        data: { pushToken, lastUsedAt: new Date() },
      }),
      // A phone that changed account must never receive the previous account's notifications.
      pushToken
        ? prisma.memberAuthSession.updateMany({
            where: { pushToken, id: { not: auth.sessionId } },
            data: { pushToken: null },
          })
        : Promise.resolve({ count: 0 }),
      locale
        ? prisma.memberAccount.updateMany({ where: { id: auth.accountId }, data: { locale } })
        : Promise.resolve({ count: 0 }),
    ]);

    if (own.count !== 1) return memberError("UNAUTHORIZED", 401);
    return memberJson({ ok: true, registered: Boolean(pushToken) });
  } catch (err) {
    logger.error("[members/push-token] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
