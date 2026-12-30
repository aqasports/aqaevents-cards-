import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const { db, adminSession, audit, push } = vi.hoisted(() => ({
  db: {
    chatThread: { findMany: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    chatMessage: { findMany: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    chatReport: { findMany: vi.fn(), updateMany: vi.fn() },
    chatReadMarker: { upsert: vi.fn() },
    swimMember: { findMany: vi.fn() },
    coach: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
  adminSession: vi.fn(),
  audit: vi.fn(),
  push: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/api-auth", () => ({ requireAdminSession: adminSession }));
vi.mock("@/lib/audit", () => ({ logAdminAction: audit }));
vi.mock("@/lib/rate-limit", () => ({ getClientIp: vi.fn(() => "127.0.0.1") }));
vi.mock("@/lib/member-chat", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/member-chat")>();
  return { ...actual, scheduleChatPush: push };
});

import { GET as listThreads } from "./threads/route";
import { PATCH as patchThread } from "./threads/[id]/route";
import { GET as readMessages, POST as postMessage } from "./threads/[id]/messages/route";
import { PATCH as patchMessage } from "./messages/[id]/route";
import { POST as resolveReport } from "./reports/[id]/resolve/route";

const params = (id: string) => ({ params: Promise.resolve({ id }) });
function req(url: string, method = "GET", body?: unknown) {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  adminSession.mockResolvedValue({ session: { user: { id: "admin_1" } }, error: null });
  db.chatThread.updateMany.mockResolvedValue({ count: 1 });
  db.chatMessage.updateMany.mockResolvedValue({ count: 1 });
  db.chatReport.updateMany.mockResolvedValue({ count: 1 });
  db.swimMember.findMany.mockResolvedValue([{ id: "mem_yanis", fullName: "Yanis Kaci", category: "homme" }]);
  db.coach.findMany.mockResolvedValue([]);
});

describe("admin chat", () => {
  it("requires an admin session", async () => {
    adminSession.mockResolvedValueOnce({ session: null, error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) });
    expect((await listThreads()).status).toBe(401);
  });

  it("shows staff the text of hidden messages, the reason and the reports", async () => {
    db.chatThread.findUnique.mockResolvedValueOnce({
      id: "thr_g",
      kind: "group",
      groupId: "grp_a",
      memberId: null,
      coachId: null,
      isLocked: false,
      group: { name: "Hommes Soir" },
      member: null,
      coach: null,
    });
    db.chatMessage.findMany.mockResolvedValueOnce([
      {
        id: "msg_1",
        threadId: "thr_g",
        senderKind: "member",
        senderAccountId: "acc_2",
        senderMemberId: "mem_yanis",
        senderCoachId: null,
        body: "Texte masque",
        hiddenAt: new Date(),
        hiddenReason: "Insulte",
        hiddenByAdminId: "admin_1",
        createdAt: new Date("2026-11-27T18:00:00Z"),
        reports: [{ id: "rep_1", reason: "Insulte", status: "open", createdAt: new Date(), reporterAccountId: "acc_3", reporterCoachId: null }],
      },
    ]);
    const body = await (await readMessages(req("/api/admin/swim/chat/threads/thr_g/messages"), params("thr_g"))).json();
    expect(body.messages[0]).toMatchObject({
      body: "Texte masque",
      hidden: true,
      hiddenReason: "Insulte",
      sender: { name: "Yanis Kaci" },
      reports: [{ id: "rep_1", by: "family", status: "open" }],
    });
  });

  it("keeps conversations between coaches private: reported messages only, no reply", async () => {
    db.chatThread.findMany.mockResolvedValue([]);
    await listThreads();
    expect(db.chatThread.findMany.mock.calls[0][0].where).toEqual({ kind: { in: ["group", "direct"] } });

    db.chatThread.findUnique.mockResolvedValue({ id: "t_c", kind: "coach_direct", groupId: null, memberId: null, coachId: "c1", coach2Id: "c2", isLocked: false });
    db.chatMessage.findMany.mockResolvedValue([]);
    await readMessages(req("/api/admin/swim/chat/threads/t_c/messages"), params("t_c"));
    expect(JSON.stringify(db.chatMessage.findMany.mock.calls[0][0].where)).toContain('"reports":{"some":{}}');
    const reply = await postMessage(req("/api/admin/swim/chat/threads/t_c/messages", "POST", { clientMutationId: "msg_12345678", body: "AQA" }), params("t_c"));
    expect(reply.status).toBe(404);
    expect(db.chatMessage.create).not.toHaveBeenCalled();
  });

  it("hides and shows a message, with an audit entry", async () => {
    await patchMessage(req("/api/admin/swim/chat/messages/msg_1", "PATCH", { hidden: true, reason: "Insulte" }), params("msg_1"));
    expect(db.chatMessage.updateMany.mock.calls[0][0].data).toMatchObject({ hiddenByAdminId: "admin_1", hiddenReason: "Insulte" });
    expect(audit.mock.calls[0][1]).toBe("CHAT_MESSAGE_HIDDEN");
    await patchMessage(req("/api/admin/swim/chat/messages/msg_1", "PATCH", { hidden: false }), params("msg_1"));
    expect(db.chatMessage.updateMany.mock.calls[1][0].data).toEqual({ hiddenAt: null, hiddenByAdminId: null, hiddenReason: null });
  });

  it("locks team threads only", async () => {
    await patchThread(req("/api/admin/swim/chat/threads/thr_g", "PATCH", { locked: true }), params("thr_g"));
    expect(db.chatThread.updateMany).toHaveBeenCalledWith({ where: { id: "thr_g", kind: "group" }, data: { isLocked: true } });
    db.chatThread.updateMany.mockResolvedValueOnce({ count: 0 });
    expect((await patchThread(req("/api/admin/swim/chat/threads/thr_d", "PATCH", { locked: true }), params("thr_d"))).status).toBe(404);
  });

  it("replies as AQA and notifies the families", async () => {
    db.chatThread.findUnique.mockResolvedValueOnce({ id: "thr_g", kind: "group", groupId: "grp_a", memberId: null, coachId: null, isLocked: false, group: { name: "Hommes Soir" } });
    db.$transaction.mockResolvedValueOnce([
      { id: "msg_s", threadId: "thr_g", senderKind: "staff", senderAccountId: null, senderMemberId: null, senderCoachId: null, body: "Bassin ferme samedi", hiddenAt: null, hiddenReason: null, createdAt: new Date() },
      {},
    ]);
    const res = await postMessage(req("/api/admin/swim/chat/threads/thr_g/messages", "POST", { body: "Bassin ferme samedi" }), params("thr_g"));
    expect(res.status).toBe(201);
    expect((await res.json()).message.sender.name).toBe("AQA");
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ senderKind: "staff", groupName: "Hommes Soir" }));
    expect(audit.mock.calls[0][1]).toBe("CHAT_STAFF_MESSAGE");
  });

  it("resolves an open report once", async () => {
    expect((await resolveReport(req("/api/admin/swim/chat/reports/rep_1/resolve", "POST"), params("rep_1"))).status).toBe(200);
    db.chatReport.updateMany.mockResolvedValueOnce({ count: 0 });
    expect((await resolveReport(req("/api/admin/swim/chat/reports/rep_1/resolve", "POST"), params("rep_1"))).status).toBe(404);
  });
});
