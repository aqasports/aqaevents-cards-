import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db } = vi.hoisted(() => ({
  db: {
    swimMember: { findUnique: vi.fn(), findMany: vi.fn().mockResolvedValue([]), update: vi.fn() },
    swimGroup: { findMany: vi.fn() },
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db, isSqlite: true }));
vi.mock("@/lib/api-auth", () => ({
  requireAdminSession: vi.fn().mockResolvedValue({ session: { user: { id: "a1", role: "super_admin" } } }),
}));
vi.mock("@/lib/audit", () => ({ logAdminAction: vi.fn() }));
vi.mock("@/lib/swim-coach-notifications", () => ({ recordSwimmerGroupChangeNotification: vi.fn() }));

import { PATCH } from "./route";
import { getMemberPaymentSituation } from "@/lib/swim-groups";
import { withNoteText } from "@/lib/swim-note-tags";

const group = { id: "g1", name: "Groupe A", level: "G10", active: true, category: "homme", _count: { swimmers: 1 } };
const swimmer = (over: Record<string, unknown> = {}) => ({
  id: "m1",
  swimId: "SWM-1",
  category: "homme",
  groupId: "g1",
  group,
  groupStatus: "accepted",
  formula: "G10",
  duration: "3m",
  priceDA: 21900,
  paymentStatus: "partial",
  notes: "[POOLPAID:2026-12]",
  dateOfStart: new Date("2026-10-01"),
  subscriptionStart: new Date("2026-10-01"),
  subscriptionEnd: new Date("2026-12-31"),
  payments: [{ id: "p1", amount: 10000, notes: null, paidAt: new Date("2026-10-02") }],
  ...over,
});

let stored: ReturnType<typeof swimmer>;
const addDebt = (debtAmount: number, debtReason = "") => patch({ debtAmount, debtReason });
async function patch(body: object) {
  const res = await PATCH(
    new NextRequest("http://localhost/api/admin/swim/members/m1", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "m1" }) }
  );
  expect(res.status).toBe(200);
  return stored;
}
const owed = () => getMemberPaymentSituation(stored as never, new Date("2026-12-10")).debt;

beforeEach(() => {
  stored = swimmer();
  db.swimGroup.findMany.mockResolvedValue([group]);
  db.swimMember.findUnique.mockImplementation(async () => stored);
  db.swimMember.update.mockImplementation(async ({ data }: { data: object }) => (stored = { ...stored, ...data }));
});

describe("adding an old debt", () => {
  it("adds it to the price of a 3 month plan", async () => {
    expect(owed()).toBe(11900);
    await addDebt(4000, "Old season");
    expect(stored.priceDA).toBe(25900);
    expect(stored.notes).toContain("[DEBT:4000:Old season]");
    expect(stored.notes).toContain("[POOLPAID:2026-12]");
    expect(stored.paymentStatus).toBe("partial");
    expect(owed()).toBe(15900);
  });

  it("makes a paid swimmer owe exactly the old debt", async () => {
    stored = swimmer({ paymentStatus: "paid", payments: [{ id: "p1", amount: 21900, notes: null, paidAt: new Date("2026-10-02") }] });
    await addDebt(4000);
    expect(stored.paymentStatus).toBe("partial");
    expect(owed()).toBe(4000);
  });

  it("adds a second old debt to the first", async () => {
    await addDebt(4000, "Old season");
    await addDebt(1000, "Swimsuit");
    expect(stored.priceDA).toBe(26900);
    expect(stored.notes).toContain("[DEBT:5000:Old season + Swimsuit]");
  });

  it("keeps the monthly price of a Starter plan and counts the debt once", async () => {
    stored = swimmer({ duration: "1m", formula: "G10 Starter (1m)", priceDA: 7800, payments: [] });
    const before = owed();
    await addDebt(4000);
    expect(stored.priceDA).toBe(7800);
    expect(owed()).toBe(before + 4000);
  });

  it("is all that a swimmer without a group owes", async () => {
    stored = swimmer({ groupId: null, group: null, formula: "", duration: null, priceDA: 0, payments: [], notes: null });
    await addDebt(4000);
    await addDebt(1000);
    expect(stored.priceDA).toBe(5000);
    expect(owed()).toBe(5000);
  });

  it("is taken back out of the price when staff remove it", async () => {
    await addDebt(4000);
    await patch({ notes: withNoteText(stored.notes, "", true) });
    expect(stored.priceDA).toBe(21900);
    expect(stored.notes).not.toContain("DEBT");
    expect(owed()).toBe(11900);
  });

  it("keeps a special monthly price when the old debt is removed", async () => {
    stored = swimmer({ duration: "1m", formula: "G10 Starter (1m)", priceDA: 5800, payments: [] });
    await addDebt(4000);
    await patch({ notes: withNoteText(stored.notes, "", true) });
    expect(stored.priceDA).toBe(5800);
  });

  it("does not touch a special price when only the note text changes", async () => {
    stored = swimmer({ priceDA: 15000 });
    await addDebt(4000);
    await patch({ notes: withNoteText(stored.notes, "Call the swimmer") });
    expect(stored.priceDA).toBe(19000);
  });

  it("changes nothing for an amount of 0", async () => {
    await addDebt(0);
    expect(stored.priceDA).toBe(21900);
    expect(stored.notes).toBe("[POOLPAID:2026-12]");
  });
});
