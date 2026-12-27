/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";

const { db, session } = vi.hoisted(() => ({
  db: { adminUser: { findUnique: vi.fn() } },
  session: { current: null as any },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("./prisma", () => ({ prisma: db }));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => session.current) }));
vi.mock("./auth-options", () => ({ authOptions: {} }));

import { requireAdminSession } from "./api-auth";
import { passwordStamp } from "./password-stamp";

const signedInWith = (hash: string) => {
  session.current = { user: { id: "a1", role: "staff", pwv: passwordStamp(hash) } };
};

describe("a password reset", () => {
  it("ends sessions signed in with the old password", async () => {
    db.adminUser.findUnique.mockResolvedValue({ id: "a1", role: "staff", passwordHash: "new-hash" });
    signedInWith("old-hash");
    expect((await requireAdminSession()).error?.status).toBe(401);
    signedInWith("new-hash");
    expect((await requireAdminSession()).error).toBeNull();
  });

  it("also ends sessions signed in before stamps existed", async () => {
    db.adminUser.findUnique.mockResolvedValue({ id: "a1", role: "staff", passwordHash: "new-hash" });
    session.current = { user: { id: "a1", role: "staff" } };
    expect((await requireAdminSession()).error?.status).toBe(401);
  });
});
