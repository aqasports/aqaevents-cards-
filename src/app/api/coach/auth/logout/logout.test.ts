import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db } = vi.hoisted(() => ({ db: { coachAuthSession: { updateMany: vi.fn() } } }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { POST } from "./route";
import { hashRefreshToken, parseSpecialties } from "@/lib/coach-auth";

beforeEach(() => vi.clearAllMocks());

describe("coach sign-out", () => {
  it("ends the session from the refresh token alone, once the access token has expired", async () => {
    const res = await POST(
      new NextRequest("http://localhost/x", {
        method: "POST",
        headers: { Authorization: "Bearer expired" },
        body: JSON.stringify({ refreshToken: "refresh-1" }),
      })
    );
    expect(res.status).toBe(200);
    expect(db.coachAuthSession.updateMany.mock.calls[0][0].where).toEqual({
      refreshTokenHash: hashRefreshToken("refresh-1"),
      revokedAt: null,
    });
  });
});

describe("coach specialties", () => {
  it("reads the text typed in the ERP as well as a JSON list", () => {
    expect(parseSpecialties("Crawl, Apnee")).toEqual(["Crawl", "Apnee"]);
    expect(parseSpecialties('["Crawl"]')).toEqual(["Crawl"]);
    expect(parseSpecialties("2024")).toEqual(["2024"]);
    expect(parseSpecialties(null)).toEqual([]);
  });
});
