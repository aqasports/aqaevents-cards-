import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { accountAccess, buildCoachAccessMessage, generateCoachPassword, swimmerAccess } from "./app-access";

const now = new Date("2027-01-02T10:00:00Z");
const before = new Date("2027-01-01T10:00:00Z");
const after = new Date("2027-01-09T10:00:00Z");
const open = { lastUsedAt: before, expiresAt: after, pushToken: "token" };
const ended = { ...open, expiresAt: before };
const account = { loginEnabled: true, lastLoginAt: before, sessions: [open] };

describe("app access state", () => {
  it("tells connected, signed out, never used and blocked apart", () => {
    expect(accountAccess(account, now)).toEqual({ state: "connected", lastActiveAt: before, alertsOn: true });
    expect(accountAccess({ ...account, sessions: [ended] }, now)).toEqual({ state: "signed_out", lastActiveAt: before, alertsOn: false });
    expect(accountAccess({ loginEnabled: true, lastLoginAt: null, sessions: [] }, now)).toEqual({ state: "never", lastActiveAt: null, alertsOn: false });
    expect(accountAccess({ ...account, loginEnabled: false }, now).state).toBe("blocked");
  });

  it("takes the best linked phone of a swimmer, then the latest invite", () => {
    expect(swimmerAccess([{ ...account, loginEnabled: false }, account], null, now).state).toBe("connected");
    expect(swimmerAccess([], { usedAt: null, expiresAt: after }, now).state).toBe("invited");
    expect(swimmerAccess([], { usedAt: null, expiresAt: before }, now).state).toBe("expired");
    // Used, then the access was removed: nothing is left to use.
    expect(swimmerAccess([], { usedAt: before, expiresAt: after }, now).state).toBe("none");
    expect(swimmerAccess([], null, now).state).toBe("none");
  });
});

describe("coach password", () => {
  it("is different each time, easy to read and in the message", () => {
    const passwords = new Set(Array.from({ length: 200 }, generateCoachPassword));
    expect(passwords.size).toBe(200);
    for (const password of passwords) expect(password).toMatch(/^[a-hjkmnp-z2-9]{4}(-[a-hjkmnp-z2-9]{4}){2}$/);
    const message = buildCoachAccessMessage("Test", "a@b.test", "abcd-efgh-2345");
    expect(message.match(/abcd-efgh-2345/g)).toHaveLength(2);
    expect(message).not.toMatch(/[٠-٩۰-۹]/);
  });
});
