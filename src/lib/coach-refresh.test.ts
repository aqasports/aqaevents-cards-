import { beforeEach, describe, expect, it, vi } from "vitest";

const { db } = vi.hoisted(() => ({
  db: {
    coachAuthSession: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { hashRefreshToken, rotateCoachAuthSession } from "./coach-auth";

const raw = "d".repeat(64);
const DAY = 86_400_000;
const account = {
  id: "acc_1",
  coachId: "coach_1",
  role: "coach",
  email: "coach@example.com",
  loginEnabled: true,
  coach: { name: "Test Coach", active: true },
};
const session = (revokedAt: Date | null = null) => ({
  id: "ses_1",
  accountId: "acc_1",
  revokedAt,
  expiresAt: new Date(Date.now() + DAY),
  account,
});
const successor = (revokedAt: Date | null = null) => ({
  id: "ses_new",
  accountId: "acc_1",
  revokedAt,
  expiresAt: new Date(Date.now() + DAY),
});

beforeEach(() => {
  vi.resetAllMocks();
  db.coachAuthSession.create.mockResolvedValue({ id: "ses_new" });
  db.coachAuthSession.updateMany.mockResolvedValue({ count: 1 });
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
});

async function firstRotation() {
  db.coachAuthSession.findUnique.mockResolvedValueOnce(session());
  const res = await rotateCoachAuthSession(raw);
  db.coachAuthSession.create.mockClear();
  db.coachAuthSession.updateMany.mockClear();
  return res.data!.refreshToken;
}

describe("coach refresh retried after a lost reply", () => {
  it("sends the same new token again within 2 minutes", async () => {
    const token = await firstRotation();
    db.coachAuthSession.findUnique
      .mockResolvedValueOnce(session(new Date(Date.now() - 30_000)))
      .mockResolvedValueOnce(successor());
    const res = await rotateCoachAuthSession(raw);
    expect(res.data?.refreshToken).toBe(token);
    expect(db.coachAuthSession.findUnique).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { refreshTokenHash: hashRefreshToken(token) } })
    );
    expect(db.coachAuthSession.create).not.toHaveBeenCalled();
    expect(db.coachAuthSession.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ["2 minutes have passed", 121_000, null],
    ["the new session was signed out", 30_000, new Date()],
  ])("ends every session when %s", async (_why, ago, successorRevokedAt) => {
    await firstRotation();
    db.coachAuthSession.findUnique
      .mockResolvedValueOnce(session(new Date(Date.now() - ago)))
      .mockResolvedValueOnce(successor(successorRevokedAt));
    const res = await rotateCoachAuthSession(raw);
    expect(res.error).toBe("TOKEN_REVOKED_REUSE_DETECTED");
    expect(db.coachAuthSession.updateMany).toHaveBeenCalledWith({
      where: { accountId: "acc_1" },
      data: { revokedAt: expect.any(Date) },
    });
  });
});
