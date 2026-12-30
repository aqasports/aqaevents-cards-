import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db, push, audit } = vi.hoisted(() => ({
  db: {
    swimGroupStaff: { findMany: vi.fn() },
    swimGroup: { findMany: vi.fn() },
    swimReplacement: { findMany: vi.fn(async () => []) },
    swimSession: { groupBy: vi.fn(async () => []) },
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
import { chatMessagesResponseSchema, chatThreadsResponseSchema } from "@/lib/chat-contract";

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
  db.swimGroup.findMany.mockResolvedValue([{ id: "grp_a", name: "Kids Dauphins", coachName: null }]);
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
  it("only reads the groups the coach coaches now", async () => {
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

  it("works for a group that only has the coach's name, without a staff row", async () => {
    db.swimGroupStaff.findMany.mockResolvedValue([]);
    db.swimGroup.findMany.mockResolvedValue([
      { id: "grp_a", name: "Kids Dauphins", coachName: "Amine" },
      { id: "grp_b", name: "Hommes", coachName: "Riyad" },
    ]);
    await listThreads(req("/api/coach/chat/threads"));
    expect(db.chatThread.findMany.mock.calls[0][0].where).toEqual({ kind: "group", groupId: { in: ["grp_a"] } });
    expect((await openThread(req("/api/coach/chat/threads/open", "POST", { groupId: "grp_a" }))).status).toBe(200);
    expect((await openThread(req("/api/coach/chat/threads/open", "POST", { groupId: "grp_b" }))).status).toBe(404);
    db.swimMember.findUnique.mockResolvedValueOnce({ id: "mem_1", groupId: "grp_a", notes: null });
    expect((await openThread(req("/api/coach/chat/threads/open", "POST", { swimmerId: "mem_1" }))).status).toBe(200);
    db.swimMember.findUnique.mockResolvedValueOnce({ id: "mem_2", groupId: "grp_b", notes: null });
    expect((await openThread(req("/api/coach/chat/threads/open", "POST", { swimmerId: "mem_2" }))).status).toBe(404);
  });

  it("tells the coach when no family signs in for the swimmer yet", async () => {
    const direct = { id: "thr_d", kind: "direct", groupId: null, memberId: "mem_1", coachId: "coach_1", isLocked: false, group: null };
    for (const links of [0, 1]) {
      db.chatThread.findUnique.mockResolvedValueOnce({ ...direct, member: { fullName: "Lina Benali", _count: { appAccountLinks: links } } });
      const body = await (await readMessages(req("/api/coach/chat/threads/thr_d/messages"), params("thr_d"))).json();
      expect(body.familyLinked).toBe(links > 0);
      expect(chatMessagesResponseSchema.safeParse(body).success).toBe(true);
    }
  });

  it("shows conversations between coaches only to app versions that know them", async () => {
    db.coach.findMany.mockResolvedValue([{ id: "coach_2", name: "Sofiane", photoPublicId: null, photoVersion: null }]);
    db.chatThread.findMany.mockImplementation(async ({ where }: { where: { OR?: unknown } }) =>
      where.OR
        ? [
            { id: "t_room", kind: "coaches", coachId: null, coach2Id: null, lastMessageAt: new Date(), reads: [] },
            { id: "t_pair", kind: "coach_direct", coachId: "coach_1", coach2Id: "coach_2", lastMessageAt: new Date(), reads: [] },
          ]
        : []
    );
    const kinds = async (url: string) =>
      chatThreadsResponseSchema.parse(await (await listThreads(req(url))).json()).threads.map((t) => t.kind).sort();
    expect(await kinds("/api/coach/chat/threads")).not.toContain("coaches");
    expect(await kinds("/api/coach/chat/threads")).not.toContain("coach_direct");
    expect(await kinds("/api/coach/chat/threads?v=2")).toEqual(expect.arrayContaining(["coach_direct", "coaches"]));
  });

  it("refuses a conversation between two other coaches", async () => {
    db.chatThread.findUnique.mockResolvedValue({ id: "t_x", kind: "coach_direct", groupId: null, memberId: null, coachId: "coach_2", coach2Id: "coach_3", isLocked: false, group: null, member: null });
    expect((await readMessages(req("/api/coach/chat/threads/t_x/messages"), params("t_x"))).status).toBe(404);
    expect((await sendMessage(req("/api/coach/chat/threads/t_x/messages", "POST", { clientMutationId: "msg_12345678", body: "Salut" }), params("t_x"))).status).toBe(404);
    expect(db.chatMessage.create).not.toHaveBeenCalled();
  });

  it("keeps family threads closed while the setting is off", async () => {
    process.env.MEMBER_CHAT_COACH_THREADS = "off";
    db.chatThread.findUnique.mockResolvedValueOnce({ id: "thr_d", kind: "direct", groupId: null, memberId: "mem_1", coachId: "coach_1", isLocked: false, group: null, member: { fullName: "Lina Benali" } });
    expect((await readMessages(req("/api/coach/chat/threads/thr_d/messages"), params("thr_d"))).status).toBe(404);
    expect((await openThread(req("/api/coach/chat/threads/open", "POST", { swimmerId: "mem_1" }))).status).toBe(404);
  });
});
