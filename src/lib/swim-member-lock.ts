import { prisma, isSqlite } from "@/lib/prisma";

/**
 * Runs `work` in a transaction holding the swimmer's lock, so balances and notes are never written
 * from a stale read. Read the swimmer inside `work`.
 */
export async function withMemberLock<T>(memberId: string, work: (tx: typeof prisma) => Promise<T>): Promise<T> {
  const run = async (tx: typeof prisma) => {
    if (typeof (tx as any).$executeRaw === "function" && !isSqlite) {
      await (tx as any).$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${memberId}))`;
    }
    return work(tx);
  };
  // Unit tests mock prisma without $transaction.
  return typeof (prisma as { $transaction?: unknown }).$transaction === "function"
    ? prisma.$transaction((tx) => run(tx as unknown as typeof prisma))
    : run(prisma);
}
