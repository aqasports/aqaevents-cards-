import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db } = vi.hoisted(() => ({
  db: {
    memberAccount: { findUnique: vi.fn() },
    client: { findMany: vi.fn() },
    ledgerEntry: { groupBy: vi.fn() },
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { GET } from "./events-cards/route";
import { signMemberAccessToken } from "@/lib/member-auth";
import { memberEventsCardsResponseSchema } from "@/lib/member-contract";

const get = (withToken = true) =>
  new NextRequest("http://localhost/api/members/events-cards", {
    headers: withToken ? { Authorization: `Bearer ${signMemberAccessToken("acc_1", "ses_1")}` } : {},
  });

const holder = (id: string) => ({
  id,
  fullName: `Holder ${id}`,
  cards: [{ cardCode: `AQA-${id}`, publicToken: `tok_${id}` }],
  ledgerEntries: [
    {
      delta: -2,
      reason: null,
      createdAt: new Date("2026-11-14T10:00:00Z"),
      package: null,
      redemption: { activity: { name: "Paddle" } },
    },
    { delta: 8, reason: "Recharge", createdAt: new Date("2026-11-03T10:00:00Z"), package: null, redemption: null },
  ],
});

/** First call: every client with a card. Second call: only the matched ones, by id. */
function clients(rows: Array<{ id: string; phone: string }>) {
  db.client.findMany.mockImplementation(async (args: { where: { id?: { in: string[] } } }) =>
    args.where.id ? args.where.id.in.map(holder) : rows
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  db.memberAccount.findUnique.mockResolvedValue({ phone: "213555123456", loginEnabled: true });
  db.ledgerEntry.groupBy.mockResolvedValue([{ clientId: "c1", _sum: { delta: 6 } }]);
});

describe("GET /api/members/events-cards", () => {
  it("needs a member token", async () => {
    expect((await GET(get(false))).status).toBe(401);
    expect(db.client.findMany).not.toHaveBeenCalled();
  });

  it("returns the card on the same phone number, however it was typed, with credits and no money", async () => {
    clients([
      { id: "c1", phone: "0555 12 34 56" },
      { id: "c2", phone: "0555 99 99 99" },
    ]);
    const body = await (await GET(get())).json();
    expect(memberEventsCardsResponseSchema.safeParse(body).success).toBe(true);
    expect(body.cards).toHaveLength(1);
    expect(body.cards[0]).toMatchObject({ cardCode: "AQA-c1", balance: 6 });
    expect(body.cards[0].history.map((h: { label: string; delta: number }) => [h.label, h.delta])).toEqual([
      ["Paddle", -2],
      ["Recharge", 8],
    ]);
  });

  it("never matches an empty, short or foreign look-alike number", async () => {
    clients([
      { id: "c1", phone: "" },
      { id: "c2", phone: "-" },
      { id: "c3", phone: "123456" },
      { id: "c4", phone: "+33 555 12 34 56" },
    ]);
    expect(await (await GET(get())).json()).toEqual({ cards: [] });
    db.memberAccount.findUnique.mockResolvedValueOnce({ phone: null, loginEnabled: true });
    expect(await (await GET(get())).json()).toEqual({ cards: [] });
  });

  it("shows nothing for a number shared by many clients", async () => {
    clients(Array.from({ length: 6 }, (_, i) => ({ id: `c${i}`, phone: "0555123456" })));
    expect(await (await GET(get())).json()).toEqual({ cards: [] });
  });

  it("refuses a disabled account", async () => {
    clients([{ id: "c1", phone: "0555123456" }]);
    db.memberAccount.findUnique.mockResolvedValueOnce({ phone: "213555123456", loginEnabled: false });
    expect((await GET(get())).status).toBe(403);
  });
});
