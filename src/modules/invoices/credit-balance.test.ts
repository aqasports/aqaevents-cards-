/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

// An in-memory ledger, so each case asserts the client's final balance rather than the calls made.
const { store, db } = vi.hoisted(() => {
  const store = { ledger: [] as any[], invoices: [] as any[], redemptions: [] as any[], next: 0 };
  const match = (row: any, where: any = {}) =>
    Object.entries(where).every(([key, want]: [string, any]) => {
      if (want && typeof want === "object") {
        if ("startsWith" in want) return !!row[key]?.startsWith(want.startsWith);
        if ("contains" in want) return !!row[key]?.includes(want.contains);
        if ("in" in want) return want.in.includes(row[key]);
        if ("gt" in want) return row[key] > want.gt;
      }
      return row[key] === want;
    });
  const table = (name: "ledger" | "invoices" | "redemptions") => ({
    findMany: async ({ where }: any = {}) => store[name].filter((r) => match(r, where)).map((r) => ({ ...r })),
    findFirst: async ({ where }: any = {}) => store[name].find((r) => match(r, where)) ?? null,
    findUnique: async ({ where }: any) => store[name].find((r) => match(r, where)) ?? null,
    create: async ({ data }: any) => {
      const row = { id: `r${++store.next}`, createdAt: new Date(store.next * 1000), redemptionId: null, ...data };
      store[name].push(row);
      return row;
    },
    update: async ({ where, data }: any) => Object.assign(store[name].find((r) => match(r, where)), data),
    updateMany: async ({ where, data }: any) => {
      const rows = store[name].filter((r) => match(r, where));
      rows.forEach((r) => Object.assign(r, data));
      return { count: rows.length };
    },
    delete: async ({ where }: any) => {
      store[name] = store[name].filter((r) => !match(r, where));
      return {};
    },
    aggregate: async ({ where }: any) => ({
      _sum: { delta: store.ledger.filter((r) => match(r, where)).reduce((sum, r) => sum + r.delta, 0) },
    }),
  });
  const db: any = {
    ledgerEntry: table("ledger"),
    invoice: table("invoices"),
    redemption: table("redemptions"),
    checkIn: { deleteMany: async () => ({}) },
    client: { findUnique: async () => ({ id: "c1", fullName: "Client", cards: [] }) },
    auditLog: { create: async () => ({}) },
  };
  db.$transaction = async (run: any) => run(db);
  return { store, db };
});

vi.mock("@/lib/prisma", () => ({ isSqlite: true, prisma: db }));
vi.mock("@/lib/crm", () => ({ syncClientCRM: vi.fn().mockResolvedValue(undefined) }));

import { BillingService } from "./service";

const service = new BillingService();
const balance = () => Math.round(store.ledger.reduce((sum, r) => sum + r.delta, 0) * 100) / 100;
const grant = (delta: number, reason: string, extra: object = {}) =>
  db.ledgerEntry.create({ data: { clientId: "c1", delta, reason, ...extra } });
const invoice = (over: object = {}) =>
  store.invoices.push({
    id: "i1", clientId: "c1", invoiceCode: "INV-A", amount: 4000, status: "paid", category: "package",
    items: "Pack", notes: null, createdAt: new Date(0), client: { cards: [] }, ...over,
  });
const setStatus = async (status: "paid" | "unpaid" | "refunded") => {
  await service.updateInvoiceWithCredits("i1", { status }, undefined);
  return balance();
};

beforeEach(() => {
  store.ledger = [];
  store.invoices = [];
  store.redemptions = [];
  store.next = 0;
});

describe("reversing a ledger entry", () => {
  it.each([4, 0])("takes back the net after the entry was adjusted to %i", async (to) => {
    const entry = await grant(10, "Top up");
    await service.updateLedgerEntry(entry.id, { delta: to });
    await service.deleteLedgerEntry(entry.id);
    expect(balance()).toBe(0);
  });
});

describe("cancelling a booking", () => {
  const redemption = { id: "red1", clientId: "c1", sessionId: "s1", creditsUsed: 2, client: {}, activity: { name: "Swim" } };

  it("does not refund a debit that was already reversed", async () => {
    store.redemptions.push({ ...redemption });
    const debit = await grant(-2, "Redeemed Swim", { redemptionId: "red1" });
    await service.deleteLedgerEntry(debit.id);
    await service.deleteRedemption("red1", "admin");
    expect(balance()).toBe(0);
  });

  it("refunds once, and reports what a bulk refund really gave back", async () => {
    store.redemptions.push({ ...redemption });
    await grant(-2, "Redeemed Swim", { redemptionId: "red1" });
    const result = await service.bulkRefundSession("s1", "admin");
    expect(balance()).toBe(0);
    expect(result.totalCreditsRestored).toBe(2);
  });

  it("falls back to the booking's credits when no ledger row is linked", async () => {
    store.redemptions.push({ ...redemption });
    await service.deleteRedemption("red1", "admin");
    expect(balance()).toBe(2);
  });

  const walkin = (over: object = {}) => ({
    ...redemption, client: { email: "__walkin__@system.aqa" }, activity: { name: "Swim" }, redeemedAt: new Date(1000),
    notes: JSON.stringify({ walkinName: "Ali", paidAmount: 500 }), ...over,
  });

  it.each([{ redemptionId: "red1" }, {}])("marks the walk-in's invoice refunded (%o)", async (link) => {
    store.redemptions.push(walkin());
    invoice({
      category: "adhoc", createdAt: new Date(1500),
      notes: JSON.stringify({ type: "walkin", walkinName: "Ali", activityName: "Swim", paidAmount: 500, ...link }),
    });
    await service.deleteRedemption("red1", "admin");
    expect(store.invoices[0].status).toBe("refunded");
  });

  it("leaves another walk-in's invoice alone and says none matched", async () => {
    store.redemptions.push(walkin());
    invoice({
      category: "adhoc", createdAt: new Date(1500),
      notes: JSON.stringify({ type: "walkin", walkinName: "Sara", activityName: "Swim", paidAmount: 500 }),
    });
    const result = await service.deleteRedemption("red1", "admin");
    expect(store.invoices[0].status).toBe("paid");
    expect(result.walkInInvoiceNotFound).toBe(true);
  });
});

describe("changing a package invoice", () => {
  it("follows paid, unpaid, paid, refunded with plain-text notes", async () => {
    invoice({ notes: "cash" });
    await grant(8, "Pack (Invoice INV-A)");
    expect([await setStatus("unpaid"), await setStatus("paid"), await setStatus("refunded")]).toEqual([0, 8, 0]);
  });

  it("follows an older grant that never wrote the invoice code", async () => {
    invoice({ notes: JSON.stringify({ type: "package", credits: 8 }) });
    await grant(8, "Pack");
    expect([await setStatus("refunded"), await setStatus("paid"), await setStatus("refunded")]).toEqual([0, 8, 0]);
  });

  it("takes nothing when the credits were never given", async () => {
    invoice({ status: "unpaid", notes: JSON.stringify({ type: "package", credits: 8 }) });
    await grant(3, "Other");
    expect(await setStatus("refunded")).toBe(3);
  });

  it("does not grant twice when credits were given while unpaid", async () => {
    invoice({ status: "unpaid", notes: JSON.stringify({ type: "package", credits: 8 }) });
    await grant(8, "Pack (Invoice INV-A)");
    expect(await setStatus("paid")).toBe(8);
  });

  it("removes credits granted while unpaid when refunded", async () => {
    invoice({ status: "unpaid" });
    await grant(8, "Pack (Invoice INV-A)");
    expect(await setStatus("refunded")).toBe(0);
  });

  it("removes the adjusted amount, even when the adjustment dropped the code", async () => {
    invoice();
    const entry = await grant(10, "Pack (Invoice INV-A)");
    await service.updateLedgerEntry(entry.id, { delta: 4, reason: "typo" });
    expect(await setStatus("refunded")).toBe(0);
  });

  it("takes the credits back when the invoice is deleted", async () => {
    invoice();
    await grant(8, "Pack (Invoice INV-A)");
    await service.deleteInvoice("i1");
    expect(balance()).toBe(0);
  });
});
