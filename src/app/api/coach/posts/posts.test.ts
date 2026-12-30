import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";

const { db, session, groupIds, limit, push, audit } = vi.hoisted(() => ({
  db: {
    swimNewsPost: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    swimGroup: { findMany: vi.fn() },
  },
  session: vi.fn(),
  groupIds: vi.fn(),
  limit: vi.fn(),
  push: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/coach-auth", () => ({ requireCoachSession: session }));
vi.mock("@/lib/coach-rbac", () => ({ resolveCoachGroupIds: groupIds }));
vi.mock("@/lib/rate-limit", () => ({ checkAndIncrement: limit }));
vi.mock("@/lib/member-push", () => ({ scheduleNewsPush: push }));
vi.mock("@/lib/audit", () => ({ logAdminAction: audit }));

import { GET, POST } from "./route";
import { POST as archive } from "./[id]/archive/route";
import { coachPostsResponseSchema } from "@/lib/coach-contract";

const post = { id: "post-12345678", title: "Séance déplacée", body: "Samedi à 10:00.", groupId: "grp_a" };
const send = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/coach/posts", { method: "POST", body: JSON.stringify(body) }));
const signedIn = (role: string) => session.mockResolvedValue({ error: null, coach: { id: "coach_1", name: "Amine" }, role });

beforeEach(() => {
  vi.clearAllMocks();
  signedIn("coach");
  groupIds.mockResolvedValue(["grp_a"]);
  limit.mockResolvedValue({ limited: false });
  db.swimGroup.findMany.mockResolvedValue([{ id: "grp_a", name: "Kids Dauphins" }]);
  db.swimNewsPost.create.mockImplementation(async ({ data }: { data: object }) => ({ ...data, createdAt: new Date() }));
});

describe("coach posts", () => {
  it("publishes at once to a group of the coach, signed, with one push", async () => {
    const res = await send(post);
    expect(res.status).toBe(201);
    expect((await res.json()).post).toMatchObject({ audience: "group", audienceName: "Kids Dauphins" });
    expect(db.swimNewsPost.create.mock.calls[0][0].data).toMatchObject({
      status: "published",
      audience: "group",
      audienceValue: "grp_a",
      authorCoachId: "coach_1",
      publishedAt: expect.any(Date),
      notifiedAt: expect.any(Date),
    });
    expect(push).toHaveBeenCalledTimes(1);
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it("refuses another coach's group, every family for a coach, and assistants", async () => {
    expect((await send({ ...post, groupId: "grp_z" })).status).toBe(403);
    expect((await send({ ...post, groupId: null })).status).toBe(403);
    signedIn("assistant");
    expect((await send(post)).status).toBe(403);
    expect(db.swimNewsPost.create).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("lets the head coach post to every family", async () => {
    signedIn("head_coach");
    expect((await send({ ...post, groupId: null })).status).toBe(201);
    expect(db.swimNewsPost.create.mock.calls[0][0].data).toMatchObject({ audience: "all", audienceValue: null });
  });

  it("stores and notifies once when the phone sends the same post again", async () => {
    db.swimNewsPost.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" }));
    const stored = { ...post, audience: "group", audienceValue: "grp_a", publishedAt: new Date(), createdAt: new Date() };
    db.swimNewsPost.findUnique.mockResolvedValueOnce({ ...stored, authorCoachId: "coach_1" });
    expect((await send(post)).status).toBe(201);
    db.swimNewsPost.findUnique.mockResolvedValueOnce({ ...stored, authorCoachId: "coach_2" });
    expect((await send(post)).status).toBe(409);
    expect(push).not.toHaveBeenCalled();
  });

  it("refuses empty text and too many posts", async () => {
    expect((await send({ ...post, title: "  " })).status).toBe(400);
    limit.mockResolvedValueOnce({ limited: true });
    expect((await send(post)).status).toBe(429);
  });

  it("lists and removes the coach's own posts only", async () => {
    db.swimNewsPost.findMany.mockResolvedValue([
      { id: "p1", title: "A", body: "B", audience: "group", audienceValue: "grp_a", publishedAt: new Date(), createdAt: new Date() },
    ]);
    const body = await (await GET(new NextRequest("http://localhost/api/coach/posts"))).json();
    expect(coachPostsResponseSchema.safeParse(body).success).toBe(true);
    expect(db.swimNewsPost.findMany.mock.calls[0][0].where).toEqual({ authorCoachId: "coach_1", status: "published" });

    const remove = () => archive(new NextRequest("http://localhost/x", { method: "POST" }), { params: Promise.resolve({ id: "p1" }) });
    db.swimNewsPost.updateMany.mockResolvedValueOnce({ count: 1 });
    expect((await remove()).status).toBe(200);
    expect(db.swimNewsPost.updateMany.mock.calls[0][0].where).toEqual({ id: "p1", authorCoachId: "coach_1", status: "published" });
    db.swimNewsPost.updateMany.mockResolvedValueOnce({ count: 0 });
    expect((await remove()).status).toBe(404);
  });
});
