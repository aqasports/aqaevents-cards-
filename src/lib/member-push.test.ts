import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { db, afterMock } = vi.hoisted(() => ({
  db: { memberAuthSession: { findMany: vi.fn(), updateMany: vi.fn() } },
  afterMock: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, after: afterMock };
});

import {
  MEMBER_PUSH_CHANNEL_ID,
  buildNewsPushContent,
  buildProgressPushContent,
  scheduleMemberProgressPush,
  sendMemberProgressPush,
  sendMemberPush,
  sendNewsPush,
} from "./member-push";

function session(token: string, locale = "fr", fullName = "Lina Benali", memberId = "mem_1") {
  return {
    pushToken: token,
    account: { locale, links: [{ memberId, member: { fullName } }] },
  };
}

function expoOk(count: number) {
  return { ok: true, json: async () => ({ data: Array.from({ length: count }, () => ({ status: "ok" })) }) };
}

const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  delete process.env.EXPO_ACCESS_TOKEN;
  db.memberAuthSession.updateMany.mockResolvedValue({ count: 0 });
  afterMock.mockImplementation((task: () => Promise<void>) => {
    void task();
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function sentMessages(callIndex = 0) {
  return JSON.parse(fetchMock.mock.calls[callIndex][1].body) as Array<Record<string, unknown>>;
}

describe("sendMemberPush", () => {
  it("only targets active sessions of enabled accounts linked to the swimmers", async () => {
    db.memberAuthSession.findMany.mockResolvedValueOnce([]);
    await sendMemberProgressPush("mem_1");
    const where = db.memberAuthSession.findMany.mock.calls[0][0].where;
    expect(where).toEqual({
      revokedAt: null,
      expiresAt: { gt: expect.any(Date) },
      pushToken: { not: null },
      account: { loginEnabled: true, links: { some: { memberId: { in: ["mem_1"] } } } },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("makes no query when there is nobody to notify", async () => {
    expect(await sendMemberPush({ memberIds: [""], build: buildProgressPushContent })).toBe(0);
    expect(db.memberAuthSession.findMany).not.toHaveBeenCalled();
  });

  it("writes each notification in the account language and sends a phone once", async () => {
    db.memberAuthSession.findMany.mockResolvedValueOnce([
      session("ExponentPushToken[aaaaaaaaaaaa]", "fr"),
      session("ExponentPushToken[aaaaaaaaaaaa]", "fr"),
      session("ExponentPushToken[bbbbbbbbbbbb]", "en"),
      session("ExponentPushToken[cccccccccccc]", "ar"),
    ]);
    fetchMock.mockResolvedValueOnce(expoOk(3));

    expect(await sendMemberProgressPush("mem_1")).toBe(3);
    const messages = sentMessages();
    expect(messages.map((m) => m.to)).toEqual([
      "ExponentPushToken[aaaaaaaaaaaa]",
      "ExponentPushToken[bbbbbbbbbbbb]",
      "ExponentPushToken[cccccccccccc]",
    ]);
    expect(messages[0]).toMatchObject({
      title: "Nouvelle évaluation",
      body: "L'entraîneur a mis à jour la progression de Lina.",
      channelId: MEMBER_PUSH_CHANNEL_ID,
      data: { type: "progress", swimmerId: "mem_1" },
    });
    expect(messages[1].body).toBe("The coach updated Lina's progress.");
    expect(messages[2].title).toBe("تقييم جديد");
    expect(JSON.stringify(messages)).not.toMatch(/[٠-٩]/);
  });

  it("sends in batches of 100", async () => {
    db.memberAuthSession.findMany.mockResolvedValueOnce(
      Array.from({ length: 250 }, (_, i) => session(`ExponentPushToken[token${String(i).padStart(6, "0")}]`))
    );
    fetchMock.mockResolvedValueOnce(expoOk(100)).mockResolvedValueOnce(expoOk(100)).mockResolvedValueOnce(expoOk(50));

    expect(await sendMemberProgressPush("mem_1")).toBe(250);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sentMessages(0)).toHaveLength(100);
    expect(sentMessages(2)).toHaveLength(50);
  });

  it("stops sending to phones where the app was removed", async () => {
    db.memberAuthSession.findMany.mockResolvedValueOnce([
      session("ExponentPushToken[aaaaaaaaaaaa]"),
      session("ExponentPushToken[bbbbbbbbbbbb]"),
    ]);
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        data: [
          { status: "ok" },
          { status: "error", message: "gone", details: { error: "DeviceNotRegistered" } },
        ],
      }),
    });

    expect(await sendMemberProgressPush("mem_1")).toBe(1);
    expect(db.memberAuthSession.updateMany).toHaveBeenCalledWith({
      where: { pushToken: { in: ["ExponentPushToken[bbbbbbbbbbbb]"] } },
      data: { pushToken: null },
    });
  });

  it("never throws when Expo or the database fails", async () => {
    db.memberAuthSession.findMany.mockResolvedValueOnce([session("ExponentPushToken[aaaaaaaaaaaa]")]);
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await expect(sendMemberProgressPush("mem_1")).resolves.toBe(0);

    db.memberAuthSession.findMany.mockResolvedValueOnce([session("ExponentPushToken[aaaaaaaaaaaa]")]);
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) });
    await expect(sendMemberProgressPush("mem_1")).resolves.toBe(0);

    db.memberAuthSession.findMany.mockRejectedValueOnce(new Error("db down"));
    await expect(sendMemberProgressPush("mem_1")).resolves.toBe(0);
  });

  it("adds the Expo access token only when it is configured", async () => {
    db.memberAuthSession.findMany.mockResolvedValue([session("ExponentPushToken[aaaaaaaaaaaa]")]);
    fetchMock.mockResolvedValue(expoOk(1));

    await sendMemberProgressPush("mem_1");
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();

    process.env.EXPO_ACCESS_TOKEN = "expo-test-token";
    await sendMemberProgressPush("mem_1");
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe("Bearer expo-test-token");
  });

  it("uses a neutral sentence when the swimmer name is unknown", () => {
    expect(buildProgressPushContent({ locale: "fr", firstName: "", swimmerId: "mem_1" }).body).toBe(
      "L'entraîneur a mis à jour la progression."
    );
  });
});

describe("news push", () => {
  const news = { id: "news_1", title: "Gala samedi", titleAr: "حفل السبت" };

  it("uses the post title, in Arabic when the post has an Arabic title", () => {
    const build = buildNewsPushContent(news);
    expect(build({ locale: "fr", firstName: "", swimmerId: "" })).toEqual({
      title: "Actualité AQA",
      body: "Gala samedi",
      data: { type: "news", postId: "news_1" },
    });
    expect(build({ locale: "ar", firstName: "", swimmerId: "" }).body).toBe("حفل السبت");
    expect(buildNewsPushContent({ ...news, titleAr: null })({ locale: "ar", firstName: "", swimmerId: "" }).body).toBe(
      "Gala samedi"
    );
  });

  it("targets everyone or one category with a single query", async () => {
    db.memberAuthSession.findMany.mockResolvedValue([]);
    await sendNewsPush({ ...news, audience: "all", audienceValue: null });
    expect(db.memberAuthSession.findMany.mock.calls[0][0].where.account).toEqual({ loginEnabled: true, links: { some: {} } });
    await sendNewsPush({ ...news, audience: "category", audienceValue: "enfants" });
    expect(db.memberAuthSession.findMany.mock.calls[1][0].where.account.links).toEqual({
      some: { member: { category: "enfants" } },
    });
  });

  it("checks secondary groups for a group audience", async () => {
    db.memberAuthSession.findMany.mockResolvedValueOnce([
      {
        pushToken: "ExponentPushToken[inprimarygrp]",
        account: { locale: "fr", links: [{ memberId: "m1", member: { fullName: "A", category: "enfants", groupId: "grp_b", notes: null } }] },
      },
      {
        pushToken: "ExponentPushToken[staletagonly]",
        account: {
          locale: "fr",
          // The notes mention grp_b, but not with the primary group: a stale tag, not a real member.
          links: [{ memberId: "m2", member: { fullName: "B", category: "enfants", groupId: "grp_x", notes: "[GROUPS:grp_y,grp_b]" } }],
        },
      },
    ]);
    fetchMock.mockResolvedValueOnce(expoOk(1));
    expect(await sendNewsPush({ ...news, audience: "group", audienceValue: "grp_b" })).toBe(1);
    expect(sentMessages().map((m) => m.to)).toEqual(["ExponentPushToken[inprimarygrp]"]);
  });
});

describe("scheduleMemberProgressPush", () => {
  it("defers the push with after() so the coach is not kept waiting", async () => {
    db.memberAuthSession.findMany.mockResolvedValue([]);
    scheduleMemberProgressPush("mem_1");
    expect(afterMock).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(db.memberAuthSession.findMany).toHaveBeenCalledTimes(1));
  });

  it("still sends when after() is not available", async () => {
    afterMock.mockImplementationOnce(() => {
      throw new Error("after() called outside a request scope");
    });
    db.memberAuthSession.findMany.mockResolvedValue([]);
    expect(() => scheduleMemberProgressPush("mem_1")).not.toThrow();
    await vi.waitFor(() => expect(db.memberAuthSession.findMany).toHaveBeenCalledTimes(1));
  });
});
