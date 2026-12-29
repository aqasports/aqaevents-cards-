/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const { db, putStaff } = vi.hoisted(() => ({
  putStaff: vi.fn(),
  db: {
    aiActionQueue: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    swimGroup: { findUnique: vi.fn() },
    swimGroupStaff: { findMany: vi.fn() },
    coach: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  } as any,
}));
vi.mock("@/lib/prisma", () => ({ prisma: db, isSqlite: true }));
vi.mock("@/lib/audit", () => ({ logAdminAction: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({
  requireAdminSession: vi.fn(),
  requireSuperAdminSession: vi.fn().mockResolvedValue({ session: { user: { id: "super-1", role: "super_admin" } }, error: null }),
}));
vi.mock("@/app/api/admin/swim/coaching/groups/[id]/staff/route", () => ({ PUT: putStaff }));

import { POST } from "./[id]/approve/route";
import { logAdminAction } from "@/lib/audit";

const approve = async () => {
  const res = await POST(new NextRequest("http://localhost/x", { method: "POST" }), { params: Promise.resolve({ id: "q1" }) });
  return { status: res!.status, body: await res!.json() };
};
const item = (groupId: string, before: object = { coachName: null, staff: [] }) => ({ summary: `Change ${groupId}.`, input: { groupId, leadCoachId: "c1" }, before });
const queued = (items: object[], status = "pending") =>
  db.aiActionQueue.findUnique.mockResolvedValue({ id: "q1", status, actionType: "set_group_coaches", proposedPayload: JSON.stringify({ summary: "Changes", items }) });
const saved = () => db.aiActionQueue.update.mock.calls.map(([{ data }]: any) => data);
const results = () => JSON.parse(saved().filter((d: any) => d.proposedPayload).at(-1).proposedPayload).items.map((i: any) => i.result?.status);

beforeEach(() => {
  for (const fn of [putStaff, ...Object.values<any>(db).flatMap((m) => (typeof m === "function" ? [m] : Object.values(m)))]) (fn as any).mockReset();
  vi.mocked(logAdminAction).mockClear();
  db.aiActionQueue.updateMany.mockResolvedValue({ count: 1 });
  db.swimGroup.findUnique.mockImplementation(async ({ where }: any) => ({ id: where.id, name: where.id, active: true, coachName: null }));
  db.swimGroupStaff.findMany.mockResolvedValue([]);
  db.coach.findUnique.mockResolvedValue({ id: "c1", name: "Coach", active: true });
  putStaff.mockImplementation(async () => NextResponse.json({}));
});
afterEach(() => vi.useRealTimers());

describe("approving a list of swimming changes", () => {
  it("runs each one through its own page's route, then marks the proposal done", async () => {
    queued([item("g1"), item("g2")]);
    const { status, body } = await approve();
    expect(status).toBe(200);
    expect(body).toMatchObject({ total: 2, done: 2, remaining: 0, errors: [] });
    expect(await putStaff.mock.calls[1][1].params).toEqual({ id: "g2" });
    expect(await putStaff.mock.calls[0][0].json()).toEqual({ leadCoachId: "c1", assistantCoachIds: [] });
    expect(db.aiActionQueue.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: "q1", status: "pending" }, data: { executedAt: null } });
    expect(saved().at(-1)).toEqual({ executedAt: expect.any(Date) });
  });

  it("skips a record that changed since, does the others, and says which", async () => {
    queued([item("g1", { coachName: "Someone", staff: [] }), item("g2")]);
    const { body } = await approve();
    expect(body).toMatchObject({ done: 1, remaining: 0 });
    expect(body.errors[0]).toContain("Change g1. This record changed");
    expect(putStaff).toHaveBeenCalledTimes(1);
    expect(results()).toEqual(["refused", "done"]);
  });

  it("goes back to waiting when every change was refused", async () => {
    queued([item("g1")]);
    putStaff.mockResolvedValue(NextResponse.json({ error: "Coach not found" }, { status: 400 }));
    const { status, body } = await approve();
    expect(status).toBe(409);
    expect(body.error).toContain("Coach not found");
    expect(saved().at(-1).status).toBe("pending");
    expect(results()).toEqual([undefined]);
    expect(logAdminAction).not.toHaveBeenCalled();
  });

  it("never offers again a change that may have been made", async () => {
    queued([item("g1")]);
    putStaff.mockRejectedValue(new Error("connection lost"));
    const { body } = await approve();
    expect(results()).toEqual(["unconfirmed"]);
    expect(saved().at(-1)).toEqual({ executedAt: null });
    expect(body.errors[0]).not.toContain("connection lost");
  });

  it("stops before the server's time limit and goes on from there, without repeating", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    putStaff.mockImplementation(async () => {
      vi.setSystemTime(Date.now() + 7_000);
      return NextResponse.json({});
    });
    queued([item("g1"), item("g2")]);
    expect((await approve()).body).toMatchObject({ done: 1, remaining: 1 });
    expect(saved().at(-1).status).toBe("pending");
    expect(logAdminAction).not.toHaveBeenCalled();

    queued([{ ...item("g1"), result: { status: "done" } }, item("g2")]);
    expect((await approve()).body).toMatchObject({ done: 2, remaining: 0 });
    expect(await Promise.all(putStaff.mock.calls.map(async (c) => (await c[1].params).id))).toEqual(["g1", "g2"]);
  });

  it("does nothing when someone else decided first, or the proposal is not readable", async () => {
    queued([item("g1")]);
    db.aiActionQueue.updateMany.mockResolvedValue({ count: 0 });
    expect((await approve()).status).toBe(400);
    queued([item("g1")], "rejected");
    expect((await approve()).status).toBe(400);
    queued([]);
    expect((await approve()).status).toBe(400);
    expect(putStaff).not.toHaveBeenCalled();
  });
});
