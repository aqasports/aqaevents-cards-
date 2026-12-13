import { describe, it, expect } from "vitest";
import {
  buildStoreSaleRows,
  findArticleForSku,
  phoneMatchKey,
  signStoreRequest,
  storeBundleId,
  storeOrderLabel,
  verifyStoreSignature,
  type OrderSnapshot,
} from "./store-integration";
import { formatArticleDescription, formatSaleNotes, parseSaleNotes } from "./swim-equipment-utils";

const secret = "test-secret";
const now = 1_800_000_000;

const articles = [
  {
    code: "goggles",
    description: formatArticleDescription({ category: "goggles", stockQty: 20, sku: "AQA-GOG" }, "Lunettes"),
    defaultCostPrice: 1200,
    active: true,
  },
  {
    code: "swimsuit",
    description: formatArticleDescription({ category: "swimsuit", stockQty: 15 }, "Maillot"),
    defaultCostPrice: 2200,
    active: true,
  },
  { code: "old-cap", description: null, defaultCostPrice: 500, active: false },
];

const order: OrderSnapshot = {
  order_id: "order_01",
  number: 7,
  state: "placed",
  snapshot_at: "2026-11-30T10:05:00.000Z",
  placed_at: "2026-11-30T10:00:00.000Z",
  currency: "dzd",
  payment: { method: "cod" },
  customer: { first_name: "Sara", last_name: null, phone: "0661234567", email: null },
  delivery: { method: "desk", wilaya: { name: "Constantine", number: 25 }, commune: "El Khroub", address: "" },
  note: "",
  tracking_number: null,
  items: [
    { id: "li_1", sku: "AQA-GOG", title: "Lunettes", variant: "Junior", quantity: 2, unit_price: 2500, list_unit_price: 2500 },
    { id: "li_2", sku: "swimsuit/M", title: "Maillot", variant: "Taille M", quantity: 1, unit_price: 4500, list_unit_price: 4500 },
    { id: "li_3", sku: "AQA-TEE-M", title: "T-shirt", variant: "M", quantity: 1, unit_price: 2500, list_unit_price: 2500 },
    { id: "li_4", sku: "old-cap", title: "Bonnet", variant: "", quantity: 1, unit_price: 1200, list_unit_price: 1200 },
  ],
  totals: { items: 13200, delivery: 600, total: 13800 },
  received: null,
  returned: null,
  member_discount: null,
  history: { confirmed_at: null, shipped_at: null, delivered_at: null, canceled_at: null },
};

describe("store signature", () => {
  it("accepts a fresh, correctly signed body", () => {
    const body = '{"a":1}';
    expect(verifyStoreSignature(secret, String(now), signStoreRequest(secret, now, body), body, now + 5)).toBe(true);
  });

  it("rejects a changed body, a wrong secret, a stale timestamp or missing headers", () => {
    const body = '{"a":1}';
    const sig = signStoreRequest(secret, now, body);
    expect(verifyStoreSignature(secret, String(now), sig, '{"a":2}', now)).toBe(false);
    expect(verifyStoreSignature("other", String(now), sig, body, now)).toBe(false);
    expect(verifyStoreSignature(secret, String(now), sig, body, now + 301)).toBe(false);
    expect(verifyStoreSignature(secret, null, sig, body, now)).toBe(false);
    expect(verifyStoreSignature("", String(now), sig, body, now)).toBe(false);
  });
});

describe("catalog matching", () => {
  it("matches by article SKU, by code, and by code before a size suffix", () => {
    expect(findArticleForSku(articles, "aqa-gog")?.code).toBe("goggles");
    expect(findArticleForSku(articles, "goggles")?.code).toBe("goggles");
    expect(findArticleForSku(articles, "swimsuit/XL")?.code).toBe("swimsuit");
    expect(findArticleForSku(articles, "unknown")).toBeNull();
    expect(findArticleForSku(articles, null)).toBeNull();
  });
});

describe("an article code against another article's SKU field", () => {
  it("gives the online sale and its money to the article with that code", () => {
    const a = { code: "x", description: null, defaultCostPrice: 100 };
    const b = { code: "y", description: formatArticleDescription({ sku: "x" }), defaultCostPrice: 900 };
    const items = [{ id: "li_x", sku: "x/M", title: "TEST", variant: "M", quantity: 1, unit_price: 1000, list_unit_price: 1000 }];
    for (const list of [[a, b], [b, a]]) {
      const paid = { ...order, items, received: { amount: 1000, at: order.placed_at } };
      const { rows } = buildStoreSaleRows(paid, list);
      expect(rows.map((r) => [r.article, r.costPrice, parseSaleNotes(r.notes).meta.receivedDA])).toEqual([["x", 100, 1000]]);
    }
  });
});

describe("buildStoreSaleRows", () => {
  it("creates one sale per catalog item, switched-off articles included, and lists the rest as unmatched", () => {
    const { rows, unmatched } = buildStoreSaleRows(order, articles);

    expect(rows.map((r) => r.article)).toEqual(["goggles", "swimsuit", "old-cap"]);
    expect(unmatched).toEqual(["AQA-TEE-M"]);

    const [goggles, suit] = rows;
    expect(goggles).toMatchObject({
      clientName: "Sara",
      clientPhone: "0661234567",
      sellPrice: 2500,
      costPrice: 1200,
      quantity: 2,
      soldAt: new Date(order.placed_at),
    });
    const meta = parseSaleNotes(goggles.notes);
    expect(meta.meta).toMatchObject({
      size: "Junior",
      paymentMethod: "cash",
      saleStatus: "reserved",
      bundleId: storeBundleId("order_01"),
      category: "goggles",
      storeState: "placed",
      storeItemId: "li_1",
    });
    expect(meta.userNotes).toBe("AQA Store #7 - Constantine (25) - El Khroub");
    expect(parseSaleNotes(suit.notes).meta.size).toBe("M");
  });
});

describe("buildStoreSaleRows with a deleted article", () => {
  it("keeps the recorded row, even one without a category", () => {
    const notes = formatSaleNotes({ bundleId: "store:o", storeItemId: order.items[0].id });
    const { rows } = buildStoreSaleRows(order, [], [{ article: "gone", costPrice: 500, notes }]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ article: "gone", costPrice: 500 });
  });
});

describe("helpers", () => {
  it("matches the same phone written in different formats", () => {
    expect(phoneMatchKey("0550123456")).toBe("550123456");
    expect(phoneMatchKey("+213 550 12 34 56")).toBe("550123456");
    expect(phoneMatchKey("123")).toBe("");
  });

  it("labels an order without a wilaya", () => {
    expect(storeOrderLabel({ ...order, delivery: { ...order.delivery, wilaya: null, commune: "" } })).toBe("AQA Store #7");
  });
});
