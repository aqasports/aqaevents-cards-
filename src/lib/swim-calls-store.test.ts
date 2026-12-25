import { beforeEach, describe, expect, it, vi } from "vitest";

const { db } = vi.hoisted(() => ({
  db: {
    platformSetting: { findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    swimMember: { findUnique: vi.fn() },
    swimLead: { findUnique: vi.fn() },
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/audit", () => ({ logAdminAction: vi.fn().mockResolvedValue(undefined) }));

import { logCallForEntity, updateCallRecords } from "./swim-calls-server";

const row = (value: object, iso: string) => ({ value: JSON.stringify(value), updatedAt: new Date(iso) });

beforeEach(() => vi.clearAllMocks());

describe("updateCallRecords", () => {
  it("retries on top of the other admin's entry instead of dropping it", async () => {
    const mine = row({}, "2026-01-01");
    const theirs = row({ other: { id: "other" } }, "2026-01-02");
    db.platformSetting.findUnique
      .mockResolvedValueOnce(mine) // read
      .mockResolvedValueOnce(theirs) // version check: someone saved meanwhile
      .mockResolvedValue(theirs);
    db.platformSetting.updateMany.mockResolvedValue({ count: 1 });

    await updateCallRecords((records) => {
      records.me = { id: "me" } as never;
    });

    expect(db.platformSetting.updateMany).toHaveBeenCalledTimes(1);
    expect(Object.keys(JSON.parse(db.platformSetting.updateMany.mock.calls[0][0].data.value))).toEqual(["other", "me"]);
  });

  it("writes nothing when there is nothing to change", async () => {
    db.platformSetting.findUnique.mockResolvedValue(row({}, "2026-01-01"));
    await updateCallRecords(() => false);
    expect(db.platformSetting.updateMany).not.toHaveBeenCalled();
  });
});

describe("logCallForEntity", () => {
  it("records a first call once even when the save has to be retried", async () => {
    db.platformSetting.findUnique.mockResolvedValue(row({}, "2026-01-01"));
    db.platformSetting.updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValue({ count: 1 });
    db.swimMember.findUnique.mockResolvedValue(null);
    db.swimLead.findUnique.mockResolvedValue({ id: "lead1", fullName: "A", createdAt: new Date("2026-01-01") });

    const record = await logCallForEntity({
      entityId: "lead1",
      callerName: "Admin",
      outcome: "no_answer",
      observation: "",
      reinscriptionIntent: "none",
    });

    expect(db.platformSetting.updateMany).toHaveBeenCalledTimes(2);
    expect(record!.callHistory).toHaveLength(1);
  });
});
