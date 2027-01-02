import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const { db, adminSession, audit } = vi.hoisted(() => {
  const db = {
    swimMember: { findUnique: vi.fn() },
    memberInvite: { updateMany: vi.fn(), create: vi.fn() },
    memberAccountLink: { findFirst: vi.fn(), delete: vi.fn(), count: vi.fn() },
    memberAuthSession: { updateMany: vi.fn() },
    memberAccount: { update: vi.fn() },
    $transaction: vi.fn(),
  };
  return { db, adminSession: vi.fn(), audit: vi.fn() };
});

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/api-auth", () => ({ requireAdminSession: adminSession }));
vi.mock("@/lib/audit", () => ({ logAdminAction: audit }));
vi.mock("@/lib/rate-limit", () => ({ getClientIp: vi.fn(() => "127.0.0.1") }));

import { DELETE, GET, PATCH, POST } from "./route";
import { hashInviteCode } from "@/lib/member-auth";

const params = { params: Promise.resolve({ id: "mem_1" }) };

function request(method: string, body?: unknown, query = "") {
  return new NextRequest(`http://localhost/api/admin/swim/members/mem_1/app-access${query}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  adminSession.mockResolvedValue({ session: { user: { id: "admin_1" } }, error: null });
  db.swimMember.findUnique.mockResolvedValue({
    id: "mem_1",
    swimId: "SWM-000001",
    fullName: "Lina Benali",
    phone: "0555 12 34 56",
    category: "enfants",
  });
  db.memberInvite.updateMany.mockResolvedValue({ count: 1 });
  db.memberInvite.create.mockResolvedValue({ id: "inv_1" });
  db.memberAccountLink.findFirst.mockResolvedValue({
    id: "link_1",
    accountId: "acc_1",
    account: { phone: "213555123456" },
  });
  db.memberAccountLink.delete.mockResolvedValue({ id: "link_1" });
  db.memberAccountLink.count.mockResolvedValue(0);
  db.memberAuthSession.updateMany.mockResolvedValue({ count: 2 });
  db.$transaction.mockImplementation(async (arg: unknown) =>
    typeof arg === "function" ? (arg as (tx: typeof db) => unknown)(db) : Promise.all(arg as unknown[])
  );
});

describe("admin app access", () => {
  it("requires an admin session", async () => {
    adminSession.mockResolvedValueOnce({
      session: null,
      error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    });
    const res = await POST(request("POST", {}), params);
    expect(res.status).toBe(401);
    expect(db.memberInvite.create).not.toHaveBeenCalled();
  });

  it("issues a code for the phone on file and expires older unused codes", async () => {
    const res = await POST(request("POST", {}), params);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(body.phone).toBe("213555123456");
    expect(body.whatsappUrl.startsWith("https://wa.me/213555123456?text=")).toBe(true);
    expect(decodeURIComponent(body.whatsappUrl)).toContain(body.code);
    expect(body.message).toContain("Salam Lina");

    expect(db.memberInvite.updateMany).toHaveBeenCalledWith({
      where: { memberId: "mem_1", usedAt: null, expiresAt: { gt: expect.any(Date) } },
      data: { expiresAt: expect.any(Date) },
    });
    const created = db.memberInvite.create.mock.calls[0][0].data;
    expect(created.codeHash).toBe(hashInviteCode(body.code));
    expect(created.relation).toBe("parent");
    expect(created.phone).toBe("213555123456");
    expect(created.createdByAdminId).toBe("admin_1");
    expect(JSON.stringify(created)).not.toContain(body.code.replace("-", ""));

    const auditDetails = audit.mock.calls[0][3] as string;
    expect(audit.mock.calls[0][1]).toBe("MEMBER_APP_INVITE");
    expect(auditDetails).not.toContain(body.code);
  });

  it("uses the phone typed by staff", async () => {
    const res = await POST(request("POST", { phone: "+213 661 00 00 00" }), params);
    expect((await res.json()).phone).toBe("213661000000");
  });

  it("refuses an unusable phone and an unknown swimmer", async () => {
    db.swimMember.findUnique.mockResolvedValueOnce({
      id: "mem_1",
      swimId: "SWM-000001",
      fullName: "Lina",
      phone: "",
      category: "enfants",
    });
    expect((await POST(request("POST", {}), params)).status).toBe(400);
    db.swimMember.findUnique.mockResolvedValueOnce(null);
    expect((await POST(request("POST", {}), params)).status).toBe(404);
  });

  it("lists linked phones and the latest invite", async () => {
    db.swimMember.findUnique.mockResolvedValueOnce({
      id: "mem_1",
      fullName: "Lina Benali",
      phone: "0555 12 34 56",
      appAccountLinks: [
        {
          id: "link_1",
          relation: "parent",
          createdAt: new Date("2026-11-20T10:00:00Z"),
          account: { phone: "213555123456", lastLoginAt: null, loginEnabled: true },
        },
      ],
      appInvites: [],
    });
    const res = await GET(request("GET"), params);
    const body = await res.json();
    expect(body.suggestedPhone).toBe("213555123456");
    expect(body.links).toEqual([expect.objectContaining({ id: "link_1", phone: "213555123456" })]);
    expect(body.latestInvite).toBeNull();
  });

  it("removes access and ends sessions when the account has no swimmer left", async () => {
    const res = await DELETE(request("DELETE", undefined, "?linkId=link_1"), params);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ removed: true, sessionsRevoked: true });
    expect(db.memberAccountLink.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "link_1", memberId: "mem_1" } })
    );
    expect(db.memberAuthSession.updateMany).toHaveBeenCalledWith({
      where: { accountId: "acc_1", revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(audit.mock.calls[0][1]).toBe("MEMBER_APP_ACCESS_REMOVED");
  });

  it("blocks and removes an account opened by a card, which has no phone number", async () => {
    db.memberAccountLink.findFirst.mockResolvedValue({ id: "link_1", accountId: "acc_1", account: { phone: null } });
    expect((await PATCH(request("PATCH", { linkId: "link_1", action: "block" }), params)).status).toBe(200);
    expect((await DELETE(request("DELETE", undefined, "?linkId=link_1"), params)).status).toBe(200);
    expect(audit.mock.calls.map((c) => c[3])).toEqual(["block, signed in by card", "signed in by card, all sessions ended"]);
  });

  it("keeps sessions when the account still follows another swimmer", async () => {
    db.memberAccountLink.count.mockResolvedValueOnce(1);
    const res = await DELETE(request("DELETE", undefined, "?linkId=link_1"), params);
    expect(await res.json()).toEqual({ removed: true, sessionsRevoked: false });
    expect(db.memberAuthSession.updateMany).not.toHaveBeenCalled();
  });

  it("refuses a link of another swimmer or a missing link id", async () => {
    expect((await DELETE(request("DELETE"), params)).status).toBe(400);
    db.memberAccountLink.findFirst.mockResolvedValueOnce(null);
    expect((await DELETE(request("DELETE", undefined, "?linkId=other"), params)).status).toBe(404);
    expect(db.memberAccountLink.delete).not.toHaveBeenCalled();
  });

  it("blocks, unblocks and signs out the linked phone only", async () => {
    expect((await PATCH(request("PATCH", { linkId: "link_1", action: "block" }), params)).status).toBe(200);
    expect(db.memberAccount.update).toHaveBeenCalledWith({ where: { id: "acc_1" }, data: { loginEnabled: false } });
    await PATCH(request("PATCH", { linkId: "link_1", action: "unblock" }), params);
    expect(db.memberAccount.update).toHaveBeenLastCalledWith({ where: { id: "acc_1" }, data: { loginEnabled: true } });
    await PATCH(request("PATCH", { linkId: "link_1", action: "sign_out" }), params);
    expect(Object.keys(db.memberAuthSession.updateMany.mock.calls[0][0].data)).toEqual(["expiresAt"]);

    db.memberAccountLink.findFirst.mockResolvedValue(null);
    expect((await PATCH(request("PATCH", { linkId: "other", action: "block" }), params)).status).toBe(404);
    expect((await PATCH(request("PATCH", { linkId: "link_1", action: "delete" }), params)).status).toBe(400);
  });
});
