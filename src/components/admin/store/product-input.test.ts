import { describe, it, expect } from "vitest";
import {
  afterStale,
  afterUnrecorded,
  fitWithin,
  joiningArticle,
  newColour,
  newDraft,
  photoProblem,
  toBody,
  toDraft,
  unlinkedCodes,
  type ArticleInfo,
  type Draft,
  type ShopProduct,
} from "./product-input";

const product: ShopProduct = {
  id: "prod_1",
  version: "v1",
  texts: { fr: { title: "TEST Maillot" }, ar: { title: "", description: "TEST" } },
  brand: "TEST",
  categories: ["men"],
  published: true,
  featured: false,
  is_new: true,
  no_member_discount: false,
  colours: [
    { name: { fr: "Noir" }, code: "test-black", price: 3000, photos: [], sizes: [{ size: "S" }, { size: "M" }] },
    { name: { fr: "Bleu" }, code: "test-blue", price: 3000, photos: [], sizes: [{ size: "M" }] },
  ],
  stock: [],
};

const article = (code: string, over: Partial<ArticleInfo> = {}): ArticleInfo => ({
  code,
  name: code,
  cost: 900,
  category: "swimsuit",
  sizes: ["S", "M"],
  inStore: true,
  active: true,
  stockQty: null,
  ...over,
});
const linked = [article("test-black"), article("test-blue", { sizes: ["M"] })];

const typed = (over: Partial<Draft["colours"][number]> = {}): Draft => {
  const draft = newDraft();
  draft.texts.fr.title = " TEST ";
  draft.colours = [{ ...newColour(), code: "test-cap", price: "900", cost: "400", sizes: [{ size: "Unique", stock: "3" }], ...over }];
  return draft;
};

describe("the product form as it is sent", () => {
  it("sends what was typed, Arabic digits included, with no colour name for a single article", () => {
    const built = toBody(typed({ price: "٩٠٠" }), []);
    expect(built).toEqual({
      body: {
        texts: { fr: { title: "TEST" } },
        brand: "",
        categories: [],
        published: true,
        featured: false,
        is_new: false,
        no_member_discount: false,
        had: [],
        colours: [{ name: null, code: "test-cap", price: 900, cost: 400, photos: [], sizes: [{ size: "Unique", stock: 3 }] }],
      },
    });
  });

  it("sends no cost that was not typed, and no count for a size the shop already has", () => {
    const built = toBody(toDraft(product), linked);
    if (!("body" in built)) throw new Error(built.error);
    expect(built.body.version).toBe("v1");
    expect(built.body.had).toEqual(["test-black", "test-blue"]);
    expect(built.body.colours[0]).toMatchObject({ cost: null, sizes: [{ size: "S" }, { size: "M" }] });
    expect(built.body.texts.ar).toEqual({ title: "", description: "TEST" });
    expect(built.body.texts.en).toBeUndefined();
  });

  it("asks for a cost on a new article, never making it 0", () => {
    expect(toBody(typed({ cost: null }), [])).toMatchObject({ error: "perr_cost_required" });
    expect(toBody(typed({ cost: "  " }), [])).toMatchObject({ error: "perr_cost_required" });
    const kept = toBody(typed({ cost: "" }), [article("test-cap")]);
    expect("body" in kept && kept.body.colours[0].cost).toBe(null);
    expect(toBody(typed({ cost: "abc" }), [])).toMatchObject({ error: "perr_cost" });
  });

  it("asks for a count per size when an old article joins the shop", () => {
    const old = [article("test-cap", { inStore: false, stockQty: 7 })];
    const sizes = [{ size: "S", stock: "2" }, { size: "M", stock: "" }];
    expect(toBody(typed({ sizes }), old)).toMatchObject({ error: "perr_count_required", values: { code: "test-cap" } });
    expect("body" in toBody(typed({ sizes }), [])).toBe(true);
  });

  it("names what is missing", () => {
    const noTitle = typed();
    noTitle.texts.fr.title = " ";
    expect(toBody(noTitle, [])).toMatchObject({ error: "perr_title" });
    expect(toBody({ ...typed(), colours: [] }, [])).toMatchObject({ error: "perr_no_colours" });
    expect(toBody(typed({ code: "-" }), [])).toMatchObject({ error: "perr_code" });
    expect(toBody(typed({ price: "0" }), [])).toMatchObject({ error: "perr_price" });
    expect(toBody(typed({ sizes: [] }), [])).toMatchObject({ error: "perr_sizes" });
    expect(toBody(typed({ sizes: [{ size: "S", stock: "x" }] }), [])).toMatchObject({ error: "perr_count" });
    const two = typed();
    two.colours.push({ ...two.colours[0], key: "other", code: "test-cap-2" });
    expect(toBody(two, [])).toMatchObject({ error: "perr_name" });
    two.colours.forEach((c) => (c.nameFr = "Noir"));
    two.colours[1].code = "test-cap";
    expect(toBody(two, [])).toMatchObject({ error: "perr_code_twice" });
  });
});

describe("after a save that did not go through", () => {
  const mine = () => {
    const draft = toDraft(product);
    draft.brand = "MINE";
    draft.colours = [draft.colours[0]];
    draft.colours[0].cost = "1000";
    return draft;
  };

  it("shows what the shop has now instead of the old form, and remembers the colours it had", () => {
    const fresh = { ...product, version: "v2", colours: [product.colours[0]] };
    const next = afterStale(mine(), fresh);
    expect(next).toMatchObject({ version: "v2", brand: "TEST" });
    expect(next.had.sort()).toEqual(["test-black", "test-blue"]);
  });

  it("keeps what was typed when the shop was left with no size", () => {
    const next = afterStale(mine(), { ...product, version: "v2", colours: [] });
    expect(next).toMatchObject({ version: "v2", brand: "MINE", shopSkus: [] });
    expect(next.colours.map((c) => c.code)).toEqual(["test-black"]);
    expect(next.had).toEqual(["test-black", "test-blue"]);
  });

  it("turns a new product the shop has but the ERP has not into an edit of it, keeping the costs", () => {
    const draft = typed({ cost: "400" });
    const saved: ShopProduct = {
      ...product,
      version: "v1",
      colours: [{ name: null, code: "test-cap", price: 900, photos: [], sizes: [{ size: "Unique" }] }],
    };
    const next = afterUnrecorded(draft, saved);
    expect(next).toMatchObject({ id: "prod_1", version: "v1", shopSkus: ["test-cap/Unique"] });
    expect(next.colours[0].cost).toBe("400");
  });
});

describe("the list's mark", () => {
  it("marks a colour with no article, one not in the shop, and one whose sizes differ", () => {
    expect(unlinkedCodes(product, linked)).toEqual([]);
    expect(unlinkedCodes(product, [linked[0]])).toEqual(["test-blue"]);
    expect(unlinkedCodes(product, [linked[0], article("test-blue", { inStore: false })])).toEqual(["test-blue"]);
    expect(unlinkedCodes(product, [article("test-black", { sizes: ["S"] }), linked[1]])).toEqual(["test-black"]);
  });
});

describe("photos", () => {
  it("takes JPG and PNG only, and names HEIC", () => {
    expect(photoProblem({ name: "a.jpg", type: "image/jpeg" })).toBeNull();
    expect(photoProblem({ name: "a.PNG", type: "image/png" })).toBeNull();
    expect(photoProblem({ name: "IMG_1.HEIC", type: "" })).toBe("perr_photo_heic");
    expect(photoProblem({ name: "x", type: "image/heif" })).toBe("perr_photo_heic");
    expect(photoProblem({ name: "a.gif", type: "image/gif" })).toBe("perr_photo_type");
  });

  it("makes a photo at most 1600 px on its long side, never bigger than it is", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

describe("an old article that joins the shop", () => {
  const old = article("test-black", { inStore: false });

  it("is named even when the shop already counts every size, and asks no count for them", () => {
    const draft = toDraft(product);
    expect(joiningArticle(draft.colours[0], [old])).toBe(old);
    expect(joiningArticle(draft.colours[0], [article("test-black")])).toBeNull();
    expect(toBody(draft, [old, article("test-blue")])).toHaveProperty("body");
  });
});
