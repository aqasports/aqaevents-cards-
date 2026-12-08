/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi } from "vitest";
import { adjustArticleStocks, decrementArticleStocks } from "./swim-equipment-stock";
import { formatArticleDescription, parseArticleDescription } from "./swim-equipment-utils";

function makeTx(articles: Array<{ id: string; code: string; description: string | null }>) {
  const update = vi.fn().mockResolvedValue({});
  const tx = {
    swimEquipmentArticle: {
      findMany: vi.fn().mockResolvedValue(articles),
      update,
    },
  };
  return { tx: tx as any, update };
}

describe("swim equipment stock", () => {
  const goggles = { id: "a1", code: "goggles", description: formatArticleDescription({ stockQty: 5 }, "x") };
  const untracked = { id: "a2", code: "cap", description: "no stock tracking" };

  it("decrements tracked stock, merging quantities per article and never below 0", async () => {
    const { tx, update } = makeTx([goggles, untracked]);
    await decrementArticleStocks(tx, [
      { article: "goggles", quantity: 3 },
      { article: "goggles", quantity: 4 },
      { article: "cap", quantity: 1 },
    ]);
    expect(update).toHaveBeenCalledTimes(1);
    const desc = update.mock.calls[0][0].data.description;
    expect(parseArticleDescription(desc, "goggles").meta.stockQty).toBe(0);
  });

  it("increments tracked stock for restocks", async () => {
    const { tx, update } = makeTx([goggles]);
    await adjustArticleStocks(tx, [{ article: "goggles", quantity: 2 }], "increment");
    const desc = update.mock.calls[0][0].data.description;
    expect(parseArticleDescription(desc, "goggles").meta.stockQty).toBe(7);
    expect(parseArticleDescription(desc, "goggles").cleanDescription).toBe("x");
  });

  it("does nothing for an empty list", async () => {
    const { tx, update } = makeTx([goggles]);
    await adjustArticleStocks(tx, [], "decrement");
    expect(tx.swimEquipmentArticle.findMany).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
});

describe("swim equipment stock of an item the online shop counts", () => {
  const jammer = { id: "a3", code: "jammer", description: '[CAT_META_START]{"inStore":true,"stockQty":5}[CAT_META_END]' };

  it("is left alone when the shop is connected", async () => {
    vi.stubEnv("STORE_API_URL", "http://shop.test:9000");
    vi.stubEnv("STORE_API_KEY", "sk_test");
    const { tx, update } = makeTx([jammer]);
    await decrementArticleStocks(tx, [{ article: "jammer", quantity: 2 }]);
    expect(update).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it("is counted here as before when no shop is connected", async () => {
    vi.stubEnv("STORE_API_URL", "");
    const { tx, update } = makeTx([jammer]);
    await decrementArticleStocks(tx, [{ article: "jammer", quantity: 2 }]);
    const desc = update.mock.calls[0][0].data.description;
    expect(parseArticleDescription(desc, "jammer").meta).toMatchObject({ stockQty: 3, inStore: true });
    vi.unstubAllEnvs();
  });
});
