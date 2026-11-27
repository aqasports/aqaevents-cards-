import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db } = vi.hoisted(() => ({
  db: {
    memberAuthSession: { updateMany: vi.fn() },
    memberAccount: { updateMany: vi.fn() },
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { POST } from "./push-token/route";
import { signMemberAccessToken } from "@/lib/member-auth";

const TOKEN = "ExponentPushToken[abcdefghijklmnop]";

function post(body: unknown, withAuth = true) {
  return new NextRequest("http://localhost/api/members/push-token", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(withAuth ? { Authorization: `Bearer ${signMemberAccessToken("acc_1", "ses_1")}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  db.memberAuthSession.updateMany.mockResolvedValue({ count: 1 });
  db.memberAccount.updateMany.mockResolvedValue({ count: 1 });
});

describe("POST /api/members/push-token", () => {
  it("needs a member token", async () => {
    expect((await POST(post({ pushToken: TOKEN }, false))).status).toBe(401);
    expect(db.memberAuthSession.updateMany).not.toHaveBeenCalled();
  });

  it("refuses something that is not an Expo push token", async () => {
    const res = await POST(post({ pushToken: "not-a-token" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "INVALID_REQUEST" });
  });

  it("saves the token on this session, removes it from other sessions and saves the language", async () => {
    const res = await POST(post({ pushToken: TOKEN, locale: "ar" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, registered: true });

    expect(db.memberAuthSession.updateMany).toHaveBeenCalledWith({
      where: { id: "ses_1", accountId: "acc_1", revokedAt: null },
      data: { pushToken: TOKEN, lastUsedAt: expect.any(Date) },
    });
    expect(db.memberAuthSession.updateMany).toHaveBeenCalledWith({
      where: { pushToken: TOKEN, id: { not: "ses_1" } },
      data: { pushToken: null },
    });
    expect(db.memberAccount.updateMany).toHaveBeenCalledWith({
      where: { id: "acc_1" },
      data: { locale: "ar" },
    });
  });

  it("turns notifications off with null, touching nothing else", async () => {
    const res = await POST(post({ pushToken: null }));
    expect(await res.json()).toEqual({ ok: true, registered: false });
    expect(db.memberAuthSession.updateMany).toHaveBeenCalledTimes(1);
    expect(db.memberAccount.updateMany).not.toHaveBeenCalled();
  });

  it("answers 401 when the device session was ended", async () => {
    db.memberAuthSession.updateMany.mockResolvedValueOnce({ count: 0 });
    const res = await POST(post({ pushToken: TOKEN }));
    expect(res.status).toBe(401);
  });
});
