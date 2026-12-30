import fs from "fs";
import path from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { db } = vi.hoisted(() => ({
  db: {
    swimNewsPost: { findMany: vi.fn(), findFirst: vi.fn() },
    coach: { findMany: vi.fn() },
    swimMember: { findMany: vi.fn() },
    swimPostComment: { findMany: vi.fn() },
    coachYell: { findUnique: vi.fn(), count: vi.fn(), create: vi.fn() },
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/coach-push", () => ({ sendCoachPushNotification: vi.fn() }));
vi.mock("@/lib/member-push", () => ({ runAfterResponse: vi.fn(), sendMemberPush: vi.fn() }));

import { loadComments, loadFeed, ownTitle, postHeadline, staffPostData } from "./feed";
import { algiersDayStart, sendYell } from "./yell";
import { feedCommentsResponseSchema, feedPageSchema, feedPublishRequestSchema } from "./feed-contract";

const family = { kind: "family", accountId: "acc_1" } as const;
const row = (over: object = {}) => ({
  id: "p1", title: "Gala samedi", body: "Gala samedi\nVenez nombreux", titleAr: null, bodyAr: null, imageUrl: null, pinned: false,
  publishedAt: new Date("2026-12-30T10:00:00Z"), authorCoachId: "c1", media: [], likes: [], _count: { likes: 2, comments: 1 }, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  db.coach.findMany.mockResolvedValue([{ id: "c1", name: "Amine Haddad", photoPublicId: null, photoVersion: null }]);
  db.swimNewsPost.findFirst.mockResolvedValue({ id: "p1", title: "Gala", authorCoachId: "c1" });
});

describe("feed", () => {
  it("only asks for published posts meant for everyone", async () => {
    db.swimNewsPost.findMany.mockResolvedValue([]);
    await loadFeed(family);
    expect(db.swimNewsPost.findMany.mock.calls[0][0].where).toMatchObject({ status: "published", audience: "all" });
  });

  it("does not repeat the first line as a title, and shows a title staff typed", async () => {
    db.swimNewsPost.findMany.mockResolvedValue([row(), row({ id: "p2", title: "Résultats", authorCoachId: null }), row({ id: "p3", title: "Nouvelle photo", body: "" })]);
    const { posts } = feedPageSchema.parse(await loadFeed(family));
    expect(posts.map((p) => p.title)).toEqual([null, "Résultats", null]);
    expect(posts.map((p) => p.author.name)).toEqual(["Amine Haddad", "AQA", "Amine Haddad"]);
  });

  it("names a post without text after its files", () => {
    expect(postHeadline("", [{ kind: "image" }, { kind: "video" }]).title).toBe("Nouvelle vidéo");
    expect(postHeadline("", [{ kind: "gif" }]).title).toBe("Nouvelle photo");
    expect(postHeadline("\n Bravo \nsuite", []).title).toBe("Bravo");
    expect(feedPublishRequestSchema.safeParse({ id: "post_12345", text: "  ", media: [] }).success).toBe(false);
  });

  it("keeps a typed title on a post without text, and makes a new one when an automatic title's text changes", () => {
    expect(ownTitle("Gala", "")).toBe("Gala");
    expect(ownTitle("Nouvelle vidéo", "")).toBeNull();
    const form = { title: ownTitle("Gala samedi", "Gala samedi\nVenez"), body: "Gala dimanche\nVenez", titleAr: null, bodyAr: null, pinned: false };
    expect(staffPostData(form, []).title).toBe("Gala dimanche");
  });

  it("shows families by first name only", async () => {
    db.swimPostComment.findMany.mockResolvedValue([
      { id: "k1", postId: "p1", accountId: "acc_2", memberId: "m1", coachId: null, body: "Bravo", createdAt: new Date() },
    ]);
    db.swimMember.findMany.mockResolvedValue([{ id: "m1", fullName: "Lina Belkacem", category: "enfants" }]);
    const page = feedCommentsResponseSchema.parse(await loadComments(family, "p1"));
    expect(page.comments[0].author).toEqual({ kind: "family", name: "Lina", isParent: true, photoUrl: null });
    expect(JSON.stringify(page)).not.toContain("Belkacem");
  });
});

describe("YELL", () => {
  it("counts the day in Algerian time", () => {
    expect(algiersDayStart(new Date("2026-12-30T22:59:00Z")).toISOString()).toBe("2026-12-29T23:00:00.000Z");
    expect(algiersDayStart(new Date("2026-12-30T23:01:00Z")).toISOString()).toBe("2026-12-30T23:00:00.000Z");
  });

  it("stops at 3 a day, but a repeated send is not a new one", async () => {
    const coach = { id: "c1", name: "Amine", photoPublicId: null, photoVersion: null };
    const input = { id: "yell_12345", audience: "all" as const, body: "Piscine fermée" };
    db.coachYell.count.mockResolvedValue(3);
    db.coachYell.findUnique.mockResolvedValue(null);
    expect(await sendYell(coach, input)).toBe("DAILY_LIMIT");
    expect(db.coachYell.create).not.toHaveBeenCalled();
    db.coachYell.findUnique.mockResolvedValue({ ...input, coachId: "c1", createdAt: new Date() });
    expect(await sendYell(coach, input)).toMatchObject({ created: false });
  });
});

describe("contract copies", () => {
  it("keeps the feed contract byte-for-byte identical in every app that has it", () => {
    const read = (dir: string) => fs.readFileSync(path.resolve(process.cwd(), dir, "feed-contract.ts"), "utf8");
    for (const app of ["coach-mobile", "members-mobile"]) expect(read(`${app}/src/contract`)).toBe(read("src/lib"));
  });
});
