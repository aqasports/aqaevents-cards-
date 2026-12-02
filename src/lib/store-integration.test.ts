import { describe, it, expect } from "vitest";
import {
  buildStoreSaleRows,
  findArticleForSku,
  phoneMatchKey,
  signStoreRequest,
  storeBundleId,
  storeOrderLabel,
  storePaymentToSale,
  verifyStoreSignature,
  type StoreOrder,
} from "./store-integration";
import { formatArticleDescription, parseSaleNotes } from "./swim-equipment-utils";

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

const order: StoreOrder = {
  order_id: "order_01",
  number: 7,
  currency: "dzd",
  payment: { method: "cod" },
  customer: { first_name: "Sara", last_name: "Test", phone: "0661234567", email: null },
  delivery: { method: "Stop-desk", wilaya: { name: "Constantine", number: 25 }, commune: "El Khroub" },
  items: [
    { id: "li_1", sku: "AQA-GOG", title: "Lunettes", variant: "Junior", quantity: 2, unit_price: 2500 },
    { id: "li_2", sku: "swimsuit/M", title: "Maillot", variant: "Taille M", quantity: 1, unit_price: 4500 },
    { id: "li_3", sku: "AQA-TEE-M", title: "T-shirt", variant: "M", quantity: 1, unit_price: 2500 },
    { id: "li_4", sku: "old-cap", title: "Bonnet", variant: null, quantity: 1, unit_price: 1200 },
  ],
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

describe("buildStoreSaleRows", () => {
  it("creates one sale per catalog item with store metadata, and lists the rest as unmatched", () => {
    const soldAt = new Date("2026-11-30T10:00:00Z");
    const { rows, unmatched } = buildStoreSaleRows(order, articles, soldAt);

    expect(rows).toHaveLength(2);
    expect(unmatched.map((u) => u.sku)).toEqual(["AQA-TEE-M", "old-cap"]);

    const [goggles, suit] = rows;
    expect(goggles).toMatchObject({
      article: "goggles",
      clientName: "Sara Test",
      clientPhone: "0661234567",
      sellPrice: 2500,
      costPrice: 1200,
      quantity: 2,
      soldAt,
    });
    const meta = parseSaleNotes(goggles.notes);
    expect(meta.meta).toMatchObject({
      size: "Junior",
      paymentMethod: "cash",
      saleStatus: "reserved",
      bundleId: storeBundleId("order_01"),
      category: "goggles",
    });
    expect(meta.userNotes).toBe("AQA Store #7 - Constantine (25) - El Khroub");
    expect(suit.article).toBe("swimsuit");
    expect(parseSaleNotes(suit.notes).meta.size).toBe("M");
  });

  it("maps a Chargily order to a paid card sale awaiting delivery", () => {
    expect(storePaymentToSale("chargily")).toEqual({ paymentMethod: "card", saleStatus: "paid_pending" });
    expect(storePaymentToSale("cod")).toEqual({ paymentMethod: "cash", saleStatus: "reserved" });
  });
});

describe("helpers", () => {
  it("matches the same phone written in different formats", () => {
    expect(phoneMatchKey("0550123456")).toBe("550123456");
    expect(phoneMatchKey("+213 550 12 34 56")).toBe("550123456");
    expect(phoneMatchKey("123")).toBe("");
  });

  it("labels an order without a wilaya", () => {
    expect(storeOrderLabel({ ...order, delivery: undefined })).toBe("AQA Store #7");
  });
});
