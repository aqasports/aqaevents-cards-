/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

// Rows change in one step, as in Postgres; reads and writes yield, so read-then-write loses counts.
const { rows, db } = vi.hoisted(() => {
  const rows = new Map<string, any>();
  const later = () => new Promise((r) => setTimeout(r, 0));
  const apply = (row: any, data: any) =>
    Object.entries(data).forEach(([k, v]: [string, any]) => {
      row[k] = v && typeof v === "object" && "increment" in v ? row[k] + v.increment : v;
    });
  const db: any = {
    rateLimitBucket: {
      findUnique: async ({ where }: any) => {
        await later();
        return rows.has(where.key) ? { ...rows.get(where.key) } : null;
      },
      create: async ({ data }: any) => {
        await later();
        if (rows.has(data.key)) throw Object.assign(new Error("duplicate"), { code: "P2002" });
        rows.set(data.key, { ...data });
        return data;
      },
      upsert: async ({ where, create, update }: any) => {
        await later();
        if (rows.has(where.key)) apply(rows.get(where.key), update);
        else rows.set(where.key, { ...create });
        return { ...rows.get(where.key) };
      },
      update: async ({ where, data }: any) => {
        await later();
        apply(rows.get(where.key), data);
        return { ...rows.get(where.key) };
      },
      updateMany: async () => ({ count: 0 }),
    },
  };
  db.$transaction = async (run: any) => run(db);
  return { rows, db };
});
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("./prisma", () => ({ prisma: db }));

import { recordFailedAttempt } from "./auth";
import { recordCoachFailure } from "./coach-lockout";
import { checkAndIncrement } from "./rate-limit";

const tenTimes = (attempt: () => Promise<unknown>) => Promise.all(Array.from({ length: 10 }, attempt));

beforeEach(() => rows.clear());

describe("parallel wrong logins", () => {
  it("counts every one against an admin account and locks it", async () => {
    await tenTimes(() => recordFailedAttempt("a@x.dz"));
    expect(rows.get("login-email:a@x.dz").count).toBe(10);
    expect(rows.get("login-email:a@x.dz").lockUntil).toBeInstanceOf(Date);
  });

  it("counts every one against a coach account and locks it", async () => {
    await tenTimes(() => recordCoachFailure("a@x.dz"));
    expect(rows.get("coach-login-email:a@x.dz").count).toBe(10);
    expect(rows.get("coach-login-email:a@x.dz").lockUntil).toBeInstanceOf(Date);
  });

  it("counts every one against an address", async () => {
    await tenTimes(() => checkAndIncrement("ip", { windowMs: 60_000, max: 5 }));
    expect(rows.get("ip").count).toBe(10);
  });
});
