import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db, rateLimit, refund } = vi.hoisted(() => ({
  db: {
    swimCard: { findUnique: vi.fn() },
    memberInvite: { findUnique: vi.fn(), updateMany: vi.fn() },
    memberAccount: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    memberAccountLink: { findMany: vi.fn(), create: vi.fn(), upsert: vi.fn() },
    memberAuthSession: { create: vi.fn(), updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
  rateLimit: vi.fn(),
  refund: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db, isSqlite: false }));
vi.mock("@/lib/rate-limit", () => ({
  checkAndIncrement: rateLimit,
  refundAttempt: refund,
  getClientIp: () => "127.0.0.1",
}));

import { POST as card } from "./auth/card/route";
import { POST as link } from "./auth/link/route";
import { POST as password, PUT as setPassword } from "./auth/password/route";
import { hashMemberDeviceKey, signMemberAccessToken, verifyMemberAccessToken } from "@/lib/member-auth";
import { cardTokenFromQr, isStrongMemberPassword, memberAuthResponseSchema, normalizeSwimNumber } from "@/lib/member-contract";

const TOKEN = "aB3".repeat(10) + "zZ";
const KEY = "k".repeat(64);
const member = { id: "m1", swimId: "SWM-000001", fullName: "Nageur Un", category: "enfants", photoUrl: null };
const account = (over: Record<string, unknown> = {}) => ({
  id: "acc_1",
  phone: null,
  passwordHash: null,
  locale: "fr",
  loginEnabled: true,
  links: [{ relation: "parent", member }],
  ...over,
});
const linked = (accountId: string, deviceKeyHash: string | null) => ({ accountId, account: { deviceKeyHash } });

function call(body: unknown, signedIn = false, method = "POST") {
  return new NextRequest("http://localhost/api/members/auth", {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(signedIn ? { Authorization: `Bearer ${signMemberAccessToken("acc_1", "ses_1")}` } : {}),
    },
    body: JSON.stringify(body),
  });
}
const scan = (over: Record<string, unknown> = {}) => card(call({ cardToken: TOKEN, deviceKey: KEY, ...over }));
const error = async (res: Response) => [res.status, (await res.json()).error];

beforeEach(() => {
  vi.resetAllMocks();
  rateLimit.mockResolvedValue({ limited: false });
  db.swimCard.findUnique.mockResolvedValue({ status: "active", member: { id: "m1", category: "enfants" } });
  db.memberAccountLink.findMany.mockResolvedValue([]);
  db.memberAccount.create.mockResolvedValue({ id: "acc_1" });
  db.memberAccount.findUnique.mockResolvedValue(account());
  db.memberAccount.updateMany.mockResolvedValue({ count: 1 });
  db.memberAuthSession.create.mockResolvedValue({ id: "ses_new" });
  db.$transaction.mockImplementation((work: (tx: typeof db) => unknown) => work(db));
});

describe("sign-in with the swim card", () => {
  it("lets the first phone in, with an account that has no phone number", async () => {
    const res = await scan();
    expect(res.status).toBe(200);
    const body = memberAuthResponseSchema.parse(await res.json());
    expect(body.account).toMatchObject({ phone: null, hasPassword: false });
    expect(body.linkedSwimmerId).toBe("m1");
    expect(verifyMemberAccessToken(body.accessToken)?.sub).toBe("acc_1");
    expect(db.memberAccount.create.mock.calls[0][0].data).toEqual({
      deviceKeyHash: hashMemberDeviceKey(KEY),
      links: { create: { memberId: "m1", relation: "parent" } },
    });
    expect(refund).toHaveBeenCalledWith("member_card:127.0.0.1");
  });

  it("never takes a phone number from the request", async () => {
    await scan({ phone: "213555123456" });
    expect(JSON.stringify(db.memberAccount.create.mock.calls)).not.toContain("213555123456");
  });

  it("refuses another phone and counts the try", async () => {
    db.memberAccountLink.findMany.mockResolvedValue([linked("acc_9", hashMemberDeviceKey("x".repeat(64)))]);
    expect(await error(await scan())).toEqual([409, "CARD_TAKEN"]);
    db.memberAccountLink.findMany.mockResolvedValue([linked("acc_9", null)]);
    expect(await error(await scan())).toEqual([409, "CARD_TAKEN"]);
    expect(db.memberAccount.create).not.toHaveBeenCalled();
    expect(db.memberAuthSession.create).not.toHaveBeenCalled();
    expect(refund).not.toHaveBeenCalled();
  });

  it("lets the same phone back in, without a second account", async () => {
    db.memberAccountLink.findMany.mockResolvedValue([linked("acc_1", hashMemberDeviceKey(KEY))]);
    expect((await scan()).status).toBe(200);
    expect(db.memberAccount.create).not.toHaveBeenCalled();
  });

  it("keeps a blocked phone out when it scans again", async () => {
    db.memberAccountLink.findMany.mockResolvedValue([linked("acc_1", hashMemberDeviceKey(KEY))]);
    db.memberAccount.findUnique.mockResolvedValue(account({ loginEnabled: false }));
    expect(await error(await scan())).toEqual([403, "ACCOUNT_DISABLED"]);
    expect(db.memberAuthSession.create).not.toHaveBeenCalled();
  });

  it("refuses an unknown, blank or cancelled card, and the printed number", async () => {
    for (const row of [null, { status: "active", member: null }, { status: "voided", member: { id: "m1", category: "enfants" } }]) {
      db.swimCard.findUnique.mockResolvedValueOnce(row);
      expect(await error(await scan())).toEqual([404, "INVALID_CARD"]);
    }
    expect(await error(await scan({ cardToken: "SWM-000001" }))).toEqual([400, "INVALID_CARD"]);
    expect(await error(await scan({ deviceKey: undefined }))).toEqual([400, "INVALID_CARD"]);
  });

  it("is rate limited", async () => {
    rateLimit.mockResolvedValueOnce({ limited: true });
    expect(await error(await scan())).toEqual([429, "RATE_LIMITED"]);
  });

  it("stops one address from taking many free cards: accepted ones are counted and never given back", async () => {
    const counts = new Map<string, number>();
    rateLimit.mockImplementation(async (key: string, { max }: { max: number }) => {
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return { limited: counts.get(key)! > max };
    });
    refund.mockImplementation(async (key: string) => void counts.set(key, counts.get(key)! - 1));
    for (let i = 0; i < 100; i++) expect((await scan()).status).toBe(200);
    expect((await scan()).status).toBe(429);
    expect((await link(call({ cardToken: TOKEN }, true))).status).toBe(429);
  });
});

describe("adding a swimmer with the card", () => {
  it("links a free card and refuses a taken one", async () => {
    const res = await link(call({ cardToken: TOKEN }, true));
    expect(res.status).toBe(200);
    expect(db.memberAccountLink.create).toHaveBeenCalledWith({
      data: { accountId: "acc_1", memberId: "m1", relation: "parent" },
    });

    db.memberAccountLink.create.mockClear();
    db.memberAccountLink.findMany.mockResolvedValue([linked("acc_9", null)]);
    expect(await error(await link(call({ cardToken: TOKEN }, true)))).toEqual([409, "CARD_TAKEN"]);
    expect(db.memberAccountLink.create).not.toHaveBeenCalled();
  });

  it("needs a signed-in, open account", async () => {
    expect((await link(call({ cardToken: TOKEN }))).status).toBe(401);
    db.memberAccount.findUnique.mockResolvedValue(account({ loginEnabled: false }));
    expect((await link(call({ cardToken: TOKEN }, true))).status).toBe(403);
    expect(db.memberAccountLink.create).not.toHaveBeenCalled();
  });

  it("accepts a code from staff for an account without a phone number", async () => {
    db.memberInvite.findUnique.mockResolvedValue({
      id: "i1", memberId: "m2", phone: "213666000000", relation: "parent", expiresAt: new Date(Date.now() + 60_000),
      usedAt: null, usedByAccountId: null, member: { ...member, id: "m2" },
    });
    db.memberInvite.updateMany.mockResolvedValue({ count: 1 });
    expect((await link(call({ code: "ABCD-EFGH" }, true))).status).toBe(200);
  });
});

describe("password", () => {
  const good = "piscine 2027";
  const row = async (accountId: string, value: string) => ({
    accountId, memberId: "m1", account: { passwordHash: await bcrypt.hash(value, 4) },
  });
  const signIn = (over: Record<string, unknown> = {}) =>
    password(call({ swimNumber: "000001", password: good, deviceKey: KEY, ...over }));

  it("signs in to the account that has this password, among the swimmer's accounts", async () => {
    db.memberAccountLink.findMany.mockResolvedValue([await row("acc_9", "autre mot 1"), await row("acc_1", good)]);
    const res = await signIn();
    expect(res.status).toBe(200);
    expect(db.memberAccount.findUnique.mock.calls[0][0].where).toEqual({ id: "acc_1" });
    expect(db.memberAccount.update.mock.calls[0][0].data.deviceKeyHash).toBe(hashMemberDeviceKey(KEY));
    expect(JSON.stringify(await res.json())).not.toContain("$2");
    expect(refund).toHaveBeenCalledTimes(2);
  });

  it("gives one answer for a wrong password, an unknown number and no password yet", async () => {
    db.memberAccountLink.findMany.mockResolvedValueOnce([await row("acc_1", "autre mot 1")]);
    expect(await error(await signIn())).toEqual([401, "WRONG_PASSWORD"]);
    expect(await error(await signIn())).toEqual([401, "WRONG_PASSWORD"]);
    expect(await error(await signIn({ swimNumber: "abc" }))).toEqual([401, "WRONG_PASSWORD"]);
    expect(refund).not.toHaveBeenCalled();
    expect(db.memberAuthSession.create).not.toHaveBeenCalled();
  });

  it("counts guesses per swimmer as well as per address", async () => {
    rateLimit.mockImplementation(async (key: string) => ({ limited: key === "member_password:SWM-000001" }));
    expect(await error(await signIn())).toEqual([429, "RATE_LIMITED"]);
    expect(db.memberAccountLink.findMany).not.toHaveBeenCalled();
  });

  it("keeps a blocked account out", async () => {
    db.memberAccountLink.findMany.mockResolvedValue([await row("acc_1", good)]);
    db.memberAccount.findUnique.mockResolvedValue(account({ loginEnabled: false }));
    expect(await error(await signIn())).toEqual([403, "ACCOUNT_DISABLED"]);
  });

  it("is set by the signed-in client only, stored hashed, and signs out the other phones", async () => {
    expect((await setPassword(call({ password: good }, false, "PUT"))).status).toBe(401);
    expect(await error(await setPassword(call({ password: "12345678" }, true, "PUT")))).toEqual([400, "WEAK_PASSWORD"]);
    expect(db.memberAccount.updateMany).not.toHaveBeenCalled();

    // The first password signs nobody out, a new one does.
    expect((await setPassword(call({ password: good, deviceKey: KEY }, true, "PUT"))).status).toBe(200);
    expect(db.memberAuthSession.updateMany).not.toHaveBeenCalled();
    db.memberAccount.findUnique.mockResolvedValue({ passwordHash: "old" });
    expect((await setPassword(call({ password: good, deviceKey: KEY }, true, "PUT"))).status).toBe(200);
    const saved = db.memberAccount.updateMany.mock.calls[0][0];
    expect(saved.where).toMatchObject({ id: "acc_1", loginEnabled: true, sessions: { some: { id: "ses_1" } } });
    expect(await bcrypt.compare(good, saved.data.passwordHash)).toBe(true);
    expect(db.memberAuthSession.updateMany.mock.calls[0][0].where).toMatchObject({ accountId: "acc_1", id: { not: "ses_1" } });
  });

  it("is refused to a phone that was signed out or blocked", async () => {
    db.memberAccount.updateMany.mockResolvedValue({ count: 0 });
    expect((await setPassword(call({ password: good }, true, "PUT"))).status).toBe(401);
    expect(db.memberAuthSession.updateMany).not.toHaveBeenCalled();
  });
});

describe("card and number formats", () => {
  it("reads only the QR of a swim card, whatever the site address, and keeps its case", () => {
    expect(cardTokenFromQr(`https://aqasports.com/swim/card/${TOKEN}`)).toBe(TOKEN);
    expect(cardTokenFromQr(` http://localhost:3000/swim/card/${TOKEN}/?a=1 `)).toBe(TOKEN);
    for (const other of [TOKEN, `https://aqasports.com/eventscard/${TOKEN}`, `https://x/swim/card/${TOKEN}9`, "SWM-000001", ""]) {
      expect(cardTokenFromQr(other), other).toBeNull();
    }
  });

  it("accepts the number with or without SWM", () => {
    for (const raw of ["000001", "SWM-000001", "swm 000001", " Swm000001 "]) expect(normalizeSwimNumber(raw), raw).toBe("SWM-000001");
    for (const raw of ["00001", "0000011", "ABC-000001", ""]) expect(normalizeSwimNumber(raw), raw).toBeNull();
  });

  it("wants 8 characters with a digit and a letter", () => {
    expect(["12345678", "abcdefgh", "abc1", "a1".repeat(33)].some(isStrongMemberPassword)).toBe(false);
    expect(["abcdefg1", "كلمة السر 7"].every(isStrongMemberPassword)).toBe(true);
  });
});
