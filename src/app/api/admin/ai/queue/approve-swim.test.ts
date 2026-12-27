/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const { db, assign } = vi.hoisted(() => ({
  assign: vi.fn(),
  db: {
    aiActionQueue: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    swimLead: { updateMany: vi.fn() },
    swimMember: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  } as any,
}));
vi.mock("@/lib/prisma", () => ({ prisma: db, isSqlite: true }));
vi.mock("@/lib/audit", () => ({ logAdminAction: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({
  requireSuperAdminSession: vi.fn().mockResolvedValue({ session: { user: { id: "super-1", role: "super_admin" } }, error: null }),
}));
vi.mock("@/app/api/admin/swim/groups/[id]/assign/route", () => ({ POST: assign }));

import { POST } from "./[id]/approve/route";
import { logAdminAction } from "@/lib/audit";

const approve = () =>
  POST(new NextRequest("http://localhost/api/admin/ai/queue/q1/approve", { method: "POST" }), { params: Promise.resolve({ id: "q1" }) });
const queued = (actionType: string, payload: object) =>
  db.aiActionQueue.findUnique.mockResolvedValue({ id: "q1", status: "pending", actionType, proposedPayload: JSON.stringify(payload) });

beforeEach(() => {
  for (const fn of [assign, ...Object.values<any>(db).flatMap((m) => (typeof m === "function" ? [m] : Object.values(m)))]) (fn as any).mockReset();
  vi.mocked(logAdminAction).mockClear();
  db.$transaction.mockImplementation((work: any) => work(db));
  db.aiActionQueue.updateMany.mockResolvedValue({ count: 1 });
});

describe("approving a lead status", () => {
  const payload = { leadId: "l1", status: "called", fromStatus: "pending" };

  it("changes the lead only from the status it had when proposed", async () => {
    queued("UPDATE_LEAD_STATUS", payload);
    db.swimLead.updateMany.mockResolvedValue({ count: 1 });
    expect((await approve()).status).toBe(200);
    expect(db.swimLead.updateMany).toHaveBeenCalledWith({ where: { id: "l1", status: "pending" }, data: { status: "called" } });
  });

  it("throws inside the transaction when the lead moved on, so the approval is undone", async () => {
    queued("UPDATE_LEAD_STATUS", payload);
    db.swimLead.updateMany.mockResolvedValue({ count: 0 });
    let undone = false;
    db.$transaction.mockImplementation((work: any) => work(db).catch((err: unknown) => { undone = true; throw err; }));
    expect((await approve()).status).toBe(409);
    expect(undone).toBe(true);
    expect(logAdminAction).not.toHaveBeenCalled();
  });

  it("refuses a payload that would confirm a lead", async () => {
    queued("UPDATE_LEAD_STATUS", { ...payload, status: "confirmed" });
    expect((await approve()).status).toBe(400);
    expect(db.swimLead.updateMany).not.toHaveBeenCalled();
  });
});

describe("approving a group move", () => {
  const payload = { memberId: "m1", toGroupId: "g2", fromGroupIds: ["g1"] };

  it("uses the group page's route and is marked done only after it worked", async () => {
    queued("MOVE_SWIMMER_GROUP", payload);
    db.swimMember.findUnique.mockResolvedValue({ groupId: "g1", notes: null });
    assign.mockImplementation(async () => {
      expect(db.aiActionQueue.updateMany.mock.calls[0][0].data.executedAt).toBeNull();
      expect(db.aiActionQueue.update).not.toHaveBeenCalled();
      return NextResponse.json({});
    });
    db.aiActionQueue.update.mockResolvedValue({ id: "q1", executedAt: new Date() });
    const res = await approve();
    expect(res.status).toBe(200);
    expect((await res.json()).queueItem.executedAt).toBeTruthy();
    expect(await assign.mock.calls[0][0].json()).toEqual({ memberId: "m1" });
    expect(await assign.mock.calls[0][1].params).toEqual({ id: "g2" });
    expect(db.aiActionQueue.update).toHaveBeenCalledWith({ where: { id: "q1" }, data: { executedAt: expect.any(Date) } });
  });

  it("goes back to waiting when the group refuses", async () => {
    queued("MOVE_SWIMMER_GROUP", payload);
    db.swimMember.findUnique.mockResolvedValue({ groupId: "g1", notes: null });
    assign.mockResolvedValue(NextResponse.json({ error: "Group is at full capacity (20)" }, { status: 409 }));
    const res = await approve();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain("full capacity");
    expect(db.aiActionQueue.updateMany.mock.calls[1][0].data.status).toBe("pending");
    expect(logAdminAction).not.toHaveBeenCalled();
  });

  it("does nothing when the swimmer changed group since", async () => {
    queued("MOVE_SWIMMER_GROUP", payload);
    db.swimMember.findUnique.mockResolvedValue({ groupId: "g9", notes: null });
    expect((await approve()).status).toBe(409);
    expect(db.aiActionQueue.updateMany).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
});
