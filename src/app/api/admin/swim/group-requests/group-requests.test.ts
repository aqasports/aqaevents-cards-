import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const { db, adminSession, audit, push } = vi.hoisted(() => ({
  db: {
    swimGroupChangeRequest: { findMany: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
    swimGroup: { findMany: vi.fn() },
    swimMember: { findMany: vi.fn() },
  },
  adminSession: vi.fn(),
  audit: vi.fn(),
  push: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/api-auth", () => ({ requireAdminSession: adminSession }));
vi.mock("@/lib/audit", () => ({ logAdminAction: audit }));
vi.mock("@/lib/rate-limit", () => ({ getClientIp: vi.fn(() => "127.0.0.1") }));
vi.mock("@/lib/member-push", () => ({ scheduleGroupDecisionPush: push }));

import { GET as list } from "./route";
import { GET as getOne } from "./[id]/route";
import { POST as decide } from "./[id]/decide/route";
import { encodeMemberGroupIds } from "@/lib/swim-groups";

const params = { params: Promise.resolve({ id: "req_1" }) };

function request(url: string, method = "GET", body?: unknown) {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function requestRow(memberNotes: string | null, groupId: string | null, overrides: Record<string, unknown> = {}) {
  return {
    id: "req_1",
    kind: "move",
    fromGroupId: "grp_a",
    toGroupId: "grp_b",
    status: "pending",
    note: "Le samedi convient mieux",
    createdAt: new Date("2026-11-27T10:00:00Z"),
    member: { id: "mem_1", swimId: "SWM-000123", groupId, notes: memberNotes },
    toGroup: { name: "Kids Requins" },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  adminSession.mockResolvedValue({ session: { user: { id: "admin_1" } }, error: null });
  db.swimGroupChangeRequest.updateMany.mockResolvedValue({ count: 1 });
  // One swimmer holds grp_b as a second group, so it has one place less than the database count says.
  db.swimMember.findMany.mockResolvedValue([{ groupId: "grp_x", notes: "[GROUPS:grp_x,grp_b]" }]);
  db.swimGroup.findMany.mockResolvedValue([
    { id: "grp_a", name: "Kids Dauphins" },
    { id: "grp_b", name: "Kids Requins" },
  ]);
});

describe("admin group requests", () => {
  it("requires an admin session", async () => {
    adminSession.mockResolvedValueOnce({
      session: null,
      error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    });
    expect((await list(request("/api/admin/swim/group-requests"))).status).toBe(401);
  });

  it("lists pending requests with current and target groups, without member notes", async () => {
    db.swimGroupChangeRequest.findMany.mockResolvedValueOnce([
      {
        id: "req_1",
        kind: "move",
        fromGroupId: "grp_a",
        toGroupId: "grp_b",
        status: "pending",
        note: null,
        decisionNote: null,
        createdAt: new Date("2026-11-27T10:00:00Z"),
        decidedAt: null,
        account: { phone: "213555123456" },
        member: { id: "mem_1", swimId: "SWM-000123", fullName: "Lina Benali", category: "enfants", groupId: "grp_a", notes: "[DEBT:1000]" },
        toGroup: { id: "grp_b", name: "Kids Requins", capacity: 10, active: true, _count: { swimmers: 7 } },
      },
    ]);
    const body = await (await list(request("/api/admin/swim/group-requests"))).json();
    expect(db.swimGroupChangeRequest.findMany.mock.calls[0][0].where).toEqual({ status: "pending" });
    expect(body.requests[0]).toMatchObject({
      currentGroups: [{ id: "grp_a", name: "Kids Dauphins" }],
      fromGroup: { id: "grp_a", name: "Kids Dauphins" },
      toGroup: { id: "grp_b", placesLeft: 2 },
      requestedByPhone: "213555123456",
    });
    expect(JSON.stringify(body)).not.toContain("DEBT");
  });

  it("gives the groups to pre-fill on the swimmer page", async () => {
    db.swimGroupChangeRequest.findUnique.mockResolvedValueOnce(requestRow(null, "grp_a"));
    const body = await (await getOne(request("/api/admin/swim/group-requests/req_1"), params)).json();
    expect(body.currentGroupIds).toEqual(["grp_a"]);
    expect(body.proposedGroupIds).toEqual(["grp_b"]);
  });

  it("refuses approval until the swimmer's groups match the request", async () => {
    db.swimGroupChangeRequest.findUnique.mockResolvedValueOnce(requestRow(null, "grp_a"));
    const res = await decide(request("/api/admin/swim/group-requests/req_1/decide", "POST", { decision: "approved" }), params);
    expect(res.status).toBe(409);
    expect(db.swimGroupChangeRequest.updateMany).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("approves once the change is saved, logs it and notifies the family", async () => {
    db.swimGroupChangeRequest.findUnique.mockResolvedValueOnce(requestRow(encodeMemberGroupIds("", ["grp_b"]), "grp_b"));
    const res = await decide(request("/api/admin/swim/group-requests/req_1/decide", "POST", { decision: "approved" }), params);
    expect(await res.json()).toEqual({ ok: true, status: "approved" });
    expect(db.swimGroupChangeRequest.updateMany).toHaveBeenCalledWith({
      where: { id: "req_1", status: "pending" },
      data: expect.objectContaining({ status: "approved", decidedByAdminId: "admin_1" }),
    });
    expect(audit.mock.calls[0][1]).toBe("MEMBER_GROUP_REQUEST_APPROVED");
    expect(push).toHaveBeenCalledWith("mem_1", "approved", "Kids Requins");
  });

  it("rejects with a message at any time, and only once", async () => {
    db.swimGroupChangeRequest.findUnique.mockResolvedValueOnce(requestRow(null, "grp_a"));
    const res = await decide(
      request("/api/admin/swim/group-requests/req_1/decide", "POST", { decision: "rejected", note: "Groupe complet ce trimestre" }),
      params
    );
    expect(await res.json()).toEqual({ ok: true, status: "rejected" });
    expect(db.swimGroupChangeRequest.updateMany.mock.calls[0][0].data).toMatchObject({
      status: "rejected",
      decisionNote: "Groupe complet ce trimestre",
    });
    expect(push).toHaveBeenCalledWith("mem_1", "rejected", "Kids Requins");

    db.swimGroupChangeRequest.findUnique.mockResolvedValueOnce(requestRow(null, "grp_a", { status: "rejected" }));
    const again = await decide(request("/api/admin/swim/group-requests/req_1/decide", "POST", { decision: "rejected" }), params);
    expect(again.status).toBe(409);
  });
});
