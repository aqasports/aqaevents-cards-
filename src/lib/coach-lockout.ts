import { prisma } from "@/lib/prisma";

// Per-account lockout for the coach app login, stored in RateLimitBucket.
// The key is separate from the admin login lockout so the two never lock each other.
const MAX_FAILURES = 10;
const LOCK_MS = 15 * 60 * 1000;

function keyFor(email: string): string {
  return `coach-login-email:${email.trim().toLowerCase()}`;
}

export async function isCoachLockedOut(email: string): Promise<boolean> {
  const bucket = await prisma.rateLimitBucket.findUnique({ where: { key: keyFor(email) } });
  return !!bucket?.lockUntil && new Date() < bucket.lockUntil;
}

export async function recordCoachFailure(email: string): Promise<void> {
  const key = keyFor(email);
  const now = new Date();
  // An expired lock starts a fresh count.
  await prisma.rateLimitBucket.updateMany({ where: { key, lockUntil: { lte: now } }, data: { count: 0, lockUntil: null } });
  const bucket = await prisma.rateLimitBucket.upsert({
    where: { key },
    create: { key, count: 1, windowStart: now, lockUntil: null },
    update: { count: { increment: 1 } },
  });
  if ((bucket?.count ?? 0) >= MAX_FAILURES) {
    await prisma.rateLimitBucket.update({ where: { key }, data: { lockUntil: new Date(now.getTime() + LOCK_MS) } });
  }
}

export async function clearCoachFailures(email: string): Promise<void> {
  await prisma.rateLimitBucket.delete({ where: { key: keyFor(email) } }).catch(() => {});
}
