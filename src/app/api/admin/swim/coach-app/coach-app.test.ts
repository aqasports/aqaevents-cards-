import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const { db, adminSession, audit, push, unlock } = vi.hoisted(() => ({
  db: {
    coach: { findMany: vi.fn(), findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    coachAccount: { create: vi.fn(), update: vi.fn() },
    coachAuthSession: { updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
  adminSession: vi.fn(),
  audit: vi.fn(),
  push: vi.fn(),
  unlock: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/api-auth", () => ({ requireAdminSession: adminSession }));
vi.mock("@/lib/audit", () => ({ logAdminAction: audit }));
vi.mock("@/lib/coach-push", () => ({ sendCoachPushNotification: push }));
vi.mock("@/lib/coach-lockout", () => ({ clearCoachFailures: unlock }));

import { GET, POST } from "./route";
import { verifyPassword } from "@/lib/coach-auth";

const post = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/admin/swim/coach-app", { method: "POST", body: JSON.stringify(body) }));
const coach = { id: "c1", name: "Test Coach", phone: "0555 12 34 56", active: true, account: { id: "a1", email: "old@aqa.test" } };
const login = { coachId: "c1", email: " New@AQA.test ", phone: "0555123456", role: "coach" };

beforeEach(() => {
  vi.clearAllMocks();
  adminSession.mockResolvedValue({ session: { user: { id: "admin_1" } }, error: null });
  db.coach.findUnique.mockResolvedValue(coach);
  db.coach.findFirst.mockResolvedValue(null);
  db.$transaction.mockImplementation((all: unknown[]) => Promise.all(all));
});

describe("coach app access", () => {
  it("requires an admin session", async () => {
    adminSession.mockResolvedValue({ session: null, error: NextResponse.json({}, { status: 401 }) });
    expect((await GET()).status).toBe(401);
    expect((await post({ action: "sign_out", coachId: "c1" })).status).toBe(401);
    expect(db.coachAuthSession.updateMany).not.toHaveBeenCalled();
  });

  it("never sends the password hash to the screen", async () => {
    db.coach.findMany.mockResolvedValue([]);
    await GET();
    expect(JSON.stringify(db.coach.findMany.mock.calls[0][0])).not.toContain("passwordHash");
  });

  it("creates a login that works at once, and keeps the password out of the link and the log", async () => {
    db.coach.findUnique.mockResolvedValue({ ...coach, account: null });
    const res = await post({ action: "create", ...login });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await res.json();
    const created = db.coachAccount.create.mock.calls[0][0].data;
    expect(created).toMatchObject({ coachId: "c1", email: "new@aqa.test", role: "coach", loginEnabled: true });
    expect(await verifyPassword(body.password, created.passwordHash)).toBe(true);
    expect(body.whatsappUrl).toBe("https://wa.me/213555123456");
    expect(body.message).toContain(body.password);
    expect(JSON.stringify(audit.mock.calls)).not.toContain(body.password);
  });

  it("does not replace an existing login by accident", async () => {
    expect((await post({ action: "create", ...login })).status).toBe(409);
    expect(db.coachAccount.create).not.toHaveBeenCalled();
  });

  it("changes the email and role only: password and block stay", async () => {
    expect((await post({ action: "update", ...login, role: "head_coach" })).status).toBe(200);
    expect(db.coachAccount.update).toHaveBeenCalledWith({
      where: { coachId: "c1" },
      data: { email: "new@aqa.test", role: "head_coach" },
    });
  });

  it("names what is wrong", async () => {
    expect(await (await post({ action: "update", ...login, email: "nope" })).json()).toEqual({ error: "BAD_EMAIL" });
    expect(await (await post({ action: "update", ...login, phone: "12" })).json()).toEqual({ error: "BAD_PHONE" });
    db.$transaction.mockRejectedValue({ code: "P2002" });
    expect(await (await post({ action: "update", ...login })).json()).toEqual({ error: "EMAIL_USED" });
    db.coach.findFirst.mockResolvedValue({ id: "c2" });
    expect(await (await post({ action: "update", ...login })).json()).toEqual({ error: "PHONE_USED" });
  });

  it("gives a new password, unlocks the login and ends the open sessions without marking them stolen", async () => {
    const body = await (await post({ action: "reset_password", coachId: "c1" })).json();
    const { data } = db.coachAccount.update.mock.calls[0][0];
    expect(Object.keys(data)).toEqual(["passwordHash"]);
    expect(await verifyPassword(body.password, data.passwordHash)).toBe(true);
    expect(unlock).toHaveBeenCalledWith("old@aqa.test");
    const ended = db.coachAuthSession.updateMany.mock.calls[0][0];
    expect(ended.where).toMatchObject({ accountId: "a1", revokedAt: null });
    expect(Object.keys(ended.data)).toEqual(["expiresAt"]);
  });

  it("blocks, signs out and tests the alerts", async () => {
    await post({ action: "set_enabled", coachId: "c1", enabled: false });
    expect(db.coachAccount.update).toHaveBeenCalledWith({ where: { id: "a1" }, data: { loginEnabled: false } });
    await post({ action: "sign_out", coachId: "c1" });
    expect(db.coachAuthSession.updateMany).toHaveBeenCalledTimes(1);
    push.mockResolvedValue(1);
    expect(await (await post({ action: "test_alert", coachId: "c1" })).json()).toEqual({ devices: 1 });
  });
});
