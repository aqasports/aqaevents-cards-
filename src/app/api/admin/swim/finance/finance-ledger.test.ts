import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db } = vi.hoisted(() => ({
  db: { platformSetting: { findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn(), upsert: vi.fn() } },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/api-auth", () => ({ requireAdminSession: vi.fn().mockResolvedValue({ session: { user: { id: "a1" } } }) }));
vi.mock("@/lib/audit", () => ({ logAdminAction: vi.fn().mockResolvedValue(undefined) }));

import { POST } from "./route";

const save = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/admin/swim/finance", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => vi.clearAllMocks());

describe("saving the finance ledger", () => {
  it("writes nothing when the saved ledger cannot be read", async () => {
    db.platformSetting.findUnique.mockRejectedValue(new Error("db timeout"));
    expect((await save({ customExpenses: [] })).status).toBe(500);
    db.platformSetting.findUnique.mockReset().mockResolvedValue({ value: "{broken", updatedAt: new Date() });
    expect((await save({ customExpenses: [] })).status).toBe(500);
    expect(db.platformSetting.updateMany).not.toHaveBeenCalled();
    expect(db.platformSetting.upsert).not.toHaveBeenCalled();
  });

  it("tells an out-of-date screen to reload instead of overwriting", async () => {
    db.platformSetting.findUnique.mockResolvedValue({ value: "{}", updatedAt: new Date("2026-01-02") });
    expect((await save({ customExpenses: [], baseVersion: null })).status).toBe(409);
    expect(db.platformSetting.updateMany).not.toHaveBeenCalled();
  });
});
