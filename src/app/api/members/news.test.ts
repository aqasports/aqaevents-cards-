import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db } = vi.hoisted(() => ({
  db: {
    memberAccountLink: { findMany: vi.fn() },
    memberAccount: { findUnique: vi.fn() },
    swimNewsPost: { findMany: vi.fn() },
    coach: { findMany: vi.fn(async () => [{ id: "coach_1", name: "Amine Haddad" }]) },
    chatThread: { findMany: vi.fn() },
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { GET as getNews } from "./news/route";
import { GET as getMe } from "./me/route";
import { signMemberAccessToken } from "@/lib/member-auth";
import { memberMeResponseSchema, memberNewsResponseSchema } from "@/lib/member-contract";

function get(url: string, withAuth = true) {
  return new NextRequest(`http://localhost${url}`, {
    headers: withAuth ? { Authorization: `Bearer ${signMemberAccessToken("acc_1", "ses_1")}` } : {},
  });
}

function post(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title: `Post ${id}`,
    body: "Texte",
    titleAr: null,
    bodyAr: null,
    imageUrl: null,
    audience: "all",
    audienceValue: null,
    pinned: false,
    publishedAt: new Date("2026-11-20T10:00:00Z"),
    ...overrides,
  };
}

const child = { category: "enfants", groupId: "grp_a", notes: "[DEBT:1000]" };

beforeEach(() => {
  vi.clearAllMocks();
  db.memberAccountLink.findMany.mockResolvedValue([{ member: child }]);
  db.chatThread.findMany.mockResolvedValue([]);
  db.swimNewsPost.findMany.mockResolvedValue([
    post("all", { authorCoachId: "coach_1" }),
    post("kids", { audience: "category", audienceValue: "enfants", publishedAt: new Date("2026-11-25T10:00:00Z") }),
    post("men", { audience: "category", audienceValue: "homme" }),
    post("othergroup", { audience: "group", audienceValue: "grp_z" }),
  ]);
});

describe("GET /api/members/news", () => {
  it("needs a member token", async () => {
    expect((await getNews(get("/api/members/news", false))).status).toBe(401);
    expect(db.swimNewsPost.findMany).not.toHaveBeenCalled();
  });

  it("only reads published posts and this account's swimmers", async () => {
    await getNews(get("/api/members/news"));
    expect(db.swimNewsPost.findMany.mock.calls[0][0].where).toEqual({ status: "published" });
    expect(db.memberAccountLink.findMany.mock.calls[0][0].where).toEqual({
      accountId: "acc_1",
      account: { loginEnabled: true },
    });
  });

  it("returns only this family's audience, newest first, without notes", async () => {
    const res = await getNews(get("/api/members/news"));
    const body = await res.json();
    expect(memberNewsResponseSchema.safeParse(body).success).toBe(true);
    expect(body.posts.find((p: { id: string }) => p.id === "all").authorName).toBe("Amine Haddad");
    expect(body.posts.find((p: { id: string }) => p.id === "kids").authorName).toBeNull();
    expect(body.posts.map((p: { id: string }) => p.id)).toEqual(["kids", "all"]);
    expect(JSON.stringify(body)).not.toContain("DEBT");
  });
});

describe("GET /api/members/me news date", () => {
  it("adds the newest matching publication date in the same round trip", async () => {
    db.memberAccount.findUnique.mockResolvedValueOnce({
      id: "acc_1",
      phone: "213555123456",
      locale: "fr",
      loginEnabled: true,
      links: [
        {
          relation: "parent",
          member: { id: "mem_1", swimId: "SWM-000123", fullName: "Lina Benali", photoUrl: null, ...child },
        },
      ],
    });
    const res = await getMe(get("/api/members/me"));
    const body = await res.json();
    expect(memberMeResponseSchema.safeParse(body).success).toBe(true);
    expect(body.newsLatestAt).toBe("2026-11-25T10:00:00.000Z");
    expect(body.latestPost.publishedAt).toBe(body.newsLatestAt);
    expect(JSON.stringify(body)).not.toContain("DEBT");
  });
});
