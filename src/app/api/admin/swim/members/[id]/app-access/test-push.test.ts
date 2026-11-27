import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const { db, adminSession, audit, testPush } = vi.hoisted(() => ({
  db: { swimMember: { findUnique: vi.fn() } },
  adminSession: vi.fn(),
  audit: vi.fn(),
  testPush: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/api-auth", () => ({ requireAdminSession: adminSession }));
vi.mock("@/lib/audit", () => ({ logAdminAction: audit }));
vi.mock("@/lib/rate-limit", () => ({ getClientIp: vi.fn(() => "127.0.0.1") }));
vi.mock("@/lib/member-push", () => ({ sendMemberTestPush: testPush }));

import { POST } from "./test-push/route";

const params = { params: Promise.resolve({ id: "mem_1" }) };
const request = () =>
  new NextRequest("http://localhost/api/admin/swim/members/mem_1/app-access/test-push", { method: "POST" });

beforeEach(() => {
  vi.clearAllMocks();
  adminSession.mockResolvedValue({ session: { user: { id: "admin_1" } }, error: null });
  db.swimMember.findUnique.mockResolvedValue({ id: "mem_1", swimId: "SWM-000123" });
  testPush.mockResolvedValue(2);
});

describe("POST /api/admin/swim/members/[id]/app-access/test-push", () => {
  it("requires an admin session", async () => {
    adminSession.mockResolvedValueOnce({
      session: null,
      error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    });
    expect((await POST(request(), params)).status).toBe(401);
    expect(testPush).not.toHaveBeenCalled();
  });

  it("refuses an unknown swimmer", async () => {
    db.swimMember.findUnique.mockResolvedValueOnce(null);
    expect((await POST(request(), params)).status).toBe(404);
    expect(testPush).not.toHaveBeenCalled();
  });

  it("returns how many phones were reached and logs it", async () => {
    const res = await POST(request(), params);
    expect(await res.json()).toEqual({ devices: 2 });
    expect(testPush).toHaveBeenCalledWith("mem_1");
    expect(audit.mock.calls[0][1]).toBe("MEMBER_APP_TEST_PUSH");
  });
});
