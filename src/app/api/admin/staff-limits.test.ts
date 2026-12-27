/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const { role, db, billing, activities, orgs } = vi.hoisted(() => {
  const tables: Record<string, any> = {};
  const table = () => ({
    findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn().mockResolvedValue([]), count: vi.fn(),
    create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), delete: vi.fn(),
  });
  const db: any = new Proxy({ $transaction: (run: any) => run(db) } as any, {
    get: (target, name: string) => target[name] ?? (name === "then" ? undefined : (tables[name] ??= table())),
  });
  return {
    role: { current: "staff" },
    db,
    billing: { bulkRefundSession: vi.fn(), createInvoiceWithCredits: vi.fn().mockResolvedValue({}), updateInvoiceWithCredits: vi.fn().mockResolvedValue({}) },
    activities: { deleteSession: vi.fn().mockResolvedValue({}), updateSession: vi.fn().mockResolvedValue({}) },
    orgs: { createOrganization: vi.fn().mockResolvedValue({}), updateOrganization: vi.fn().mockResolvedValue({}) },
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: db, isSqlite: true }));
vi.mock("@/lib/settings", () => ({ getCreditRate: vi.fn().mockResolvedValue(100) }));
vi.mock("@/lib/audit", () => ({ logAdminAction: vi.fn() }));
vi.mock("@/lib/api-auth", () => {
  const ok = () => ({ session: { user: { id: "a1", role: role.current } }, error: null });
  return {
    requireAdminSession: vi.fn(async () => ok()),
    requireSuperAdminSession: vi.fn(async () =>
      role.current === "super_admin" ? ok() : { session: null, error: NextResponse.json({}, { status: 403 }) }
    ),
  };
});
vi.mock("@/modules/invoices/service", () => ({ BillingService: vi.fn(function () { return billing; }) }));
vi.mock("@/modules/activities/service", () => ({ ActivitiesService: vi.fn(function () { return activities; }) }));
vi.mock("@/modules/organizations/service", () => ({ OrganizationsService: vi.fn(function () { return orgs; }) }));
vi.mock("@/modules/clients/service", () => ({ ClientsService: vi.fn(function () { return {}; }) }));

import * as payouts from "./coaches/payouts/route";
import * as sessionRoute from "./sessions/[id]/route";
import { PATCH as patchInvoice } from "./invoices/[id]/route";
import { POST as createInvoice } from "./invoices/route";
import { POST as adjustPool } from "./organizations/[id]/pool/route";
import { POST as allocatePool } from "./organizations/[id]/pool/allocate/route";
import { POST as orgInvoice } from "./organizations/[id]/invoices/route";
import { POST as provision } from "./organizations/[id]/provision/route";
import { POST as createOrg } from "./organizations/route";
import { PATCH as patchOrg } from "./organizations/[id]/route";
import { POST as acceptDemand } from "./demands/route";
import { DELETE as deleteSwimmer } from "./swim/members/[id]/route";

const params = { params: Promise.resolve({ id: "x1" }) };
const req = (method: string, body?: unknown, query = "") =>
  new NextRequest(`http://localhost/x${query}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });

beforeEach(() => {
  vi.clearAllMocks();
  role.current = "staff";
});

describe("coach payouts", () => {
  const stored = (status: string) => ({ id: "log1", target: "PAY-1", details: JSON.stringify({ id: "p1", invoiceCode: "PAY-1", status }) });
  const post = (over: object = {}) => payouts.POST(req("POST", { id: "p1", invoiceCode: "PAY-1", coachId: "c1", status: "unpaid", ...over }));

  it("lets only a super admin change or delete one", async () => {
    db.auditLog.findMany.mockResolvedValue([stored("unpaid")]);
    const calls = [
      () => payouts.PATCH(req("PATCH", { invoiceCode: "PAY-1", status: "paid" })),
      () => payouts.DELETE(req("DELETE", undefined, "?code=PAY-1")),
    ];
    for (const call of calls) expect((await call()).status).toBe(403);
    role.current = "super_admin";
    for (const call of calls) expect((await call()).status).toBe(200);
  });

  it("never overwrites a paid payout, and only a super admin overwrites an unpaid one", async () => {
    db.auditLog.findFirst.mockResolvedValue(stored("unpaid"));
    expect((await post()).status).toBe(403);
    db.auditLog.findFirst.mockResolvedValue(stored("paid"));
    role.current = "super_admin";
    expect((await post()).status).toBe(409);
    expect(db.auditLog.update).not.toHaveBeenCalled();
  });

  it("saves a new payout from staff as unpaid", async () => {
    db.auditLog.findFirst.mockResolvedValue(null);
    expect((await post({ status: "paid", paidAt: "2026-01-01" })).status).toBe(201);
    expect(JSON.parse(db.auditLog.create.mock.calls[0][0].data.details)).toMatchObject({ status: "unpaid" });
  });
});

describe("sessions", () => {
  it("lets only a super admin cancel or delete one", async () => {
    db.activitySession.findUnique.mockResolvedValue({ active: true });
    const calls = [
      () => sessionRoute.DELETE(req("DELETE"), params),
      () => sessionRoute.PATCH(req("PATCH", { active: false }), params),
    ];
    for (const call of calls) expect((await call()).status).toBe(403);
    expect(billing.bulkRefundSession).not.toHaveBeenCalled();
    role.current = "super_admin";
    for (const call of calls) expect((await call()).status).toBe(200);
  });

  it("still lets staff edit a session that is already cancelled", async () => {
    db.activitySession.findUnique.mockResolvedValue({ active: false });
    expect((await sessionRoute.PATCH(req("PATCH", { active: false, location: "Pool" }), params)).status).toBe(200);
  });
});

describe("the 50 credit limit", () => {
  beforeEach(() => {
    db.organization.findUnique.mockResolvedValue({
      id: "x1", name: "Org", sharedCreditPool: 10, useSharedPool: true, clients: [{ id: "c1" }],
    });
    db.cardDemand.findUnique.mockResolvedValue({ id: "d1", status: "pending", creditType: "custom", amount: 60 });
  });

  it.each([
    ["pool adjustment", () => adjustPool(req("POST", { delta: 60, reason: "top up" }), params)],
    ["pool allocation", () => allocatePool(req("POST", { clientId: "c1", amount: 60, reason: "x" }), params)],
    ["organization invoice", () => orgInvoice(req("POST", { totalCreditsPurchased: 60 }), params)],
    ["employee import", () => provision(req("POST", { employees: [{ fullName: "A", initialCredits: 60 }] }), params)],
    ["new organization", () => createOrg(req("POST", { name: "Org", sharedCreditPool: 60 }))],
    ["organization edit", () => patchOrg(req("PATCH", { sharedCreditPool: 90 }), params)],
    ["card sale", () => createInvoice(req("POST", {
      clientId: "c1", amount: 1000, category: "sale", items: "x", status: "paid",
      notes: JSON.stringify({ type: "sale", paymentMethod: "card", creditsDeducted: 60 }),
    }))],
    ["card demand", () => acceptDemand(req("POST", { demandId: "d1", cardCode: "AQA-1" }))],
  ])("stops staff on the %s", async (_name, call) => {
    expect((await call()).status).toBe(403);
  });

  it("lets an organization be edited when its pool is unchanged", async () => {
    expect((await patchOrg(req("PATCH", { sharedCreditPool: 10, name: "Org" }), params)).status).toBe(200);
  });

  const markPaid = () => patchInvoice(req("PATCH", { status: "paid" }), params);
  const invoice = (notes: object) => db.invoice.findUnique.mockResolvedValue({ status: "unpaid", amount: 100, notes: JSON.stringify(notes) });

  it.each([
    { type: "custom", credits: 999 },
    { type: "package", credits: 999, packageId: "k1" },
    { type: "sale", paymentMethod: "card", creditsDeducted: 999 },
  ])("stops staff paying an invoice that would move %o", async (notes) => {
    invoice(notes);
    db.package.findUnique.mockResolvedValue({ creditAmount: 100, bonusCredits: 0 });
    expect((await markPaid()).status).toBe(403);
    role.current = "super_admin";
    expect((await markPaid()).status).toBe(200);
  });

  it("lets staff pay an invoice for a real large package", async () => {
    invoice({ type: "package", credits: 100, packageId: "k1" });
    db.package.findUnique.mockResolvedValue({ creditAmount: 90, bonusCredits: 10 });
    expect((await markPaid()).status).toBe(200);
  });

  it("stops staff writing credit data into invoice notes", async () => {
    db.invoice.findUnique.mockResolvedValue({ status: "unpaid", amount: 100, notes: null });
    const notes = JSON.stringify({ type: "custom", credits: 999 });
    expect((await patchInvoice(req("PATCH", { notes }), params)).status).toBe(403);
    expect((await patchInvoice(req("PATCH", { notes: "paid in cash" }), params)).status).toBe(200);
  });
});

describe("deleting a swimmer", () => {
  it("is refused when payments are recorded, even for a super admin", async () => {
    role.current = "super_admin";
    db.swimMember.findUnique.mockResolvedValue({ id: "x1", swimId: "SWM-1", fullName: "A" });
    db.swimPayment.count.mockResolvedValue(1);
    expect((await deleteSwimmer(req("DELETE"), params)).status).toBe(409);
    expect(db.swimMember.delete).not.toHaveBeenCalled();
  });
});
