import fs from "fs";
import path from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db, rateLimit, refund } = vi.hoisted(() => {
  const db = {
    memberInvite: { findUnique: vi.fn(), updateMany: vi.fn() },
    memberAccount: { upsert: vi.fn(), findUnique: vi.fn() },
    memberAccountLink: { upsert: vi.fn() },
    memberAuthSession: { create: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
    swimNewsPost: { findMany: vi.fn() },
    chatThread: { findMany: vi.fn() },
    $transaction: vi.fn(),
  };
  return { db, rateLimit: vi.fn(), refund: vi.fn() };
});

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rate-limit", () => ({
  checkAndIncrement: rateLimit,
  refundAttempt: refund,
  getClientIp: vi.fn(() => "127.0.0.1"),
}));

import { POST as redeem } from "./auth/redeem/route";
import { POST as link } from "./auth/link/route";
import { POST as refresh } from "./auth/refresh/route";
import { POST as logout } from "./auth/logout/route";
import { GET as me } from "./me/route";
import {
  hashInviteCode,
  hashMemberRefreshToken,
  nextMemberRefreshToken,
  signMemberAccessToken,
  verifyMemberAccessToken,
} from "@/lib/member-auth";

const PHONE = "213555123456";
const CODE = "ABCD-EFGH";

const member = {
  id: "mem_1",
  swimId: "SWM-000001",
  fullName: "Lina Benali",
  category: "enfants",
  photoUrl: null,
};

function invite(overrides: Record<string, unknown> = {}) {
  return {
    id: "inv_1",
    memberId: member.id,
    phone: PHONE,
    relation: "parent",
    expiresAt: new Date(Date.now() + 86_400_000),
    usedAt: null,
    usedByAccountId: null,
    member,
    ...overrides,
  };
}

function account(overrides: Record<string, unknown> = {}) {
  return { id: "acc_1", phone: PHONE, locale: "fr", loginEnabled: true, links: [], ...overrides };
}

function post(url: string, body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost${url}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function bearer(accountId = "acc_1") {
  return { Authorization: `Bearer ${signMemberAccessToken(accountId, "ses_1")}` };
}

beforeEach(() => {
  vi.clearAllMocks();
  rateLimit.mockResolvedValue({ limited: false });
  db.memberInvite.findUnique.mockResolvedValue(invite());
  db.memberInvite.updateMany.mockResolvedValue({ count: 1 });
  db.memberAccount.upsert.mockResolvedValue(account());
  db.memberAccount.findUnique.mockResolvedValue(account());
  db.memberAccountLink.upsert.mockResolvedValue({ id: "link_1" });
  db.memberAuthSession.create.mockResolvedValue({ id: "ses_new" });
  db.memberAuthSession.updateMany.mockResolvedValue({ count: 1 });
  db.swimNewsPost.findMany.mockResolvedValue([]);
  db.chatThread.findMany.mockResolvedValue([]);
  db.$transaction.mockImplementation(async (arg: unknown) =>
    typeof arg === "function" ? (arg as (tx: typeof db) => unknown)(db) : Promise.all(arg as unknown[])
  );
});

describe("POST /api/members/auth/redeem", () => {
  it("signs in, links the swimmer and returns a working token pair", async () => {
    const res = await redeem(post("/api/members/auth/redeem", { phone: "0555 12 34 56", code: "abcd efgh" }));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(db.memberInvite.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { codeHash: hashInviteCode(CODE) } })
    );
    expect(db.memberAccount.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { phone: PHONE } })
    );
    expect(db.memberAccountLink.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: { accountId: "acc_1", memberId: "mem_1", relation: "parent" },
      })
    );
    const stored = db.memberAuthSession.create.mock.calls[0][0].data.refreshTokenHash;
    expect(stored).toBe(hashMemberRefreshToken(body.refreshToken));
    expect(stored).not.toBe(body.refreshToken);
    expect(verifyMemberAccessToken(body.accessToken)?.sub).toBe("acc_1");
    expect(body.linkedSwimmerId).toBe("mem_1");
    expect(body.account.swimmers).toEqual([
      expect.objectContaining({ id: "mem_1", firstName: "Lina", relation: "parent" }),
    ]);
  });

  it("answers an unknown code and a wrong phone the same way", async () => {
    db.memberInvite.findUnique.mockResolvedValueOnce(null);
    const unknown = await redeem(post("/api/members/auth/redeem", { phone: PHONE, code: CODE }));
    const wrongPhone = await redeem(post("/api/members/auth/redeem", { phone: "0666 00 00 00", code: CODE }));
    expect(unknown.status).toBe(401);
    expect(wrongPhone.status).toBe(401);
    expect(await unknown.json()).toEqual({ error: "INVALID_CODE" });
    expect(await wrongPhone.json()).toEqual({ error: "INVALID_CODE" });
    expect(db.memberAccount.upsert).not.toHaveBeenCalled();
  });

  it("refuses an expired code without creating an account", async () => {
    db.memberInvite.findUnique.mockResolvedValueOnce(invite({ expiresAt: new Date(Date.now() - 1000) }));
    const res = await redeem(post("/api/members/auth/redeem", { phone: PHONE, code: CODE }));
    expect(res.status).toBe(410);
    expect(await res.json()).toEqual({ error: "CODE_EXPIRED" });
    expect(db.memberAccount.upsert).not.toHaveBeenCalled();
  });

  it("refuses a code already used by another account", async () => {
    db.memberInvite.findUnique.mockResolvedValueOnce(
      invite({ usedAt: new Date(), usedByAccountId: "acc_other" })
    );
    const res = await redeem(post("/api/members/auth/redeem", { phone: PHONE, code: CODE }));
    expect(res.status).toBe(410);
    expect(db.memberAuthSession.create).not.toHaveBeenCalled();
  });

  it("lets the same phone retry right after a timeout", async () => {
    db.memberInvite.findUnique.mockResolvedValueOnce(invite({ usedAt: new Date(), usedByAccountId: "acc_1" }));
    const res = await redeem(post("/api/members/auth/redeem", { phone: PHONE, code: CODE }));
    expect(res.status).toBe(200);
  });

  it("refuses when a parallel request claimed the code first", async () => {
    db.memberInvite.updateMany.mockResolvedValueOnce({ count: 0 });
    const res = await redeem(post("/api/members/auth/redeem", { phone: PHONE, code: CODE }));
    expect(res.status).toBe(410);
    expect(db.memberAuthSession.create).not.toHaveBeenCalled();
  });

  it("refuses a disabled account", async () => {
    db.memberAccount.upsert.mockResolvedValueOnce(account({ loginEnabled: false }));
    const res = await redeem(post("/api/members/auth/redeem", { phone: PHONE, code: CODE }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "ACCOUNT_DISABLED" });
  });

  it("validates the body", async () => {
    const missingPhone = await redeem(post("/api/members/auth/redeem", { code: CODE }));
    expect(await missingPhone.json()).toEqual({ error: "INVALID_REQUEST" });
    const badCode = await redeem(post("/api/members/auth/redeem", { phone: PHONE, code: "ABCD-EFG0" }));
    expect(await badCode.json()).toEqual({ error: "INVALID_CODE" });
    const badPhone = await redeem(post("/api/members/auth/redeem", { phone: "abcdefgh", code: CODE }));
    expect(await badPhone.json()).toEqual({ error: "INVALID_PHONE" });
    expect(db.memberInvite.findUnique).not.toHaveBeenCalled();
  });

  it("is rate limited per IP", async () => {
    rateLimit.mockResolvedValueOnce({ limited: true });
    const res = await redeem(post("/api/members/auth/redeem", { phone: PHONE, code: CODE }));
    expect(res.status).toBe(429);
    expect(rateLimit).toHaveBeenCalledWith("member_redeem:127.0.0.1", expect.any(Object));
  });
});

describe("POST /api/members/auth/link", () => {
  it("needs a member token", async () => {
    const res = await link(post("/api/members/auth/link", { code: CODE }));
    expect(res.status).toBe(401);
  });

  it("refuses a code issued to another phone", async () => {
    db.memberInvite.findUnique.mockResolvedValueOnce(invite({ phone: "213666000000" }));
    const res = await link(post("/api/members/auth/link", { code: CODE }, bearer()));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "PHONE_MISMATCH" });
    expect(db.memberAccountLink.upsert).not.toHaveBeenCalled();
  });

  it("adds the swimmer to the signed-in account", async () => {
    const res = await link(post("/api/members/auth/link", { code: CODE }, bearer()));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.linkedSwimmerId).toBe("mem_1");
    expect(body.account.swimmers.map((s: { id: string }) => s.id)).toEqual(["mem_1"]);
    expect(db.memberAuthSession.create).not.toHaveBeenCalled();
  });
});

describe("POST /api/members/auth/refresh", () => {
  const raw = "a".repeat(64);

  function session(overrides: Record<string, unknown> = {}) {
    return {
      id: "ses_1",
      accountId: "acc_1",
      revokedAt: null,
      expiresAt: new Date(Date.now() + 86_400_000),
      platform: "android",
      deviceLabel: null,
      appVersion: "1.0.0",
      pushToken: null,
      account: { loginEnabled: true },
      ...overrides,
    };
  }

  it("rotates the refresh token", async () => {
    db.memberAuthSession.findUnique.mockResolvedValueOnce(session());
    const res = await refresh(post("/api/members/auth/refresh", { refreshToken: raw }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.refreshToken).not.toBe(raw);
    expect(db.memberAuthSession.updateMany).toHaveBeenCalledWith({
      where: { id: "ses_1", revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(verifyMemberAccessToken(body.accessToken)?.sid).toBe("ses_new");
  });

  it("ends every session when an old refresh token is reused", async () => {
    db.memberAuthSession.findUnique.mockResolvedValueOnce(session({ revokedAt: new Date() }));
    const res = await refresh(post("/api/members/auth/refresh", { refreshToken: raw }));
    expect(res.status).toBe(401);
    expect(db.memberAuthSession.updateMany).toHaveBeenCalledWith({
      where: { accountId: "acc_1", revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(db.memberAuthSession.create).not.toHaveBeenCalled();
  });

  it("refuses unknown, expired and disabled", async () => {
    db.memberAuthSession.findUnique.mockResolvedValueOnce(null);
    expect((await refresh(post("/api/members/auth/refresh", { refreshToken: raw }))).status).toBe(401);
    db.memberAuthSession.findUnique.mockResolvedValueOnce(session({ expiresAt: new Date(Date.now() - 1) }));
    expect((await refresh(post("/api/members/auth/refresh", { refreshToken: raw }))).status).toBe(401);
    db.memberAuthSession.findUnique.mockResolvedValueOnce(session({ account: { loginEnabled: false } }));
    expect((await refresh(post("/api/members/auth/refresh", { refreshToken: raw }))).status).toBe(403);
  });

  it("does not issue a second pair when a parallel refresh won", async () => {
    db.memberAuthSession.findUnique.mockResolvedValueOnce(session());
    db.memberAuthSession.updateMany.mockResolvedValueOnce({ count: 0 });
    const res = await refresh(post("/api/members/auth/refresh", { refreshToken: raw }));
    expect(res.status).toBe(401);
    expect(db.memberAuthSession.create).not.toHaveBeenCalled();
  });
});

describe("POST /api/members/auth/logout", () => {
  it("revokes the device session and always answers ok", async () => {
    const res = await logout(post("/api/members/auth/logout", { refreshToken: "b".repeat(64) }));
    expect(res.status).toBe(200);
    expect(db.memberAuthSession.updateMany).toHaveBeenCalledWith({
      where: {
        refreshTokenHash: {
          in: [hashMemberRefreshToken("b".repeat(64)), hashMemberRefreshToken(nextMemberRefreshToken("b".repeat(64)))],
        },
        revokedAt: null,
      },
      data: { revokedAt: expect.any(Date) },
    });
    const empty = await logout(post("/api/members/auth/logout", {}));
    expect(empty.status).toBe(200);
  });
});

describe("GET /api/members/me", () => {
  function get(headers: Record<string, string> = {}) {
    return new NextRequest("http://localhost/api/members/me", { headers });
  }

  it("needs a member token and makes no query without one", async () => {
    expect((await me(get())).status).toBe(401);
    expect((await me(get({ Authorization: "Bearer nope" }))).status).toBe(401);
    expect(db.memberAccount.findUnique).not.toHaveBeenCalled();
  });

  it("returns only the swimmers linked to the account", async () => {
    db.memberAccount.findUnique.mockResolvedValueOnce(
      account({ links: [{ relation: "parent", member }] })
    );
    const res = await me(get(bearer()));
    expect(res.status).toBe(200);
    expect(db.memberAccount.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "acc_1" } })
    );
    const body = await res.json();
    expect(body.account.swimmers).toHaveLength(1);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("refuses a disabled account", async () => {
    db.memberAccount.findUnique.mockResolvedValueOnce(account({ loginEnabled: false }));
    expect((await me(get(bearer()))).status).toBe(403);
  });
});

describe("members contract", () => {
  it("is byte-for-byte identical in the ERP and the members app", () => {
    const server = fs.readFileSync(path.resolve(process.cwd(), "src/lib/member-contract.ts"), "utf8");
    const mobile = fs.readFileSync(
      path.resolve(process.cwd(), "members-mobile/src/contract/member-contract.ts"),
      "utf8"
    );
    expect(mobile).toBe(server);
  });

  it("keeps the chat contract byte-for-byte identical in the ERP, the members app and the coach app", () => {
    const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), "utf8");
    const server = read("src/lib/chat-contract.ts");
    expect(read("members-mobile/src/contract/chat-contract.ts")).toBe(server);
    expect(read("coach-mobile/src/contract/chat-contract.ts")).toBe(server);
  });

  it("keeps the chat contract free of imports other than zod, so the apps can copy it", () => {
    const server = fs.readFileSync(path.resolve(process.cwd(), "src/lib/chat-contract.ts"), "utf8");
    const imports = server.match(/^import .* from "([^"]+)";$/gm) ?? [];
    expect(imports).toEqual(['import { z } from "zod";']);
  });
});

describe("refresh retried after a lost reply", () => {
  const raw = "c".repeat(64);
  const DAY = 86_400_000;

  function session(overrides: Record<string, unknown> = {}) {
    return {
      id: "ses_1",
      accountId: "acc_1",
      revokedAt: null,
      expiresAt: new Date(Date.now() + DAY),
      platform: "android",
      deviceLabel: null,
      appVersion: "1.0.0",
      pushToken: null,
      account: { loginEnabled: true },
      ...overrides,
    };
  }
  const successor = (overrides: Record<string, unknown> = {}) => ({
    id: "ses_new",
    accountId: "acc_1",
    revokedAt: null,
    expiresAt: new Date(Date.now() + DAY),
    ...overrides,
  });
  const send = () => refresh(post("/api/members/auth/refresh", { refreshToken: raw }));
  const revokedAgo = (ms: number) => session({ revokedAt: new Date(Date.now() - ms) });
  const revokedAll = { where: { accountId: "acc_1", revokedAt: null }, data: { revokedAt: expect.any(Date) } };

  async function firstRotation() {
    db.memberAuthSession.findUnique.mockReset();
    db.memberAuthSession.findUnique.mockResolvedValueOnce(session());
    const token = (await (await send()).json()).refreshToken as string;
    db.memberAuthSession.create.mockClear();
    db.memberAuthSession.updateMany.mockClear();
    return token;
  }

  it("sends the same new token again, without a second session", async () => {
    const token = await firstRotation();
    db.memberAuthSession.findUnique.mockResolvedValueOnce(revokedAgo(30_000)).mockResolvedValueOnce(successor());
    const res = await send();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.refreshToken).toBe(token);
    expect(verifyMemberAccessToken(body.accessToken)?.sid).toBe("ses_new");
    expect(db.memberAuthSession.findUnique).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { refreshTokenHash: hashMemberRefreshToken(token) } })
    );
    expect(db.memberAuthSession.create).not.toHaveBeenCalled();
    expect(db.memberAuthSession.updateMany).not.toHaveBeenCalled();
  });

  it("ends every session after 2 minutes", async () => {
    await firstRotation();
    db.memberAuthSession.findUnique.mockResolvedValueOnce(revokedAgo(121_000)).mockResolvedValueOnce(successor());
    expect((await send()).status).toBe(401);
    expect(db.memberAuthSession.updateMany).toHaveBeenCalledWith(revokedAll);
  });

  it("refuses once the new session was signed out or used onwards", async () => {
    await firstRotation();
    db.memberAuthSession.findUnique
      .mockResolvedValueOnce(revokedAgo(30_000))
      .mockResolvedValueOnce(successor({ revokedAt: new Date() }));
    expect((await send()).status).toBe(401);
    expect(db.memberAuthSession.updateMany).toHaveBeenCalledWith(revokedAll);
  });

  it("refuses a disabled account", async () => {
    await firstRotation();
    db.memberAuthSession.findUnique
      .mockResolvedValueOnce(session({ revokedAt: new Date(), account: { loginEnabled: false } }))
      .mockResolvedValueOnce(successor());
    expect((await send()).status).toBe(403);
  });

  it("answers the slower of two parallel refreshes with the same token", async () => {
    const token = await firstRotation();
    db.memberAuthSession.findUnique.mockResolvedValueOnce(session()).mockResolvedValueOnce(successor());
    db.memberAuthSession.updateMany.mockResolvedValueOnce({ count: 0 });
    const res = await send();
    expect(res.status).toBe(200);
    expect((await res.json()).refreshToken).toBe(token);
    expect(db.memberAuthSession.create).not.toHaveBeenCalled();
  });
});

describe("sign-in limit counts failures only", () => {
  it("gives the attempt back after a successful sign-in", async () => {
    await redeem(post("/api/members/auth/redeem", { phone: PHONE, code: CODE }));
    expect(refund).toHaveBeenCalledWith("member_redeem:127.0.0.1");
  });

  it("keeps it after a failed one", async () => {
    db.memberInvite.findUnique.mockResolvedValueOnce(null);
    await redeem(post("/api/members/auth/redeem", { phone: PHONE, code: CODE }));
    expect(refund).not.toHaveBeenCalled();
  });
});

describe("second groups in the app", () => {
  it("lights the chat dot for a swimmer's second group only", async () => {
    const thread = (groupId: string) => ({ kind: "group", groupId, lastMessageAt: new Date(), reads: [] });
    const links = [{ relation: "parent", member: { ...member, groupId: "g1", notes: "[GROUPS:g1,g2]" } }];
    const get = () => new NextRequest("http://localhost/api/members/me", { headers: bearer() });

    db.memberAccount.findUnique.mockResolvedValue(account({ links }));
    db.chatThread.findMany.mockResolvedValueOnce([thread("g2")]);
    expect((await (await me(get())).json()).chatUnread).toBe(true);

    db.chatThread.findMany.mockResolvedValueOnce([thread("g9")]);
    expect((await (await me(get())).json()).chatUnread).toBe(false);
  });
});
