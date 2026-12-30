import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db, rateLimit, push } = vi.hoisted(() => ({
  db: {
    memberAccountLink: { findMany: vi.fn() },
    swimGroup: { findMany: vi.fn() },
    swimMember: { findMany: vi.fn() },
    coach: { findMany: vi.fn(), findFirst: vi.fn() },
    chatThread: { findMany: vi.fn(), findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn() },
    chatMessage: { findMany: vi.fn(), create: vi.fn(), findUnique: vi.fn() },
    chatReadMarker: { upsert: vi.fn() },
    chatReport: { create: vi.fn() },
    $transaction: vi.fn(),
  },
  rateLimit: vi.fn(),
  push: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rate-limit", () => ({ checkAndIncrement: rateLimit, getClientIp: vi.fn(() => "127.0.0.1") }));
vi.mock("@/lib/member-chat", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/member-chat")>();
  return { ...actual, scheduleChatPush: push };
});

import { GET as listThreads } from "./chat/threads/route";
import { POST as openThread } from "./chat/threads/open/route";
import { GET as readMessages, POST as sendMessage } from "./chat/threads/[id]/messages/route";
import { POST as reportMessage } from "./chat/messages/[id]/report/route";
import { signMemberAccessToken } from "@/lib/member-auth";
import { chatMessagesResponseSchema, chatThreadsResponseSchema } from "@/lib/member-contract";

const token = () => ({ Authorization: `Bearer ${signMemberAccessToken("acc_1", "ses_1")}` });
const threadParams = (id = "thr_g") => ({ params: Promise.resolve({ id }) });

function req(url: string, method = "GET", body?: unknown, withAuth = true) {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json", ...(withAuth ? token() : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const linaLink = {
  member: { id: "mem_lina", fullName: "Lina Benali", category: "enfants", groupId: "grp_a", notes: "[DEBT:1000] 0555123456" },
};
const groupThread = { id: "thr_g", kind: "group", groupId: "grp_a", memberId: null, coachId: null, isLocked: false, group: { name: "Kids Dauphins" }, coach: null };

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.MEMBER_CHAT_COACH_THREADS;
  rateLimit.mockResolvedValue({ limited: false });
  db.memberAccountLink.findMany.mockResolvedValue([linaLink]);
  db.swimGroup.findMany.mockResolvedValue([{ id: "grp_a", name: "Kids Dauphins", coachName: "Riyad", staff: [{ coachId: "coach_1" }] }]);
  db.chatThread.findMany.mockResolvedValue([]);
  db.chatThread.findUnique.mockResolvedValue(groupThread);
  db.chatThread.upsert.mockResolvedValue({ id: "thr_new" });
  db.chatMessage.findMany.mockResolvedValue([]);
  db.chatReadMarker.upsert.mockResolvedValue({});
  db.swimMember.findMany.mockResolvedValue([]);
  db.coach.findMany.mockResolvedValue([]);
  db.chatReport.create.mockResolvedValue({ id: "rep_1" });
});

afterEach(() => {
  delete process.env.MEMBER_CHAT_COACH_THREADS;
});

describe("GET /api/members/chat/threads", () => {
  it("needs a member token", async () => {
    expect((await listThreads(req("/api/members/chat/threads", "GET", undefined, false))).status).toBe(401);
  });

  const coaches = [
    { id: "coach_1", name: "Amine Haddad" },
    { id: "coach_2", name: "Riyad" },
    { id: "coach_3", name: "Hani" },
  ];

  it("lists the group thread and one thread per coach, staff row or name only, unless the setting is off", async () => {
    db.coach.findMany.mockResolvedValue(coaches);
    let body = await (await listThreads(req("/api/members/chat/threads"))).json();
    expect(chatThreadsResponseSchema.safeParse(body).success).toBe(true);
    expect(body.threads.map((t: { key: string }) => t.key)).toEqual([
      "group:grp_a",
      "direct:mem_lina:coach_1",
      "direct:mem_lina:coach_2",
    ]);
    expect(body.threads[1]).toMatchObject({ title: "Amine Haddad", swimmerFirstName: "Lina", threadId: null });

    process.env.MEMBER_CHAT_COACH_THREADS = "off";
    body = await (await listThreads(req("/api/members/chat/threads"))).json();
    expect(body.threads.map((t: { key: string }) => t.key)).toEqual(["group:grp_a"]);
  });

  it("shows the message of a coach who wrote first without coaching the group", async () => {
    db.coach.findMany.mockResolvedValue(coaches);
    db.chatThread.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([
      { id: "thr_d", kind: "direct", groupId: null, memberId: "mem_lina", coachId: "coach_3", isLocked: false, lastMessageAt: new Date("2026-11-27T18:00:00Z"), reads: [] },
    ]);
    const body = await (await listThreads(req("/api/members/chat/threads"))).json();
    expect(body.threads[0]).toMatchObject({ threadId: "thr_d", title: "Hani", unread: true });
  });

  it("marks a thread unread when a message came after the last read", async () => {
    db.chatThread.findMany.mockResolvedValueOnce([
      {
        id: "thr_g",
        kind: "group",
        groupId: "grp_a",
        memberId: null,
        coachId: null,
        isLocked: false,
        lastMessageAt: new Date("2026-11-27T18:00:00Z"),
        reads: [{ lastReadAt: new Date("2026-11-27T17:00:00Z") }],
      },
    ]);
    const body = await (await listThreads(req("/api/members/chat/threads"))).json();
    expect(body.threads[0]).toMatchObject({ threadId: "thr_g", unread: true });
  });
});

describe("POST /api/members/chat/threads/open", () => {
  it("opens the thread of a group of one of the family's swimmers only", async () => {
    const ok = await openThread(req("/api/members/chat/threads/open", "POST", { groupId: "grp_a" }));
    expect(await ok.json()).toEqual({ threadId: "thr_new" });
    const other = await openThread(req("/api/members/chat/threads/open", "POST", { groupId: "grp_z" }));
    expect(other.status).toBe(404);
  });

  it("opens a family-coach thread only with a coach of the swimmer's group, and not when the setting is off", async () => {
    const body = { swimmerId: "mem_lina", coachId: "coach_1" };
    const open = async () => (await openThread(req("/api/members/chat/threads/open", "POST", body))).status;
    db.coach.findFirst.mockResolvedValue({ id: "coach_1", name: "Amine Haddad" });
    expect(await open()).toBe(200);
    db.coach.findFirst.mockResolvedValueOnce({ id: "coach_2", name: "Riyad" });
    expect(await open()).toBe(200);
    db.coach.findFirst.mockResolvedValueOnce({ id: "coach_3", name: "Hani" });
    expect(await open()).toBe(404);
    db.coach.findFirst.mockResolvedValueOnce(null);
    expect(await open()).toBe(404);
    process.env.MEMBER_CHAT_COACH_THREADS = "off";
    expect(await open()).toBe(404);
  });
});

describe("GET /api/members/chat/threads/[id]/messages", () => {
  it("refuses a thread of another family's group", async () => {
    db.chatThread.findUnique.mockResolvedValueOnce({ ...groupThread, groupId: "grp_z" });
    expect((await readMessages(req("/api/members/chat/threads/thr_g/messages"), threadParams())).status).toBe(404);
  });

  it("shows first names only, hides hidden text, never a phone number, and marks the thread read", async () => {
    db.chatMessage.findMany.mockResolvedValueOnce([
      {
        id: "msg_2",
        threadId: "thr_g",
        senderKind: "member",
        senderAccountId: "acc_other",
        senderMemberId: "mem_yanis",
        senderCoachId: null,
        body: "Mon numéro 0666000000",
        hiddenAt: new Date(),
        hiddenReason: "numero",
        createdAt: new Date("2026-11-27T18:05:00Z"),
      },
      {
        id: "msg_1",
        threadId: "thr_g",
        senderKind: "member",
        senderAccountId: "acc_other",
        senderMemberId: "mem_yanis",
        senderCoachId: null,
        body: "Bonjour a tous",
        hiddenAt: null,
        hiddenReason: null,
        createdAt: new Date("2026-11-27T18:00:00Z"),
      },
    ]);
    db.swimMember.findMany.mockResolvedValueOnce([{ id: "mem_yanis", fullName: "Yanis Kaci", category: "enfants" }]);

    const res = await readMessages(req("/api/members/chat/threads/thr_g/messages"), threadParams());
    const body = await res.json();
    expect(chatMessagesResponseSchema.safeParse(body).success).toBe(true);
    expect(body.messages.map((m: { id: string }) => m.id)).toEqual(["msg_1", "msg_2"]);
    expect(body.messages[0].sender).toMatchObject({ name: "Yanis", isParent: true });
    expect(body.messages[1].body).toBeNull();
    const json = JSON.stringify(body);
    expect(json).not.toContain("Kaci");
    expect(json).not.toContain("0666000000");
    expect(json).not.toContain("0555123456");
    expect(db.chatReadMarker.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { threadId_accountId: { threadId: "thr_g", accountId: "acc_1" } } })
    );
  });
});

describe("POST /api/members/chat/threads/[id]/messages", () => {
  const send = (body: unknown) => sendMessage(req("/api/members/chat/threads/thr_g/messages", "POST", body), threadParams());
  const valid = { body: "Bonjour", clientMutationId: "m-abc-12345678" };

  it("refuses a locked group thread", async () => {
    db.chatThread.findUnique.mockResolvedValueOnce({ ...groupThread, isLocked: true });
    const res = await send(valid);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "THREAD_LOCKED" });
  });

  it("stores once per message id and schedules the push only the first time", async () => {
    const stored = {
      id: "msg_9",
      threadId: "thr_g",
      senderKind: "member",
      senderAccountId: "acc_1",
      senderMemberId: "mem_lina",
      senderCoachId: null,
      body: "Bonjour",
      hiddenAt: null,
      hiddenReason: null,
      createdAt: new Date(),
    };
    db.$transaction.mockResolvedValueOnce([stored, {}, {}]);
    const first = await send(valid);
    expect(first.status).toBe(201);
    expect((await first.json()).message.sender).toMatchObject({ isMe: true, name: "Lina" });
    expect(push).toHaveBeenCalledTimes(1);

    const { Prisma } = await import("@prisma/client");
    db.$transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "6.19.3" }));
    db.chatMessage.findUnique.mockResolvedValueOnce(stored);
    const again = await send(valid);
    expect(again.status).toBe(200);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("checks length and rate", async () => {
    expect((await send({ ...valid, body: "x".repeat(2001) })).status).toBe(400);
    rateLimit.mockResolvedValueOnce({ limited: true });
    expect((await send(valid)).status).toBe(429);
  });
});

describe("POST /api/members/chat/messages/[id]/report", () => {
  it("reports a message of a thread the family can read", async () => {
    db.chatMessage.findUnique.mockResolvedValueOnce({ id: "msg_1", thread: groupThread });
    const res = await reportMessage(req("/api/members/chat/messages/msg_1/report", "POST", { reason: "Hors sujet" }), {
      params: Promise.resolve({ id: "msg_1" }),
    });
    expect(res.status).toBe(201);
    expect(db.chatReport.create).toHaveBeenCalledWith({
      data: { messageId: "msg_1", reporterAccountId: "acc_1", reason: "Hors sujet" },
    });

    db.chatMessage.findUnique.mockResolvedValueOnce({ id: "msg_2", thread: { ...groupThread, groupId: "grp_z" } });
    const other = await reportMessage(req("/api/members/chat/messages/msg_2/report", "POST", {}), {
      params: Promise.resolve({ id: "msg_2" }),
    });
    expect(other.status).toBe(404);
  });
});
