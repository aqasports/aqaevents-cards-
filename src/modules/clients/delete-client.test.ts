/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { db } = vi.hoisted(() => {
  const db: any = {
    client: { findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    ledgerEntry: { count: vi.fn() },
    invoice: { count: vi.fn(), deleteMany: vi.fn() },
    redemption: { count: vi.fn(), deleteMany: vi.fn() },
    card: { updateMany: vi.fn(), deleteMany: vi.fn() },
    notificationLog: { deleteMany: vi.fn() },
    auditLog: { create: vi.fn() },
  };
  db.$transaction = async (run: any) => run(db);
  return { db };
});
vi.mock("@/lib/prisma", () => ({ isSqlite: true, prisma: db }));

import { ClientsService } from "./service";

const remove = () => new ClientsService().deleteClient("c1", "a1", { force: true, deleteRelated: true });

beforeEach(() => {
  vi.clearAllMocks();
  db.client.findUnique.mockResolvedValue({ id: "c1", fullName: "Client" });
  for (const table of ["ledgerEntry", "invoice", "redemption"]) db[table].count.mockResolvedValue(0);
});

describe("force deleting a client", () => {
  it.each(["ledgerEntry", "invoice", "redemption"])("keeps the records and anonymises when there is a %s", async (table) => {
    db[table].count.mockResolvedValue(1);
    await expect(remove()).resolves.toMatchObject({ action: "anonymized" });
    expect(db.invoice.deleteMany).not.toHaveBeenCalled();
    expect(db.client.delete).not.toHaveBeenCalled();
  });

  it("deletes a client with no records at all", async () => {
    await expect(remove()).resolves.toMatchObject({ action: "deleted" });
    expect(db.client.delete).toHaveBeenCalled();
  });
});
