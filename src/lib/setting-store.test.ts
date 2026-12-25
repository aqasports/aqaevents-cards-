import { beforeEach, describe, expect, it, vi } from "vitest";

const { db } = vi.hoisted(() => ({
  db: { platformSetting: { findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() } },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { writeSettingIfUnchanged } from "./setting-store";

const at = (iso: string) => ({ updatedAt: new Date(iso) });
const V1 = "2026-01-01T00:00:00.000Z";
const V2 = "2026-01-02T00:00:00.000Z";

beforeEach(() => vi.clearAllMocks());

describe("writeSettingIfUnchanged", () => {
  it("writes when nobody saved since the screen loaded, and returns the new version", async () => {
    db.platformSetting.findUnique.mockResolvedValueOnce(at(V1)).mockResolvedValueOnce(at(V2));
    db.platformSetting.updateMany.mockResolvedValue({ count: 1 });
    await expect(writeSettingIfUnchanged("k", "new", V1)).resolves.toBe(V2);
  });

  it("refuses a stale screen, including one that never loaded", async () => {
    db.platformSetting.findUnique.mockResolvedValue(at(V2));
    await expect(writeSettingIfUnchanged("k", "new", V1)).resolves.toBeNull();
    await expect(writeSettingIfUnchanged("k", "new", null)).resolves.toBeNull();
    expect(db.platformSetting.updateMany).not.toHaveBeenCalled();
  });

  it("creates the first copy", async () => {
    db.platformSetting.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(at(V1));
    await expect(writeSettingIfUnchanged("k", "new", null)).resolves.toBe(V1);
    expect(db.platformSetting.create).toHaveBeenCalled();
  });
});
