/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db, tables } = vi.hoisted(() => {
  const tables: Record<string, { findMany: ReturnType<typeof vi.fn> }> = {};
  const db = new Proxy({} as any, {
    get: (_, name: string) => (tables[name] ??= { findMany: vi.fn().mockResolvedValue([]) }),
  });
  return { db, tables };
});
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/api-auth", () => ({ requireSuperAdminSession: vi.fn().mockResolvedValue({ session: { user: {} } }) }));

import { GET, POST } from "./route";

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("SUPABASE_STORAGE_URL", "");
});

describe("backup", () => {
  it("includes the members app and chat tables without any token or code", async () => {
    const { data } = await (await GET()).json();
    for (const key of [
      "memberAccounts", "memberAccountLinks", "memberAuthSessions", "memberInvites", "swimGroupChangeRequests", "swimMemberRequests",
      "swimNewsPosts", "chatThreads", "chatMessages", "chatReadMarkers", "chatReports",
      "swimPostMedia", "swimPostLikes", "swimPostComments", "swimCommentReports", "coachYells",
    ]) {
      expect(data).toHaveProperty(key);
    }
    const sessionFields = tables.memberAuthSession.findMany.mock.calls[0][0].select;
    const inviteFields = tables.memberInvite.findMany.mock.calls[0][0].select;
    expect(sessionFields).not.toHaveProperty("refreshTokenHash");
    expect(sessionFields).not.toHaveProperty("pushToken");
    expect(inviteFields).not.toHaveProperty("codeHash");
  });

  it("reports failure when the scheduled run saved no file", async () => {
    const res = await POST(new NextRequest("http://localhost/api/admin/backup", { method: "POST" }));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ success: false, uploaded: false });
  });
});
