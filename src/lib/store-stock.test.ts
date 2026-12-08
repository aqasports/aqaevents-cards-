import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { holdAfterSave, saleStock } from "./store-stock";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));

const meta = (tag: "SALE" | "CAT", value: Record<string, unknown>) =>
  `[${tag}_META_START]${JSON.stringify(value)}[${tag}_META_END]`;
const jammer = { code: "test-jammer", description: meta("CAT", { inStore: true, sizes: ["S", "M"] }) };
const cap = { code: "test-cap", description: meta("CAT", { sizes: ["Unique"] }) };
const towel = { code: "test-towel", description: meta("CAT", { inStore: true, sizes: ["Unique"] }) };

const sale = (size: string, quantity: number, more: Record<string, unknown> = {}, article = "test-jammer") => ({
  article,
  quantity,
  notes: meta("SALE", { ...(size && { size }), ...more }),
});
/** A sale whose units the shop already counts. */
const counted = (size: string, quantity: number) => sale(size, quantity, { storeStock: true });
const line = (size: string, quantity: number) => ({ sku: `test-jammer/${size}`, quantity });

beforeEach(() => {
  vi.stubEnv("STORE_API_URL", "http://shop.test:9000");
  vi.stubEnv("STORE_API_KEY", "sk_test");
});
afterEach(() => vi.unstubAllEnvs());

describe("holdAfterSave", () => {
  it("a new sale of a shop item holds what it sells", () => {
    expect(holdAfterSave(null, sale("M", 2), jammer)).toEqual([line("M", 2)]);
  });

  it("a changed quantity or size says what the sale holds now", () => {
    expect(holdAfterSave(counted("M", 2), counted("M", 3), jammer)).toEqual([line("M", 3)]);
    expect(holdAfterSave(counted("M", 2), counted("S", 2), jammer)).toEqual([line("M", 0), line("S", 2)]);
  });

  it("a deleted sale gives back, also when its article is gone", () => {
    expect(holdAfterSave(counted("M", 2), null, null)).toEqual([line("M", 0)]);
  });

  it("says nothing when neither the size nor the quantity changed", () => {
    expect(holdAfterSave(counted("M", 2), counted("M", 2), jammer)).toBeNull();
  });

  it("leaves alone a sale recorded before its article joined the shop", () => {
    expect(holdAfterSave(sale("M", 1), sale("S", 4), jammer)).toBeNull();
    expect(holdAfterSave(sale("M", 1), null, jammer)).toBeNull();
  });

  it("follows a sale moved to or from a shop item", () => {
    expect(holdAfterSave(counted("M", 1), sale("Unique", 1, {}, "test-cap"), cap)).toEqual([line("M", 0)]);
    expect(holdAfterSave(sale("Unique", 1, {}, "test-cap"), sale("S", 1), jammer)).toEqual([line("S", 1)]);
  });

  it("never holds for a pool-only item, an online order row, or with no shop connected", () => {
    expect(holdAfterSave(null, sale("Unique", 1, {}, "test-cap"), cap)).toBeNull();
    const online = sale("M", 1, { bundleId: "store:o1" });
    expect(holdAfterSave(null, online, jammer)).toBeNull();
    expect(holdAfterSave(online, null, null)).toBeNull();
    vi.stubEnv("STORE_API_KEY", "");
    expect(holdAfterSave(null, sale("M", 2), jammer)).toBeNull();
    expect(holdAfterSave(counted("M", 2), null, null)).toBeNull();
  });
});

describe("saleStock: the notes to save with a sale", () => {
  it("marks a sale the shop counts and fills in an article's only size", () => {
    const result = saleStock(null, sale("", 1, { swimId: "TEST1" }, "test-towel"), towel);
    expect(result).toMatchObject({ ok: true, lines: [{ sku: "test-towel/Unique", quantity: 1 }] });
    expect(result.ok && result.notes).toBe(meta("SALE", { size: "Unique", swimId: "TEST1", storeStock: true }));
  });

  it("needs a size of the article for a shop item", () => {
    for (const size of ["", "XXL", "m"]) expect(saleStock(null, sale(size, 1), jammer)).toMatchObject({ ok: false });
    expect(saleStock(counted("M", 1), sale("", 1), jammer)).toMatchObject({ ok: false });
  });

  it("asks no size of a sale the shop does not count", () => {
    const old = sale("", 1);
    expect(saleStock(old, sale("", 2), jammer)).toEqual({ ok: true, notes: sale("", 2).notes, lines: null });
  });

  it("keeps a counted sale editable after its size left the article", () => {
    expect(saleStock(counted("XL", 1), sale("XL", 2), jammer)).toMatchObject({ ok: true, lines: [line("XL", 2)] });
  });

  it("owns the shop mark: the browser can neither add nor remove it", () => {
    const dropped = saleStock(counted("M", 1), sale("M", 1), jammer);
    expect(dropped.ok && dropped.notes).toBe(counted("M", 1).notes);
    const added = saleStock(null, sale("Unique", 1, { storeStock: true }, "test-cap"), cap);
    expect(added.ok && added.notes).toBe(sale("Unique", 1, {}, "test-cap").notes);
  });

  it("changes nothing with no shop connected, except keeping an existing mark", () => {
    vi.stubEnv("STORE_API_URL", "");
    expect(saleStock(null, sale("", 1), jammer)).toEqual({ ok: true, notes: sale("", 1).notes, lines: null });
    expect(saleStock(counted("M", 1), sale("M", 5), jammer)).toEqual({ ok: true, notes: counted("M", 5).notes, lines: null });
  });
});
