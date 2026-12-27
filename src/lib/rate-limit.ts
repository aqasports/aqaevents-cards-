/* eslint-disable @typescript-eslint/no-explicit-any */
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";

export function getClientIp(request: NextRequest | Request): string {
  const nfIp = request.headers.get("x-nf-client-connection-ip")?.trim();
  if (nfIp) return nfIp;
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[0];
  }
  return "unknown";
}

export async function checkAndIncrement(
  key: string,
  opts: { windowMs: number; max: number; lockoutMs?: number }
): Promise<{ limited: boolean; retryAfterSeconds?: number }> {
  const execute = async (tx: any) => {
    if (!tx || !tx.rateLimitBucket || typeof tx.rateLimitBucket.findUnique !== "function") {
      return { limited: false };
    }

    const now = new Date();
    const bucket = await tx.rateLimitBucket.findUnique({
      where: { key },
    });

    // Check if bucket is currently locked out
    if (bucket?.lockUntil && now < bucket.lockUntil) {
      const retryAfterSeconds = Math.ceil(
        (bucket.lockUntil.getTime() - now.getTime()) / 1000
      );
      return { limited: true, retryAfterSeconds };
    }

    const expired = !!bucket && now.getTime() - bucket.windowStart.getTime() > opts.windowMs;
    if (expired) {
      // Matches for one of several parallel requests only, so the new window is reset once.
      await tx.rateLimitBucket.updateMany({
        where: { key, windowStart: bucket.windowStart },
        data: { count: 0, windowStart: now, lockUntil: null },
      });
    }

    // The database does the adding, so parallel requests are all counted.
    const counted = await tx.rateLimitBucket.upsert({
      where: { key },
      create: { key, count: 1, windowStart: now, lockUntil: null },
      update: { count: { increment: 1 } },
    });
    if ((counted?.count ?? (bucket?.count ?? 0) + 1) <= opts.max) return { limited: false };

    if (opts.lockoutMs) {
      await tx.rateLimitBucket.update({
        where: { key },
        data: { lockUntil: new Date(now.getTime() + opts.lockoutMs) },
      });
      return { limited: true, retryAfterSeconds: Math.ceil(opts.lockoutMs / 1000) };
    }

    const windowStart = !bucket || expired ? now : bucket.windowStart;
    return {
      limited: true,
      retryAfterSeconds: Math.max(1, Math.ceil((opts.windowMs - (now.getTime() - windowStart.getTime())) / 1000)),
    };
  };

  try {
    if (typeof (prisma as any).$transaction === "function") {
      return await (prisma as any).$transaction(execute);
    }
    return await execute(prisma);
  } catch (err) {
    logger.error("Rate limit bucket check error:", err);
    return { limited: false };
  }
}

/** Gives back the attempt counted for a sign-in that succeeded, so only failures add up. */
export async function refundAttempt(key: string): Promise<void> {
  try {
    await prisma.rateLimitBucket.updateMany({
      where: { key, count: { gt: 0 } },
      data: { count: { decrement: 1 } },
    });
  } catch (err) {
    logger.warn("Rate limit refund failed:", err);
  }
}
