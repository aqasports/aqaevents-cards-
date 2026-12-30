import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const { db, adminSession, audit, push } = vi.hoisted(() => ({
  db: {
    swimNewsPost: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
    swimGroup: { findMany: vi.fn() },
    coach: { findMany: vi.fn(async () => []) },
  },
  adminSession: vi.fn(),
  audit: vi.fn(),
  push: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/api-auth", () => ({ requireAdminSession: adminSession }));
vi.mock("@/lib/audit", () => ({ logAdminAction: audit }));
vi.mock("@/lib/rate-limit", () => ({ getClientIp: vi.fn(() => "127.0.0.1") }));
vi.mock("@/lib/feed-push", () => ({ announcePost: push }));

import { GET as list, POST as create } from "./route";
import { DELETE as remove, PATCH as patch } from "./[id]/route";

const params = { params: Promise.resolve({ id: "news_1" }) };
const post = { title: "Gala", body: "Samedi à 10:00." };

function request(url: string, method: string, body?: unknown) {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  adminSession.mockResolvedValue({ session: { user: { id: "admin_1" } }, error: null });
  db.swimNewsPost.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "news_1", ...data }));
  db.swimNewsPost.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "news_1",
    title: "Gala",
    titleAr: null,
    audience: "all",
    audienceValue: null,
    ...data,
  }));
  db.swimNewsPost.deleteMany.mockResolvedValue({ count: 1 });
  db.swimNewsPost.findMany.mockResolvedValue([]);
  db.swimGroup.findMany.mockResolvedValue([]);
});

describe("admin news", () => {
  it("requires an admin session", async () => {
    adminSession.mockResolvedValueOnce({
      session: null,
      error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    });
    expect((await list()).status).toBe(401);
  });

  it("saves a draft without publishing or notifying", async () => {
    const res = await create(request("/api/admin/swim/news", "POST", { post, action: "save" }));
    expect(res.status).toBe(201);
    expect(db.swimNewsPost.create.mock.calls[0][0].data).toMatchObject({
      status: "draft",
      publishedAt: null,
      notifiedAt: null,
      authorAdminId: "admin_1",
    });
    expect(push).not.toHaveBeenCalled();
    expect(audit.mock.calls[0][1]).toBe("NEWS_POST_CREATED");
  });

  it("publishes with a push sent once", async () => {
    await create(request("/api/admin/swim/news", "POST", { post, action: "publish", notify: true }));
    const data = db.swimNewsPost.create.mock.calls[0][0].data;
    expect(data.status).toBe("published");
    expect(data.publishedAt).toBeInstanceOf(Date);
    expect(data.notifiedAt).toBeInstanceOf(Date);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("does not notify again when a published post is published or edited again", async () => {
    db.swimNewsPost.findUnique.mockResolvedValue({
      id: "news_1",
      status: "published",
      publishedAt: new Date("2026-11-20T10:00:00Z"),
      notifiedAt: new Date("2026-11-20T10:00:00Z"),
      media: [],
    });
    const again = await patch(request("/api/admin/swim/news/news_1", "PATCH", { action: "publish", post, notify: true }), params);
    expect((await again.json()).notified).toBe(false);
    const edit = await patch(request("/api/admin/swim/news/news_1", "PATCH", { action: "save", post: { ...post, title: "Gala 2026" } }), params);
    expect(edit.status).toBe(200);
    expect(push).not.toHaveBeenCalled();
    expect(db.swimNewsPost.update.mock.calls[0][0].data.publishedAt).toEqual(new Date("2026-11-20T10:00:00Z"));
  });

  it("archives, and only deletes drafts", async () => {
    db.swimNewsPost.findUnique.mockResolvedValue({ id: "news_1", status: "published", publishedAt: new Date(), notifiedAt: null });
    await patch(request("/api/admin/swim/news/news_1", "PATCH", { action: "archive" }), params);
    expect(db.swimNewsPost.update.mock.calls[0][0].data).toEqual({ status: "archived" });

    db.swimNewsPost.deleteMany.mockResolvedValueOnce({ count: 0 });
    const refused = await remove(request("/api/admin/swim/news/news_1", "DELETE"), params);
    expect(refused.status).toBe(409);
    expect(db.swimNewsPost.deleteMany).toHaveBeenCalledWith({ where: { id: "news_1", status: "draft" } });
  });

  it("refuses empty posts and files the media host did not confirm", async () => {
    const forged = { kind: "image", publicId: "aqa/feed/x", version: 1, signature: "0".repeat(40), width: 10, height: 10, durationMs: null };
    for (const bad of [{ body: "" }, { body: "", media: [] }, { ...post, media: [forged] }]) {
      const res = await create(request("/api/admin/swim/news", "POST", { post: bad, action: "publish" }));
      expect(res.status).toBe(400);
    }
    expect(db.swimNewsPost.create).not.toHaveBeenCalled();
  });

  it("never changes who sees an old group post, and keeps its files on a text-only edit", async () => {
    db.swimNewsPost.findUnique.mockResolvedValue({ id: "news_1", status: "published", publishedAt: new Date(), notifiedAt: null, media: [{ id: "m1", kind: "image" }] });
    await patch(request("/api/admin/swim/news/news_1", "PATCH", { action: "save", post: { ...post, audience: "all" } }), params);
    const data = db.swimNewsPost.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty("audience");
    expect(data).not.toHaveProperty("media");
  });
});
