import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db, rateLimit } = vi.hoisted(() => ({
  db: {
    swimMember: { findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    swimGroup: { findMany: vi.fn(), findUnique: vi.fn() },
    swimGroupChangeRequest: { findMany: vi.fn(), count: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    swimLead: { create: vi.fn() },
  },
  rateLimit: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rate-limit", () => ({
  checkAndIncrement: rateLimit,
  getClientIp: vi.fn(() => "127.0.0.1"),
}));

import { GET as getGroups } from "./swimmers/[id]/groups/route";
import { POST as createRequest } from "./swimmers/[id]/group-requests/route";
import { POST as answerGroup } from "./swimmers/[id]/group-response/route";
import { POST as cancelRequest } from "./group-requests/[requestId]/cancel/route";
import { signMemberAccessToken } from "@/lib/member-auth";
import { memberGroupsResponseSchema } from "@/lib/member-contract";

const auth = () => ({ Authorization: `Bearer ${signMemberAccessToken("acc_1", "ses_1")}` });
const swimmer = (id = "mem_1") => ({ params: Promise.resolve({ id }) });

function req(url: string, method = "GET", body?: unknown, withAuth = true) {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json", ...(withAuth ? auth() : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function group(id: string, name: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name,
    level: "beginner",
    schedule: "Samedi 18:00 · Azal",
    capacity: 10,
    category: "enfants",
    active: true,
    _count: { swimmers: 4 },
    ...overrides,
  };
}

const memberRow = {
  id: "mem_1",
  category: "enfants",
  groupId: "grp_a",
  notes: "[DEBT:1000]",
  groupStatus: "accepted",
};

beforeEach(() => {
  vi.clearAllMocks();
  rateLimit.mockResolvedValue({ limited: false });
  db.swimMember.findFirst.mockResolvedValue(memberRow);
  db.swimMember.findMany.mockResolvedValue([]);
  db.swimGroup.findMany.mockResolvedValue([
    group("grp_a", "Kids Dauphins"),
    group("grp_b", "Kids Requins", { _count: { swimmers: 10 } }),
    group("grp_h", "Hommes Soir", { category: "homme" }),
  ]);
  db.swimGroup.findUnique.mockResolvedValue({ id: "grp_b", name: "Kids Requins", active: true, category: "enfants" });
  db.swimGroupChangeRequest.findMany.mockResolvedValue([]);
  db.swimGroupChangeRequest.count.mockResolvedValue(0);
  db.swimGroupChangeRequest.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "req_1",
    kind: data.kind,
    fromGroupId: data.fromGroupId,
    status: "pending",
    note: data.note,
    decisionNote: null,
    createdAt: new Date("2026-11-27T10:00:00Z"),
    decidedAt: null,
    toGroup: { name: "Kids Requins" },
  }));
  db.swimGroupChangeRequest.updateMany.mockResolvedValue({ count: 1 });
  db.swimMember.update.mockResolvedValue({});
  db.swimLead.create.mockResolvedValue({ id: "lead_1" });
});

describe("GET /api/members/swimmers/[id]/groups", () => {
  it("needs a member token", async () => {
    expect((await getGroups(req("/api/members/swimmers/mem_1/groups", "GET", undefined, false), swimmer())).status).toBe(401);
  });

  it("is scoped to swimmers linked to the account", async () => {
    db.swimMember.findFirst.mockResolvedValueOnce(null);
    const res = await getGroups(req("/api/members/swimmers/mem_1/groups"), swimmer());
    expect(res.status).toBe(404);
    expect(db.swimMember.findFirst.mock.calls[0][0].where).toEqual({
      id: "mem_1",
      appAccountLinks: { some: { accountId: "acc_1" } },
    });
  });

  it("lists current groups and open groups of the same category only, without notes", async () => {
    const res = await getGroups(req("/api/members/swimmers/mem_1/groups"), swimmer());
    const body = await res.json();
    expect(memberGroupsResponseSchema.safeParse(body).success).toBe(true);
    expect(body.current.map((g: { id: string }) => g.id)).toEqual(["grp_a"]);
    expect(body.options.map((g: { id: string }) => g.id)).toEqual(["grp_b"]);
    expect(body.options[0].placesLeft).toBe(0);
    expect(JSON.stringify(body)).not.toContain("DEBT");
  });

  it("says proposed only when there is a group to answer about", async () => {
    db.swimMember.findFirst.mockResolvedValueOnce({ ...memberRow, groupStatus: "proposed" });
    const withGroup = await (await getGroups(req("/api/members/swimmers/mem_1/groups"), swimmer())).json();
    expect(withGroup.groupStatus).toBe("proposed");

    db.swimMember.findFirst.mockResolvedValueOnce({ ...memberRow, groupStatus: "proposed", groupId: null });
    const without = await (await getGroups(req("/api/members/swimmers/mem_1/groups"), swimmer())).json();
    expect(without.groupStatus).toBe("none");
  });

  it("takes swimmers holding a group as their second one off the places left", async () => {
    const before = await (await getGroups(req("/api/members/swimmers/mem_1/groups"), swimmer())).json();
    db.swimMember.findMany.mockResolvedValueOnce([{ groupId: "grp_x", notes: "[GROUPS:grp_x,grp_a]" }]);
    const after = await (await getGroups(req("/api/members/swimmers/mem_1/groups"), swimmer())).json();
    expect(after.current[0].placesLeft).toBe(before.current[0].placesLeft - 1);
  });
});

describe("POST /api/members/swimmers/[id]/group-requests", () => {
  it("creates a pending move request from the only current group", async () => {
    const res = await createRequest(
      req("/api/members/swimmers/mem_1/group-requests", "POST", { kind: "move", toGroupId: "grp_b", note: "Le samedi convient mieux" }),
      swimmer()
    );
    expect(res.status).toBe(201);
    expect(db.swimGroupChangeRequest.create.mock.calls[0][0].data).toEqual({
      memberId: "mem_1",
      accountId: "acc_1",
      kind: "move",
      fromGroupId: "grp_a",
      toGroupId: "grp_b",
      note: "Le samedi convient mieux",
    });
    expect((await res.json()).request.status).toBe("pending");
  });

  it("refuses a second pending request", async () => {
    db.swimGroupChangeRequest.count.mockResolvedValueOnce(1);
    const res = await createRequest(
      req("/api/members/swimmers/mem_1/group-requests", "POST", { kind: "add", toGroupId: "grp_b" }),
      swimmer()
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "REQUEST_PENDING" });
    expect(db.swimGroupChangeRequest.create).not.toHaveBeenCalled();
  });

  it("refuses a group of another category", async () => {
    db.swimGroup.findUnique.mockResolvedValueOnce({ id: "grp_h", name: "Hommes Soir", active: true, category: "homme" });
    const res = await createRequest(
      req("/api/members/swimmers/mem_1/group-requests", "POST", { kind: "add", toGroupId: "grp_h" }),
      swimmer()
    );
    expect(await res.json()).toEqual({ error: "GROUP_NOT_AVAILABLE" });
  });

  it("refuses an unlinked swimmer, a long note and too many requests", async () => {
    db.swimMember.findFirst.mockResolvedValueOnce(null);
    expect(
      (await createRequest(req("/api/members/swimmers/mem_9/group-requests", "POST", { kind: "add", toGroupId: "grp_b" }), swimmer("mem_9"))).status
    ).toBe(404);

    const longNote = await createRequest(
      req("/api/members/swimmers/mem_1/group-requests", "POST", { kind: "add", toGroupId: "grp_b", note: "x".repeat(501) }),
      swimmer()
    );
    expect(longNote.status).toBe(400);

    rateLimit.mockResolvedValueOnce({ limited: true });
    const limited = await createRequest(
      req("/api/members/swimmers/mem_1/group-requests", "POST", { kind: "add", toGroupId: "grp_b" }),
      swimmer()
    );
    expect(limited.status).toBe(429);
  });
});

describe("POST /api/members/group-requests/[requestId]/cancel", () => {
  it("only cancels a pending request of a linked swimmer", async () => {
    const res = await cancelRequest(req("/api/members/group-requests/req_1/cancel", "POST", {}), {
      params: Promise.resolve({ requestId: "req_1" }),
    });
    expect(res.status).toBe(200);
    expect(db.swimGroupChangeRequest.updateMany.mock.calls[0][0].where).toEqual({
      id: "req_1",
      status: "pending",
      member: { appAccountLinks: { some: { accountId: "acc_1" } } },
    });

    db.swimGroupChangeRequest.updateMany.mockResolvedValueOnce({ count: 0 });
    const other = await cancelRequest(req("/api/members/group-requests/req_2/cancel", "POST", {}), {
      params: Promise.resolve({ requestId: "req_2" }),
    });
    expect(other.status).toBe(404);
  });
});

describe("POST /api/members/swimmers/[id]/group-response", () => {
  const proposed = {
    id: "mem_1",
    swimId: "SWM-000123",
    groupId: "grp_a",
    notes: null,
    groupStatus: "proposed",
    fullName: "Lina Benali",
    phone: "0555123456",
    email: null,
    category: "enfants",
    level: "beginner",
    formula: "G10",
    duration: "3m",
  };

  it("accepts a proposed group", async () => {
    db.swimMember.findFirst.mockResolvedValueOnce(proposed);
    const res = await answerGroup(req("/api/members/swimmers/mem_1/group-response", "POST", { accept: true }), swimmer());
    expect(await res.json()).toEqual({ groupStatus: "accepted" });
    expect(db.swimMember.update).toHaveBeenCalledWith({ where: { id: "mem_1" }, data: { groupStatus: "accepted" } });
    expect(db.swimLead.create).not.toHaveBeenCalled();
  });

  it("declines like the public profile page, creating the waiting-list lead", async () => {
    db.swimMember.findFirst.mockResolvedValueOnce(proposed);
    const res = await answerGroup(
      req("/api/members/swimmers/mem_1/group-response", "POST", { accept: false, reason: "Horaire trop tard" }),
      swimmer()
    );
    expect(await res.json()).toEqual({ groupStatus: "rejected" });
    expect(db.swimMember.update).toHaveBeenCalledWith({
      where: { id: "mem_1" },
      data: { groupStatus: "rejected", rejectionReason: "Horaire trop tard" },
    });
    expect(db.swimLead.create.mock.calls[0][0].data).toMatchObject({
      fullName: "Lina Benali",
      phone: "0555123456",
      status: "pending",
    });
  });

  it("refuses an answer from a swimmer marked proposed who has no group", async () => {
    db.swimMember.findFirst.mockResolvedValueOnce({ ...proposed, groupId: null });
    const res = await answerGroup(req("/api/members/swimmers/mem_1/group-response", "POST", { accept: true }), swimmer());
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "NOTHING_TO_ANSWER" });
    expect(db.swimMember.update).not.toHaveBeenCalled();
  });

  it("refuses when no group is waiting for an answer", async () => {
    const res = await answerGroup(req("/api/members/swimmers/mem_1/group-response", "POST", { accept: true }), swimmer());
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "NOTHING_TO_ANSWER" });
  });
});
