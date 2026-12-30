import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const { db, memberPush, coachPush, afterMock } = vi.hoisted(() => ({
  db: {
    $transaction: vi.fn(),
    chatMessage: { create: vi.fn(), findUnique: vi.fn() },
    chatThread: { update: vi.fn() },
    chatReadMarker: { upsert: vi.fn() },
  },
  memberPush: vi.fn(),
  coachPush: vi.fn(),
  afterMock: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/coach-push", () => ({ sendCoachPushNotification: coachPush }));
vi.mock("@/lib/member-push", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/member-push")>();
  return {
    ...actual,
    sendMemberPush: memberPush,
    runAfterResponse: (task: () => Promise<unknown>) => {
      afterMock();
      void task();
    },
  };
});

import {
  chatPreview,
  coachCanUseThread,
  familySwimmerForThread,
  scheduleChatPush,
  storeChatMessage,
  toChatMessage,
  type AccountSwimmer,
  type ChatMessageRow,
} from "./member-chat";
import { encodeMemberGroupIds } from "./swim-groups";

const lina: AccountSwimmer = { memberId: "mem_lina", fullName: "Lina Benali", category: "enfants", groupId: "grp_a", notes: null };
const adam: AccountSwimmer = {
  memberId: "mem_adam",
  fullName: "Adam Benali",
  category: "enfants",
  groupId: "grp_b",
  notes: encodeMemberGroupIds("", ["grp_b", "grp_c"]),
};

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.MEMBER_CHAT_COACH_THREADS;
  memberPush.mockResolvedValue(1);
  coachPush.mockResolvedValue(1);
});

afterEach(() => {
  delete process.env.MEMBER_CHAT_COACH_THREADS;
});

describe("familySwimmerForThread", () => {
  it("opens a group thread for a swimmer in that group, primary or secondary", () => {
    expect(familySwimmerForThread({ kind: "group", groupId: "grp_a", memberId: null }, [lina, adam])?.memberId).toBe("mem_lina");
    expect(familySwimmerForThread({ kind: "group", groupId: "grp_c", memberId: null }, [lina, adam])?.memberId).toBe("mem_adam");
    expect(familySwimmerForThread({ kind: "group", groupId: "grp_z", memberId: null }, [lina, adam])).toBeNull();
  });

  it("opens a family-coach thread to that family only, unless the setting is off", () => {
    const thread = { kind: "direct", groupId: null, memberId: "mem_lina" };
    expect(familySwimmerForThread(thread, [lina])?.memberId).toBe("mem_lina");
    expect(familySwimmerForThread(thread, [adam])).toBeNull();
    process.env.MEMBER_CHAT_COACH_THREADS = "off";
    expect(familySwimmerForThread(thread, [lina])).toBeNull();
  });

  it("uses the swimmer chosen by the family when several qualify", () => {
    const twins = [lina, { ...lina, memberId: "mem_sara", fullName: "Sara Benali" }];
    expect(familySwimmerForThread({ kind: "group", groupId: "grp_a", memberId: null }, twins, "mem_sara")?.memberId).toBe("mem_sara");
  });
});

describe("coachCanUseThread", () => {
  it("allows the groups the coach coaches now and their own family threads only", () => {
    expect(coachCanUseThread({ kind: "group", groupId: "grp_a", coachId: null }, "coach_1", ["grp_a"])).toBe(true);
    expect(coachCanUseThread({ kind: "group", groupId: "grp_b", coachId: null }, "coach_1", ["grp_a"])).toBe(false);
    expect(coachCanUseThread({ kind: "direct", groupId: null, coachId: "coach_1" }, "coach_1", [])).toBe(true);
    expect(coachCanUseThread({ kind: "direct", groupId: null, coachId: "coach_2" }, "coach_1", ["grp_a"])).toBe(false);
  });
});

describe("toChatMessage", () => {
  const row = (overrides: Partial<ChatMessageRow> = {}): ChatMessageRow => ({
    id: "msg_1",
    threadId: "thr_1",
    senderKind: "member",
    senderAccountId: "acc_other",
    senderMemberId: "mem_lina",
    senderCoachId: null,
    body: "Bonjour",
    hiddenAt: null,
    hiddenReason: null,
    createdAt: new Date("2026-11-27T18:00:00Z"),
    ...overrides,
  });
  const dir = {
    members: new Map([["mem_lina", { fullName: "Lina Benali", category: "enfants" }]]),
    coaches: new Map([["coach_1", "Amine Haddad"]]),
  };

  it("shows other families by first name only, coaches and staff by full name", () => {
    expect(toChatMessage(row(), { kind: "member", accountId: "acc_1" }, dir).sender).toEqual({
      kind: "member",
      name: "Lina",
      isParent: true,
      isMe: false,
    });
    expect(toChatMessage(row(), { kind: "coach", coachId: "coach_1" }, dir).sender.name).toBe("Lina Benali");
    expect(toChatMessage(row({ senderKind: "coach", senderCoachId: "coach_1", senderMemberId: null }), { kind: "member", accountId: "acc_1" }, dir).sender.name).toBe(
      "Amine Haddad"
    );
    expect(toChatMessage(row({ senderKind: "staff", senderMemberId: null }), { kind: "member", accountId: "acc_1" }, dir).sender.name).toBe("AQA");
  });

  it("never sends the text of a hidden message", () => {
    const hidden = toChatMessage(row({ hiddenAt: new Date(), hiddenReason: "insulte" }), { kind: "member", accountId: "acc_1" }, dir);
    expect(hidden.body).toBeNull();
    expect(hidden.hidden).toBe(true);
    expect(JSON.stringify(hidden)).not.toContain("insulte");
  });

  it("marks the reader's own messages", () => {
    expect(toChatMessage(row({ senderAccountId: "acc_1" }), { kind: "member", accountId: "acc_1" }, dir).sender.isMe).toBe(true);
  });
});

describe("storeChatMessage", () => {
  it("stores the message, moves the thread time and marks it read for the sender in one transaction", async () => {
    const stored = { id: "msg_1", threadId: "thr_1", body: "Bonjour" };
    db.$transaction.mockResolvedValueOnce([stored, {}, {}]);
    const result = await storeChatMessage({
      threadId: "thr_1",
      senderKind: "member",
      senderAccountId: "acc_1",
      senderMemberId: "mem_lina",
      body: "Bonjour",
      clientMutationId: "m-abc-12345678",
    });
    expect(result).toEqual({ row: stored, created: true });
    expect(db.$transaction.mock.calls[0][0]).toHaveLength(3);
    expect(db.chatReadMarker.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { threadId_accountId: { threadId: "thr_1", accountId: "acc_1" } } })
    );
  });

  it("returns the stored message when the phone sends the same message twice", async () => {
    db.$transaction.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "6.19.3" })
    );
    db.chatMessage.findUnique.mockResolvedValueOnce({ id: "msg_1", threadId: "thr_1", body: "Bonjour" });
    const result = await storeChatMessage({
      threadId: "thr_1",
      senderKind: "member",
      senderAccountId: "acc_1",
      body: "Bonjour",
      clientMutationId: "m-abc-12345678",
    });
    expect(result.created).toBe(false);
    expect(result.row.id).toBe("msg_1");
  });
});

describe("scheduleChatPush", () => {
  const direct = { id: "thr_d", kind: "direct", groupId: null, memberId: "mem_lina", coachId: "coach_1" };
  const group = { id: "thr_g", kind: "group", groupId: "grp_a", memberId: null, coachId: null };

  it("family-coach thread: always notifies the other side", async () => {
    scheduleChatPush({ thread: direct, senderKind: "member", senderName: "Lina Benali (parent)", body: "Bonjour coach" });
    await vi.waitFor(() => expect(coachPush).toHaveBeenCalledTimes(1));
    expect(coachPush.mock.calls[0][0]).toMatchObject({ coachIds: ["coach_1"], data: { type: "chat", threadId: "thr_d" } });

    scheduleChatPush({ thread: direct, senderKind: "coach", senderName: "Amine", body: "Bonjour" });
    await vi.waitFor(() => expect(memberPush).toHaveBeenCalledTimes(1));
    expect(memberPush.mock.calls[0][0].memberIds).toEqual(["mem_lina"]);
  });

  it("group thread: families only for a coach or AQA message, nobody for a family message", async () => {
    scheduleChatPush({ thread: group, senderKind: "member", senderName: "Lina", body: "Salut" });
    expect(afterMock).not.toHaveBeenCalled();
    expect(memberPush).not.toHaveBeenCalled();
    expect(coachPush).not.toHaveBeenCalled();

    scheduleChatPush({ thread: group, senderKind: "staff", senderName: "AQA", body: "Pas de séance samedi", groupName: "Kids Dauphins" });
    await vi.waitFor(() => expect(memberPush).toHaveBeenCalledTimes(1));
    const call = memberPush.mock.calls[0][0];
    expect(call.linkWhere).toEqual({ member: { OR: [{ groupId: "grp_a" }, { notes: { contains: "grp_a" } }] } });
    expect(call.build({ locale: "fr", firstName: "", swimmerId: "" })).toEqual({
      title: "Kids Dauphins",
      body: "AQA: Pas de séance samedi",
      data: { type: "chat", threadId: "thr_g" },
    });
  });

  it("keeps pushes short", () => {
    expect(chatPreview("a".repeat(200))).toHaveLength(123);
    expect(chatPreview("  Bonjour \n  coach ")).toBe("Bonjour coach");
  });
});
