import { describe, it, expect } from "vitest";
import { erpSync, isStoreMember, type MemberLite } from "./store-orders";
import { buildStoreSaleRows, type OrderSnapshot } from "./store-integration";

const articles = [
  { code: "test-jammer", description: null, defaultCostPrice: 1000 },
  { code: "test-cap", description: null, defaultCostPrice: 200 },
];

const order = (over: Partial<OrderSnapshot> = {}): OrderSnapshot => ({
  order_id: "order_1",
  number: 12,
  state: "delivered",
  snapshot_at: "2026-12-08T10:00:00.000Z",
  placed_at: "2026-12-01T10:00:00.000Z",
  currency: "dzd",
  payment: { method: "cod" },
  customer: { first_name: "TEST", last_name: null, phone: "0550123456", email: null },
  delivery: { method: "home", wilaya: { number: 16, name: "Alger" }, commune: "Hydra", address: "TEST" },
  note: "",
  tracking_number: null,
  items: [
    { id: "i1", sku: "test-jammer/M", title: "TEST jammer", variant: "M", quantity: 1, unit_price: 2500, list_unit_price: 2500 },
    { id: "i2", sku: "test-cap/U", title: "TEST cap", variant: "U", quantity: 2, unit_price: 400, list_unit_price: 400 },
  ],
  totals: { items: 3300, delivery: 800, total: 4100 },
  received: null,
  returned: null,
  member_discount: null,
  history: { confirmed_at: null, shipped_at: null, delivered_at: null, canceled_at: null },
  ...over,
});

const recorded = (o: OrderSnapshot) => buildStoreSaleRows(o, articles).rows;
const paid = (amount: number, at = "2026-12-08T11:00:00.000Z") => ({ amount, at });

describe("erpSync", () => {
  it("is null when the rows say what the order says", () => {
    for (const o of [
      order(),
      order({ received: paid(3000) }),
      order({ received: paid(0) }),
      order({ state: "returned", returned: { at: "2026-12-08T11:00:00.000Z", fee: 300 } }),
      order({ state: "canceled" }),
    ]) {
      expect(erpSync(o, recorded(o), articles)).toBeNull();
    }
  });

  it("names an item with no ERP article first, even when nothing is recorded", () => {
    const o = order({ items: [{ ...order().items[0], sku: "test-unknown/M" }, order().items[1]] });
    expect(erpSync(o, [], articles)).toBe("unknown_article");
    expect(erpSync(o, recorded(o), articles)).toBe("unknown_article");
  });

  it("keeps a recorded line whose article was deleted since", () => {
    expect(erpSync(order(), recorded(order()), [articles[1]])).toBeNull();
  });

  it("is missing when the order has no rows", () => {
    expect(erpSync(order(), [], articles)).toBe("missing");
  });

  it("is outdated on a different state, received money, fee or item total", () => {
    const before = recorded(order());
    const withMoney = recorded(order({ received: paid(3000) }));
    const returned = order({ state: "returned", returned: { at: "2026-12-08T11:00:00.000Z", fee: 300 } });
    const cases: Array<[OrderSnapshot, ReturnType<typeof recorded>]> = [
      [order({ state: "shipped" }), before],
      [order({ received: paid(3000) }), before],
      [order({ received: paid(0) }), before], // 0 received is not the same as nothing received
      [order({ received: paid(2900) }), withMoney],
      [order({ received: paid(3000, "2026-11-30T11:00:00.000Z") }), withMoney], // another month
      [order(), withMoney], // the money was taken off again
      [{ ...returned, returned: { ...returned.returned!, fee: 500 } }, recorded(returned)],
      [order({ items: [{ ...order().items[0], unit_price: 2125 }, order().items[1]] }), before],
    ];
    for (const [now, rows] of cases) expect(erpSync(now, rows, articles)).toBe("outdated");
  });
});

describe("isStoreMember", () => {
  const now = new Date("2026-12-08T09:00:00.000Z");
  const member = (over: Partial<MemberLite> = {}): MemberLite => ({
    phone: "05 50 12 34 56",
    duration: "3m",
    formula: "G10",
    priceDA: 5000,
    paymentStatus: "paid",
    notes: null,
    dateOfStart: "2026-10-05T00:00:00.000Z",
    subscriptionStart: "2026-10-05T00:00:00.000Z",
    subscriptionEnd: "2027-01-05T00:00:00.000Z",
    payments: [],
    ...over,
  });

  it("is a running subscription that is paid or partly paid, found by phone", () => {
    expect(isStoreMember("0550123456", [member()], now)).toBe(true);
    expect(isStoreMember("+213550123456", [member({ paymentStatus: "partial" })], now)).toBe(true);
    expect(isStoreMember("0550123456", [member({ paymentStatus: "unpaid" })], now)).toBe(false);
    expect(isStoreMember("0660000000", [member()], now)).toBe(false);
  });

  it("holds on the last day and not after it", () => {
    expect(isStoreMember("0550123456", [member({ subscriptionEnd: "2026-12-08T00:00:00.000Z" })], now)).toBe(true);
    expect(isStoreMember("0550123456", [member({ subscriptionEnd: "2026-12-07T00:00:00.000Z" })], now)).toBe(false);
  });

  it("matches no one on an empty or unreadable phone", () => {
    expect(isStoreMember("", [member({ phone: "" })], now)).toBe(false);
    expect(isStoreMember("abc", [member({ phone: "-" })], now)).toBe(false);
  });

  it("takes any member of a phone that several share", () => {
    const old = member({ subscriptionEnd: "2026-10-30T00:00:00.000Z" });
    expect(isStoreMember("0550123456", [old, member()], now)).toBe(true);
  });

  it("keeps a Starter who paid this month after the 25th, when the stored status speaks of next month", () => {
    const starter = (payments: MemberLite["payments"]) =>
      member({
        duration: "1m",
        formula: "Starter",
        paymentStatus: "unpaid",
        dateOfStart: "2026-12-01T00:00:00.000Z",
        subscriptionStart: "2026-12-01T00:00:00.000Z",
        subscriptionEnd: "2026-12-31T00:00:00.000Z",
        payments,
      });
    const late = new Date("2026-12-27T09:00:00.000Z");
    expect(isStoreMember("0550123456", [starter([{ amount: 5000, paidAt: "2026-12-01T09:00:00.000Z" }])], late)).toBe(true);
    expect(isStoreMember("0550123456", [starter([])], late)).toBe(false);
  });
});
