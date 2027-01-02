import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import {
  MEMBER_ACCESS_TOKEN_TTL_SEC,
  MEMBER_INVITE_RETRY_GRACE_MS,
  buildMemberAccountProfile,
  buildMemberInviteMessage,
  generateInviteCode,
  hashInviteCode,
  isInviteSpent,
  relationForCategory,
  signMemberAccessToken,
  verifyMemberAccessToken,
  type RedeemableInvite,
} from "./member-auth";
import { signCoachJwt } from "./coach-auth";
import {
  MEMBER_INVITE_CODE_ALPHABET,
  formatInviteCode,
  formatInviteCodeInput,
  isValidInviteCode,
  normalizeMemberPhone,
} from "./member-contract";

describe("normalizeMemberPhone", () => {
  it.each([
    ["0555 12 34 56", "213555123456"],
    ["555123456", "213555123456"],
    ["+213 555 12 34 56", "213555123456"],
    ["00213555123456", "213555123456"],
    ["+213 0555 12 34 56", "213555123456"],
    ["+33 6 12 34 56 78", "33612345678"],
  ])("%s -> %s", (input, expected) => {
    expect(normalizeMemberPhone(input)).toBe(expected);
  });

  it("rejects numbers that are too short or empty", () => {
    expect(normalizeMemberPhone("12345")).toBeNull();
    expect(normalizeMemberPhone("")).toBeNull();
    expect(normalizeMemberPhone(null)).toBeNull();
  });
});

describe("invite codes", () => {
  it("generates 8 characters from the unambiguous alphabet", () => {
    for (let i = 0; i < 50; i++) {
      const code = generateInviteCode();
      expect(code).toHaveLength(8);
      for (const ch of code) expect(MEMBER_INVITE_CODE_ALPHABET).toContain(ch);
      expect(isValidInviteCode(code)).toBe(true);
    }
  });

  it("hashes the same code the same way whatever its formatting", () => {
    expect(hashInviteCode("abcd-efgh")).toBe(hashInviteCode("ABCDEFGH"));
    expect(hashInviteCode("ABCD EFGH")).toBe(hashInviteCode("ABCDEFGH"));
    expect(hashInviteCode("ABCDEFGH")).not.toBe(hashInviteCode("ABCDEFGJ"));
    expect(hashInviteCode("ABCDEFGH")).not.toContain("ABCDEFGH");
  });

  it("formats codes for display and while typing", () => {
    expect(formatInviteCode("abcdefgh")).toBe("ABCD-EFGH");
    expect(formatInviteCodeInput("ab")).toBe("AB");
    expect(formatInviteCodeInput("abcde")).toBe("ABCD-E");
    expect(formatInviteCodeInput("ab0o1i-cdefghjk")).toBe("ABCD-EFGH");
  });

  it("refuses look-alike characters", () => {
    expect(isValidInviteCode("ABCD-EFG0")).toBe(false);
    expect(isValidInviteCode("ABCD-EFGI")).toBe(false);
  });

  it("builds the WhatsApp message in French and Arabic with the code", () => {
    const message = buildMemberInviteMessage("Yanis", "ABCD-EFGH");
    expect(message).toContain("Salam Yanis");
    expect(message).toContain("ABCD-EFGH");
    expect(message).toContain("السلام عليكم Yanis");
    expect(message).not.toMatch(/[٠-٩]/);
  });

  it("links children to their parent's account", () => {
    expect(relationForCategory("enfants")).toBe("parent");
    expect(relationForCategory("homme")).toBe("self");
    expect(relationForCategory(null)).toBe("self");
  });
});

describe("member access tokens", () => {
  it("verifies its own tokens", () => {
    const token = signMemberAccessToken("acc_1", "ses_1");
    const payload = verifyMemberAccessToken(token);
    expect(payload?.sub).toBe("acc_1");
    expect(payload?.sid).toBe("ses_1");
    expect(payload?.aud).toBe("aqa-member");
  });

  it("rejects expired tokens", () => {
    const issuedAt = 1_000_000;
    const token = signMemberAccessToken("acc_1", "ses_1", issuedAt);
    expect(verifyMemberAccessToken(token, issuedAt + MEMBER_ACCESS_TOKEN_TTL_SEC - 1)).not.toBeNull();
    expect(verifyMemberAccessToken(token, issuedAt + MEMBER_ACCESS_TOKEN_TTL_SEC)).toBeNull();
  });

  it("rejects a tampered payload", () => {
    const [header, , signature] = signMemberAccessToken("acc_1", "ses_1").split(".");
    const forged = Buffer.from(
      JSON.stringify({ sub: "acc_2", sid: "ses_1", aud: "aqa-member", iat: 1, exp: 9_999_999_999 })
    ).toString("base64url");
    expect(verifyMemberAccessToken(`${header}.${forged}.${signature}`)).toBeNull();
  });

  it("never accepts a coach token", () => {
    const coachToken = signCoachJwt({
      sub: "acc_1",
      coachId: "coach_1",
      role: "coach",
      email: "coach@example.test",
      name: "Coach",
      sessionId: "ses_1",
    });
    expect(verifyMemberAccessToken(coachToken)).toBeNull();
  });

  it("rejects garbage", () => {
    expect(verifyMemberAccessToken("")).toBeNull();
    expect(verifyMemberAccessToken("a.b")).toBeNull();
    expect(verifyMemberAccessToken("a.b.c")).toBeNull();
  });
});

describe("invite reuse rules", () => {
  const base: RedeemableInvite = {
    id: "inv_1",
    memberId: "mem_1",
    phone: "213555123456",
    relation: "self",
    expiresAt: new Date(Date.now() + 60_000),
    usedAt: null,
    usedByAccountId: null,
    member: { id: "mem_1", swimId: "SWM-000001", fullName: "Yanis B", category: "homme", photoUrl: null },
  };

  it("allows an unused, unexpired invite", () => {
    expect(isInviteSpent(base, "acc_1")).toBe(false);
  });

  it("refuses an expired invite", () => {
    expect(isInviteSpent({ ...base, expiresAt: new Date(Date.now() - 1) }, "acc_1")).toBe(true);
  });

  it("lets the same account retry shortly after using it, but nobody else", () => {
    const used = { ...base, usedAt: new Date(), usedByAccountId: "acc_1" };
    expect(isInviteSpent(used, "acc_1")).toBe(false);
    expect(isInviteSpent(used, "acc_2")).toBe(true);
    const old = { ...used, usedAt: new Date(Date.now() - MEMBER_INVITE_RETRY_GRACE_MS - 1) };
    expect(isInviteSpent(old, "acc_1")).toBe(true);
  });
});

describe("buildMemberAccountProfile", () => {
  const account = {
    id: "acc_1",
    phone: "213555123456",
    passwordHash: null,
    locale: "fr",
    loginEnabled: true,
    links: [
      {
        relation: "parent",
        member: { id: "mem_1", swimId: "SWM-000001", fullName: "Lina B", category: "enfants", photoUrl: null },
      },
    ],
  };

  it("lists linked swimmers with first names", () => {
    const profile = buildMemberAccountProfile(account);
    expect(profile.swimmers).toEqual([
      {
        id: "mem_1",
        swimId: "SWM-000001",
        firstName: "Lina",
        fullName: "Lina B",
        category: "enfants",
        relation: "parent",
        photoUrl: null,
      },
    ]);
  });

  it("adds the swimmer linked in the same request once", () => {
    const extra = {
      member: { id: "mem_2", swimId: "SWM-000002", fullName: "Adam B", category: "enfants", photoUrl: null },
      relation: "parent",
    };
    expect(buildMemberAccountProfile(account, extra).swimmers.map((s) => s.id)).toEqual(["mem_1", "mem_2"]);
    const again = { ...extra, member: account.links[0].member };
    expect(buildMemberAccountProfile(account, again).swimmers).toHaveLength(1);
  });
});
