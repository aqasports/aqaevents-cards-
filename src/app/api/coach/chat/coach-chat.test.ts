import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db, push, audit } = vi.hoisted(() => ({
  db: {
    swimGroupStaff: { findMany: vi.fn() },
    swimGroup: { findMany: vi.fn() },
    swimMember: { findUnique: vi.fn(), findMany: vi.fn() },
    coach: { findMany: vi.fn() },
    chatThread: { findMany: vi.fn(), findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn() },
    chatMessage: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    chatReadMarker: { upsert: vi.fn() },
    chatReport: { create: vi.fn() },
    $transaction: vi.fn(),
  },
  push: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/audit", () => ({ logAdminAction: audit }));
vi.mock("@/lib/rate-limit", () => ({ checkAndIncrement: vi.fn(async () => ({ limited: false })), getClientIp: vi.fn(() => "127.0.0.1") }));
vi.mock("@/lib/coach-auth", () => ({
  requireCoachSession: vi.fn(async () => ({ error: null, coach: { id: "coach_1", name: "Amine Haddad" }, role: "coach" })),
}));
vi.mock("@/lib/member-chat", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/member-chat")>();
  return { ...actual, scheduleChatPush: push };
});

import { GET as listThreads } from "./threads/route";
import { POST as openThread } from "./threads/open/route";
import { GET as readMessages, POST as sendMessage } from "./threads/[id]/messages/route";
import { POST as lockThread } from "./threads/[id]/lock/route";

const params = (id = "thr_g") => ({ params: Promise.resolve({ id }) });
function req(url: string, method = "GET", body?: unknown) {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: "Bearer coach" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const groupThread = { id: "thr_g", kind: "group", groupId: "grp_a", memberId: null, coachId: null, isLocked: false, group: { name: "Kids Dauphins" }, member: null };

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.MEMBER_CHAT_COACH_THREADS;
  db.swimGroupStaff.findMany.mockResolvedValue([{ groupId: "grp_a" }]);
  db.swimGroup.findMany.mockResolvedValue([{ id: "grp_a", name: "Kids Dauphins" }]);
  db.chatThread.findMany.mockResolvedValue([]);
  db.chatThread.findUnique.mockResolvedValue(groupThread);
  db.chatThread.upsert.mockResolvedValue({ id: "thr_new" });
  db.chatThread.update.mockResolvedValue({});
  db.chatMessage.findMany.mockResolvedValue([]);
  db.chatReadMarker.upsert.mockResolvedValue({});
  db.swimMember.findMany.mockResolvedValue([]);
  db.coach.findMany.mockResolvedValue([]);
});

afterEach(() => {
  delete process.env.MEMBER_CHAT_COACH_THREADS;
});

describe("coach chat", () => {
  it("only reads the groups the coach coaches now (assignment without end date)", async () => {
    await listThreads(req("/api/coach/chat/threads"));
    expect(db.swimGroupStaff.findMany).toHaveBeenCalledWith({
      where: { coachId: "coach_1", endsOn: null },
      select: { groupId: true },
    });
    db.chatThread.findUnique.mockResolvedValueOnce({ ...groupThread, groupId: "grp_other" });
    expect((await readMessages(req("/api/coach/chat/threads/thr_g/messages"), params())).status).toBe(404);
  });

  it("opens and writes in a coached group thread, with the push scheduled", async () => {
    expect(await (await openThread(req("/api/coach/chat/threads/open", "POST", { groupId: "grp_a" }))).json()).toEqual({
      threadId: "thr_new",
    });
    expect((await openThread(req("/api/coach/chat/threads/open", "POST", { groupId: "grp_z" }))).status).toBe(404);

    db.$transaction.mockResolvedValueOnce([
      {
        id: "msg_1",
        threadId: "thr_g",
        senderKind: "coach",
        senderAccountId: null,
        senderMemberId: null,
        senderCoachId: "coach_1",
        body: "Pas de séance samedi",
        hiddenAt: null,
        hiddenReason: null,
        createdAt: new Date(),
      },
      {},
      {},
    ]);
    const res = await sendMessage(
      req("/api/coach/chat/threads/thr_g/messages", "POST", { body: "Pas de séance samedi", clientMutationId: "c-abc-12345678" }),
      params()
    );
    expect(res.status).toBe(201);
    expect((await res.json()).message.sender).toMatchObject({ kind: "coach", isMe: true, name: "Amine Haddad" });
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ senderKind: "coach", senderName: "Amine Haddad" }));
  });

  it("can write in a locked group thread (locks only stop families)", async () => {
    db.chatThread.findUnique.mockResolvedValueOnce({ ...groupThread, isLocked: true });
    db.$transaction.mockResolvedValueOnce([
      { id: "msg_2", threadId: "thr_g", senderKind: "coach", senderAccountId: null, senderMemberId: null, senderCoachId: "coach_1", body: "Info", hiddenAt: null, hiddenReason: null, createdAt: new Date() },
      {},
      {},
    ]);
    const res = await sendMessage(
      req("/api/coach/chat/threads/thr_g/messages", "POST", { body: "Info", clientMutationId: "c-abc-87654321" }),
      params()
    );
    expect(res.status).toBe(201);
  });

  it("locks only a group they coach", async () => {
    expect((await lockThread(req("/api/coach/chat/threads/thr_g/lock", "POST", { locked: true }), params())).status).toBe(200);
    expect(db.chatThread.update).toHaveBeenCalledWith({ where: { id: "thr_g" }, data: { isLocked: true } });
    db.chatThread.findUnique.mockResolvedValueOnce({ id: "thr_x", kind: "group", groupId: "grp_other" });
    expect((await lockThread(req("/api/coach/chat/threads/thr_x/lock", "POST", { locked: true }), params("thr_x"))).status).toBe(404);
  });

  it("keeps family threads closed while the setting is off", async () => {
    db.chatThread.findUnique.mockResolvedValueOnce({ id: "thr_d", kind: "direct", groupId: null, memberId: "mem_1", coachId: "coach_1", isLocked: false, group: null, member: { fullName: "Lina Benali" } });
    expect((await readMessages(req("/api/coach/chat/threads/thr_d/messages"), params("thr_d"))).status).toBe(404);
    expect((await openThread(req("/api/coach/chat/threads/open", "POST", { swimmerId: "mem_1" }))).status).toBe(404);
  });
});
