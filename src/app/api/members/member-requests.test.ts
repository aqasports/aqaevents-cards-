import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";

const { db, rateLimit, adminSession, audit, push, kids, apnea } = vi.hoisted(() => ({
  db: {
    swimMember: { findFirst: vi.fn(), findMany: vi.fn() },
    swimGroup: { findMany: vi.fn() },
    platformSetting: { findUnique: vi.fn() },
    swimMemberRequest: { findMany: vi.fn(), findUnique: vi.fn(), count: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
  },
  rateLimit: vi.fn(),
  adminSession: vi.fn(),
  audit: vi.fn(),
  push: vi.fn(),
  kids: vi.fn(),
  apnea: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rate-limit", () => ({ checkAndIncrement: rateLimit, getClientIp: vi.fn(() => "127.0.0.1") }));
vi.mock("@/lib/api-auth", () => ({ requireAdminSession: adminSession }));
vi.mock("@/lib/audit", () => ({ logAdminAction: audit }));
vi.mock("@/lib/member-push", () => ({ scheduleMemberRequestPush: push }));
vi.mock("@/lib/swim-kids-physical-server", () => ({ loadPublicKidsPhysicalProfile: kids }));
vi.mock("@/lib/swim-apnea-profile", () => ({ loadApneaProfile: apnea }));

import { GET as getDetails } from "./swimmers/[id]/details/route";
import { POST as createRequest } from "./swimmers/[id]/requests/route";
import { POST as cancelRequest } from "./requests/[requestId]/cancel/route";
import { GET as listRequests } from "../admin/swim/member-requests/route";
import { POST as decide } from "../admin/swim/member-requests/[id]/decide/route";
import { signMemberAccessToken } from "@/lib/member-auth";
import { memberDetailsResponseSchema, memberRequestResponseSchema } from "@/lib/member-contract";

const swimmer = { params: Promise.resolve({ id: "mem_1" }) };
const linked = { id: "mem_1", appAccountLinks: { some: { accountId: "acc_1" } } };

function req(method = "GET", body?: unknown, withAuth = true) {
  return new NextRequest("http://localhost/x", {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(withAuth ? { Authorization: `Bearer ${signMemberAccessToken("acc_1", "ses_1")}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** A 3 month plan of 2500 with 1000 paid: 1500 left whatever today's date is. */
function member(overrides: Record<string, unknown> = {}) {
  return {
    id: "mem_1",
    swimId: "SWM-000123",
    fullName: "Lina Test",
    category: "homme",
    level: "old_aqa",
    groupId: "g1",
    groupStatus: "accepted",
    notes: "note interne",
    formula: "G10 Silver (3m)",
    duration: "3m",
    priceDA: 2500,
    paymentStatus: "partial",
    dateOfStart: new Date("2026-10-01T00:00:00Z"),
    subscriptionStart: null,
    subscriptionEnd: null,
    group: { id: "g1", active: true },
    apneaPacks: [],
    payments: [
      { id: "p1", amount: 1000, method: "cash", notes: null, paidAt: new Date("2026-10-02"), createdAt: new Date("2026-10-02") },
    ],
    ...overrides,
  };
}
const row = (data: Record<string, unknown> = {}) => ({
  id: "r1",
  kind: "payment",
  method: "cash",
  amountDA: 1500,
  targetDuration: null,
  status: "pending",
  note: null,
  decisionNote: null,
  createdAt: new Date("2026-12-20T10:00:00Z"),
  decidedAt: null,
  ...data,
});

beforeEach(() => {
  vi.clearAllMocks();
  rateLimit.mockResolvedValue({ limited: false });
  adminSession.mockResolvedValue({ session: { user: { id: "admin_1" } }, error: null });
  db.swimMember.findFirst.mockResolvedValue(member());
  db.swimMember.findMany.mockResolvedValue([
    { fullName: "Sara Autre", groupId: "g1", notes: null },
    { fullName: "Nadia Ailleurs", groupId: "g2", notes: "g1 cité dans une note" },
  ]);
  db.swimGroup.findMany.mockResolvedValue([{ id: "g1", name: "Groupe Test", level: "G10", active: true }]);
  db.platformSetting.findUnique.mockResolvedValue(null);
  db.swimMemberRequest.findMany.mockResolvedValue([]);
  db.swimMemberRequest.count.mockResolvedValue(0);
  db.swimMemberRequest.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => row(data));
  db.swimMemberRequest.updateMany.mockResolvedValue({ count: 1 });
  kids.mockResolvedValue(null);
  apnea.mockResolvedValue(null);
});

describe("GET details", () => {
  it("needs a token, and reads nothing else for a swimmer of another account", async () => {
    expect((await getDetails(req("GET", undefined, false), swimmer)).status).toBe(401);
    db.swimMember.findFirst.mockResolvedValueOnce(null);
    expect((await getDetails(req(), swimmer)).status).toBe(404);
    expect(db.swimMember.findFirst.mock.calls[0][0].where).toEqual(linked);
    expect(kids).not.toHaveBeenCalled();
    expect(db.swimMember.findMany).not.toHaveBeenCalled();
  });

  it("returns first names of the same group only, longer plans, and no notes", async () => {
    const body = await (await getDetails(req(), swimmer)).json();
    expect(memberDetailsResponseSchema.safeParse(body).success).toBe(true);
    expect(body.teammates).toEqual([{ groupId: "g1", groupName: "Groupe Test", names: ["Sara"] }]);
    expect(body.upgrade.options.map((o: { duration: string }) => o.duration)).toEqual(["6m", "9m"]);
    expect(body).toMatchObject({ rip: null, freediving: null, physical: null });
    expect(JSON.stringify(body)).not.toMatch(/note interne|Autre|Nadia/);
  });

  it("hides teammates from new swimmers and an empty physical profile", async () => {
    db.swimMember.findFirst.mockResolvedValueOnce(member({ level: "beginner" }));
    kids.mockResolvedValueOnce({ latest: null, evolution: { height: [] } });
    const body = await (await getDetails(req(), swimmer)).json();
    expect(body.teammates).toEqual([]);
    expect(body.physical).toBeNull();
    expect(db.swimMember.findMany).not.toHaveBeenCalled();
  });
});

describe("POST requests", () => {
  const pay = { kind: "payment", method: "baridi_mob", amountDA: 1500 };

  it("keeps a declared payment as a request and never as money", async () => {
    const res = await createRequest(req("POST", { ...pay, note: "Virement ce matin" }), swimmer);
    expect(res.status).toBe(201);
    expect(memberRequestResponseSchema.safeParse(await res.json()).success).toBe(true);
    expect(db.swimMember.findFirst.mock.calls[0][0].where).toEqual(linked);
    expect(db.swimMemberRequest.create.mock.calls[0][0].data).toEqual({
      memberId: "mem_1",
      accountId: "acc_1",
      kind: "payment",
      method: "baridi_mob",
      amountDA: 1500,
      targetDuration: null,
      note: "Virement ce matin",
    });
  });

  it("refuses more than what is left, a second open request, and a settled swimmer", async () => {
    expect((await createRequest(req("POST", { ...pay, amountDA: 1501 }), swimmer)).status).toBe(400);
    db.swimMemberRequest.count.mockResolvedValueOnce(1);
    expect(await (await createRequest(req("POST", pay), swimmer)).json()).toEqual({ error: "REQUEST_PENDING" });
    db.swimMember.findFirst.mockResolvedValueOnce(member({ priceDA: 1000 }));
    expect(await (await createRequest(req("POST", pay), swimmer)).json()).toEqual({ error: "NOTHING_DUE" });
    db.swimMember.findFirst.mockResolvedValueOnce(null);
    expect((await createRequest(req("POST", pay), swimmer)).status).toBe(404);
    expect(db.swimMemberRequest.create).not.toHaveBeenCalled();
  });

  it("answers REQUEST_PENDING when two taps reach the database together", async () => {
    db.swimMemberRequest.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("unique", { code: "P2002", clientVersion: "x" })
    );
    const res = await createRequest(req("POST", pay), swimmer);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "REQUEST_PENDING" });
  });

  it("prices an upgrade itself, and only a longer one", async () => {
    const details = await (await getDetails(req(), swimmer)).json();
    const gold = details.upgrade.options[0];
    await createRequest(req("POST", { kind: "upgrade", duration: "6m", method: "cash", amountDA: 1 }), swimmer);
    expect(db.swimMemberRequest.create.mock.calls[0][0].data).toMatchObject({
      kind: "upgrade",
      targetDuration: "6m",
      amountDA: gold.leftDA,
    });
    expect((await createRequest(req("POST", { kind: "upgrade", duration: "3m", method: "cash" }), swimmer)).status).toBe(400);
  });

  it("asks a monthly swimmer to settle older months before a longer plan", async () => {
    db.swimMember.findFirst.mockResolvedValueOnce(
      member({ duration: "1m", formula: "G10 Starter (1m)", priceDA: 1000, payments: [] })
    );
    vi.useFakeTimers({ now: new Date("2026-12-10T12:00:00Z"), toFake: ["Date"] });
    const res = await createRequest(req("POST", { kind: "upgrade", duration: "6m", method: "cash" }), swimmer);
    vi.useRealTimers();
    expect(await res.json()).toEqual({ error: "SETTLE_FIRST" });
  });

  it("stops after too many requests", async () => {
    rateLimit.mockResolvedValueOnce({ limited: true });
    expect((await createRequest(req("POST", pay), swimmer)).status).toBe(429);
  });

  it("cancels only a pending request of a linked swimmer", async () => {
    const params = { params: Promise.resolve({ requestId: "r1" }) };
    expect((await cancelRequest(req("POST"), params)).status).toBe(200);
    expect(db.swimMemberRequest.updateMany.mock.calls[0][0].where).toEqual({
      id: "r1",
      status: "pending",
      member: { appAccountLinks: { some: { accountId: "acc_1" } } },
    });
    db.swimMemberRequest.updateMany.mockResolvedValueOnce({ count: 0 });
    expect((await cancelRequest(req("POST"), params)).status).toBe(404);
  });
});

describe("staff answers", () => {
  const params = { params: Promise.resolve({ id: "r1" }) };
  const paidSince = { id: "p2", amount: 500, method: "cash", notes: null, paidAt: new Date("2026-12-21"), createdAt: new Date("2026-12-21") };

  it("needs a staff session", async () => {
    const error = new Response(null, { status: 401 });
    adminSession.mockResolvedValue({ session: null, error });
    expect((await listRequests(req())).status).toBe(401);
    expect((await decide(req("POST", { decision: "approved" }), params)).status).toBe(401);
    expect(db.swimMemberRequest.updateMany).not.toHaveBeenCalled();
  });

  it("cannot approve before the money is in the ERP", async () => {
    db.swimMemberRequest.findUnique.mockResolvedValue({ ...row(), member: member() });
    expect((await decide(req("POST", { decision: "approved" }), params)).status).toBe(409);
    expect(db.swimMemberRequest.updateMany).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();

    db.swimMemberRequest.findUnique.mockResolvedValue({ ...row(), member: member({ payments: [paidSince] }) });
    expect((await decide(req("POST", { decision: "approved" }), params)).status).toBe(200);
    expect(push).toHaveBeenCalledWith("mem_1", "payment", "approved");
    expect(audit).toHaveBeenCalledOnce();
  });

  it("rejects with a message, once", async () => {
    db.swimMemberRequest.findUnique.mockResolvedValue({ ...row(), member: member() });
    expect((await decide(req("POST", { decision: "rejected", note: "Rien reçu" }), params)).status).toBe(200);
    expect(db.swimMemberRequest.updateMany.mock.calls[0][0].data).toMatchObject({ status: "rejected", decisionNote: "Rien reçu" });
    db.swimMemberRequest.findUnique.mockResolvedValue({ ...row({ status: "rejected" }), member: member() });
    expect((await decide(req("POST", { decision: "rejected" }), params)).status).toBe(409);
  });

  it("lists requests with what is left to pay and whether it is already recorded", async () => {
    db.swimMemberRequest.findMany.mockResolvedValueOnce([{ ...row(), account: { phone: "213555000000" }, member: member() }]);
    const body = await (await listRequests(req())).json();
    expect(db.swimMemberRequest.findMany.mock.calls[0][0].where).toEqual({ status: "pending" });
    expect(body.requests[0]).toMatchObject({ leftDA: 1500, applied: false, requestedByPhone: "213555000000" });
    expect(body.requests[0].member.groups).toEqual([expect.objectContaining({ id: "g1", name: "Groupe Test" })]);
  });
});
