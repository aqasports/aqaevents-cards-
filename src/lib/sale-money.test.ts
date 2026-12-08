import { describe, expect, it } from "vitest";
import { countedSale, isStoreOrderSale, saleMoney, saleMoneyDate, shareAmount } from "./sale-money";
import { formatSaleNotes, STORE_CANCELED_NOTE, type SaleMetadata } from "./swim-equipment-utils";

const line = { sellPrice: 2500, costPrice: 1500, quantity: 2, soldAt: "2026-12-01T10:00:00Z" };
const online = (meta: Partial<SaleMetadata>, userNotes = "") => ({
  ...line,
  notes: formatSaleNotes({ bundleId: "store:o1", ...meta }, userNotes),
});
const paid = { receivedDA: 4700, receivedAt: "2027-01-03T09:00:00Z" };

describe("shareAmount", () => {
  it("rounds each share down and puts the rest on the last one", () => {
    expect(shareAmount(1000, [1, 1, 1])).toEqual([333, 333, 334]);
    expect(shareAmount(500, [0, 0])).toEqual([0, 500]);
    expect(shareAmount(4700, [5000, 2500])).toEqual([3133, 1567]);
    expect(shareAmount(500, [])).toEqual([]);
  });
});

describe("saleMoney", () => {
  it("counts a pool sale on its sale date, whatever its status", () => {
    const expected = { revenueDA: 5000, costDA: 3000, units: 2, date: line.soldAt };
    expect(saleMoney({ ...line, notes: null })).toEqual(expected);
    expect(saleMoney({ ...line, notes: formatSaleNotes({ saleStatus: "reserved", bundleId: "bundle_1" }) })).toEqual(
      expected
    );
  });

  it("counts nothing for an online order until the money is received", () => {
    expect(saleMoney(online({ storeState: "delivered", saleStatus: "reserved" }))).toBeNull();
    // A row marked paid with no amount recorded is still not money.
    expect(saleMoney(online({ storeState: "delivered" }))).toBeNull();
  });

  it("counts what was received, on the day it was received", () => {
    expect(saleMoney(online({ storeState: "delivered", ...paid }))).toEqual({
      revenueDA: 4700,
      costDA: 3000,
      units: 2,
      date: "2027-01-03T09:00:00Z",
    });
    // 0 is a real amount.
    expect(saleMoney(online({ storeState: "delivered", ...paid, receivedDA: 0 }))).toMatchObject({
      revenueDA: 0,
      costDA: 3000,
    });
  });

  it("counts nothing once the order is returned or canceled", () => {
    expect(saleMoney(online({ storeState: "returned", ...paid }))).toBeNull();
    expect(saleMoney(online({ storeState: "canceled", ...paid }))).toBeNull();
    expect(saleMoney(online(paid, STORE_CANCELED_NOTE))).toBeNull();
  });
});

describe("helpers around saleMoney", () => {
  it("knows an online order row by its bundle id", () => {
    expect(isStoreOrderSale(online({}).notes)).toBe(true);
    expect(isStoreOrderSale(formatSaleNotes({ bundleId: "bundle_store:1" }))).toBe(false);
    expect(isStoreOrderSale("store:o1 typed by hand")).toBe(false);
    expect(isStoreOrderSale(null)).toBe(false);
  });

  it("dates a sale by its money, else by the sale", () => {
    expect(saleMoneyDate({ ...line, notes: null })).toBe(line.soldAt);
    expect(saleMoneyDate(online({ storeState: "shipped" }))).toBe(line.soldAt);
    expect(saleMoneyDate(online(paid))).toBe(paid.receivedAt);
  });

  it("turns a row into what price times quantity sums may count", () => {
    const pool = { ...line, notes: null };
    expect(countedSale(pool)).toBe(pool);
    expect(countedSale(online({}))).toBeNull();
    expect(countedSale(online(paid))).toMatchObject({
      sellPrice: 4700,
      costPrice: 3000,
      quantity: 1,
      soldAt: paid.receivedAt,
    });
  });
});
