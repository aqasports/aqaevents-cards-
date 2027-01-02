import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db, limit } = vi.hoisted(() => ({
  db: {
    memberAccount: { findUnique: vi.fn() },
    activity: { findMany: vi.fn(), findFirst: vi.fn() },
    activityProposal: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
  },
  limit: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rate-limit", () => ({ checkAndIncrement: limit }));

import { GET, POST } from "./activities/route";
import { signMemberAccessToken } from "@/lib/member-auth";
import { memberActivitiesResponseSchema } from "@/lib/member-contract";

const call = (body?: object, withToken = true) =>
  new NextRequest("http://localhost/api/members/activities", {
    method: body ? "POST" : "GET",
    body: body && JSON.stringify(body),
    headers: withToken ? { Authorization: `Bearer ${signMemberAccessToken("acc_1", "ses_1")}` } : {},
  });

const account = {
  phone: "213555123456",
  loginEnabled: true,
  links: [
    { member: { id: "m1", fullName: "Nageur Un", swimId: "S-1" } },
    { member: { id: "m2", fullName: "Nageur Un", swimId: "S-2" } },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  limit.mockResolvedValue({ limited: false });
  db.memberAccount.findUnique.mockResolvedValue(account);
  db.activity.findFirst.mockResolvedValue({ name: "PMT" });
  db.activityProposal.findFirst.mockResolvedValue(null);
});

describe("/api/members/activities", () => {
  it("needs a member token", async () => {
    expect((await GET(call(undefined, false))).status).toBe(401);
    expect((await POST(call({ activityId: "a1", swimmerId: "m1" }, false))).status).toBe(401);
  });

  it("lists open activities with the swimmer who asked, not a sibling of the same name", async () => {
    const row = { id: "a1", name: "PMT", description: null, places: "Reghaia", duration: "3h", imageUrl: null };
    db.activity.findMany.mockResolvedValue([row, { ...row, id: "a2", name: "Apnée" }]);
    db.activityProposal.findMany.mockResolvedValue([{ title: "Intérêt : PMT", userName: "Nageur Un (S-2)" }]);
    const body = await (await GET(call())).json();
    expect(memberActivitiesResponseSchema.parse(body)).toEqual(body);
    expect(body.activities.map((a: { interestedSwimmerIds: string[] }) => a.interestedSwimmerIds)).toEqual([["m2"], []]);
    expect(db.activity.findMany.mock.calls[0][0].where).toEqual({ active: true });
  });

  it("sends staff the account's own phone and swimmer, whatever the phone app sent", async () => {
    const res = await POST(call({ activityId: "a1", swimmerId: "m1", userPhone: "0", userName: "x" }));
    expect(res.status).toBe(201);
    expect(db.activityProposal.create.mock.calls[0][0].data).toMatchObject({
      title: "Intérêt : PMT",
      userName: "Nageur Un (S-1)",
      userPhone: "213555123456",
      status: "pending",
    });
  });

  it("uses the number on the swimmer's file for an account opened by a card", async () => {
    const links = [{ member: { ...account.links[0].member, phone: "0666 00 00 00" } }];
    db.memberAccount.findUnique.mockResolvedValue({ ...account, phone: null, links });
    expect((await POST(call({ activityId: "a1", swimmerId: "m1" }))).status).toBe(201);
    expect(db.activityProposal.create.mock.calls[0][0].data.userPhone).toBe("0666 00 00 00");
  });

  it("keeps one request when asked twice", async () => {
    db.activityProposal.findFirst.mockResolvedValue({ id: "x" });
    expect((await POST(call({ activityId: "a1", swimmerId: "m1" }))).status).toBe(201);
    expect(db.activityProposal.create).not.toHaveBeenCalled();
  });

  it("refuses another family's swimmer, a closed activity, a disabled account and too many requests", async () => {
    expect((await POST(call({ activityId: "a1", swimmerId: "other" }))).status).toBe(404);
    db.activity.findFirst.mockResolvedValueOnce(null);
    expect((await POST(call({ activityId: "a1", swimmerId: "m1" }))).status).toBe(404);
    db.memberAccount.findUnique.mockResolvedValueOnce({ ...account, loginEnabled: false });
    expect((await POST(call({ activityId: "a1", swimmerId: "m1" }))).status).toBe(403);
    limit.mockResolvedValueOnce({ limited: true });
    expect((await POST(call({ activityId: "a1", swimmerId: "m1" }))).status).toBe(429);
    expect(db.activityProposal.create).not.toHaveBeenCalled();
  });
});
