/**
 * The online product form: what is typed, what is sent, and what a failed save leaves on screen.
 * Safe for browser code. No emojis, Western Arabic numerals only.
 */

import { trimSlugEdges, type EquipmentCategory, type StockLevel } from "@/lib/swim-equipment-utils";
import { parseDinars } from "./order-input";
import type { StoreKey } from "./store-labels";

/** The shop menu, as the store has it. */
export const SHOP_CATEGORIES = ["men", "women", "kids", "equipment", "packs", "aqa"] as const;
export const LANGS = ["fr", "ar", "en"] as const;
type Lang = (typeof LANGS)[number];

export interface Texts {
  title: string;
  subtitle?: string;
  description?: string;
}

export interface ShopColour {
  /** Null: the article has no colour. */
  name: { fr: string; ar?: string; en?: string } | null;
  code: string;
  price: number;
  photos: string[];
  sizes: Array<{ size: string }>;
}

/** A product as the store answers it. No colour: the form cannot say it, or it has no size left. */
export interface ShopProduct {
  id: string;
  version: string;
  texts: { fr: Texts; ar?: Texts; en?: Texts };
  brand: string;
  categories: string[];
  published: boolean;
  featured: boolean;
  is_new: boolean;
  no_member_discount: boolean;
  colours: ShopColour[];
  stock: StockLevel[];
}

/** What the screen needs of an ERP article. */
export interface ArticleInfo {
  code: string;
  name: string;
  cost: number;
  category: EquipmentCategory;
  sizes: string[];
  inStore: boolean;
  active: boolean;
  stockQty: number | null;
}

export interface DraftColour {
  key: string;
  /** In the shop already: its code cannot change. */
  saved: boolean;
  code: string;
  nameFr: string;
  nameAr: string;
  nameEn: string;
  price: string;
  /** Null: not touched, the article's own stays. */
  cost: string | null;
  category: EquipmentCategory | null;
  photos: string[];
  /** `stock`: the count typed for a size the shop does not have yet. */
  sizes: Array<{ size: string; stock: string }>;
}

export interface Draft {
  id: string | null;
  version?: string;
  /** Whether the shop's product has colour names; null while it is free to choose. */
  named: boolean | null;
  /** Every colour code the product had: one that is gone after the save leaves the shop. */
  had: string[];
  shopSkus: string[];
  texts: Record<Lang, Required<Texts>>;
  brand: string;
  categories: string[];
  published: boolean;
  featured: boolean;
  is_new: boolean;
  no_member_discount: boolean;
  colours: DraftColour[];
}

const noTexts = (texts?: Texts) => ({
  title: texts?.title ?? "",
  subtitle: texts?.subtitle ?? "",
  description: texts?.description ?? "",
});

let colourCount = 0;
export const newColour = (): DraftColour => ({
  key: `new-${++colourCount}`,
  saved: false,
  code: "",
  nameFr: "",
  nameAr: "",
  nameEn: "",
  price: "",
  cost: null,
  category: null,
  photos: [],
  sizes: [],
});

export const newDraft = (): Draft => ({
  id: null,
  named: null,
  had: [],
  shopSkus: [],
  texts: { fr: noTexts(), ar: noTexts(), en: noTexts() },
  brand: "",
  categories: [],
  published: true,
  featured: false,
  is_new: false,
  no_member_discount: false,
  colours: [newColour()],
});

export function toDraft(product: ShopProduct): Draft {
  const { id, version, texts, brand, categories, published, featured, is_new, no_member_discount, colours } = product;
  return {
    id,
    version,
    named: colours.length ? Boolean(colours[0].name) : null,
    had: colours.map((c) => c.code),
    shopSkus: colours.flatMap((c) => c.sizes.map(({ size }) => `${c.code}/${size}`)),
    texts: { fr: noTexts(texts.fr), ar: noTexts(texts.ar), en: noTexts(texts.en) },
    brand,
    categories: [...categories],
    published,
    featured,
    is_new,
    no_member_discount,
    colours: colours.map((c) => ({
      key: c.code,
      saved: true,
      code: c.code,
      nameFr: c.name?.fr ?? "",
      nameAr: c.name?.ar ?? "",
      nameEn: c.name?.en ?? "",
      price: c.price ? String(c.price) : "",
      cost: null,
      category: null,
      photos: [...c.photos],
      sizes: c.sizes.map(({ size }) => ({ size, stock: "" })),
    })),
  };
}

/** The article an old ERP item becomes part of the shop with: its single number stops counting. */
export function joiningArticle(draft: Draft, colour: DraftColour, articles: ArticleInfo[]): ArticleInfo | null {
  const code = trimSlugEdges(colour.code);
  const article = articles.find((a) => a.code === code);
  if (!article || article.inStore) return null;
  return colour.sizes.some(({ size }) => !draft.shopSkus.includes(`${code}/${size}`)) ? article : null;
}

export interface ProductBody {
  texts: { fr: Texts; ar?: Texts; en?: Texts };
  brand: string;
  categories: string[];
  published: boolean;
  featured: boolean;
  is_new: boolean;
  no_member_discount: boolean;
  version?: string;
  had: string[];
  colours: Array<
    Omit<ShopColour, "sizes"> & {
      cost: number | null;
      category?: EquipmentCategory;
      sizes: Array<{ size: string; stock?: number }>;
    }
  >;
}

export type Built = { body: ProductBody } | { error: StoreKey; values?: Record<string, string> };

const said = (texts: Required<Texts>): Texts => ({
  title: texts.title.trim(),
  ...(texts.subtitle.trim() && { subtitle: texts.subtitle.trim() }),
  ...(texts.description.trim() && { description: texts.description.trim() }),
});

/** The request of a save, or the first thing that is missing. */
export function toBody(draft: Draft, articles: ArticleInfo[]): Built {
  const [fr, ar, en] = LANGS.map((lang) => said(draft.texts[lang]));
  if (!fr.title) return { error: "perr_title" };
  if (!draft.colours.length) return { error: "perr_no_colours" };

  const colours: ProductBody["colours"] = [];
  for (const colour of draft.colours) {
    const code = trimSlugEdges(colour.code);
    const values = { code };
    if (!code || code.length > 60) return { error: "perr_code" };
    if (colours.some((c) => c.code === code)) return { error: "perr_code_twice", values };
    const name = colour.nameFr.trim();
    if (!name && (draft.named || draft.colours.length > 1)) return { error: "perr_name", values };
    const price = parseDinars(colour.price);
    if (!price) return { error: "perr_price", values };

    const typedCost = colour.cost?.trim() ?? "";
    const cost = typedCost ? parseDinars(typedCost) : null;
    if (typedCost && cost === null) return { error: "perr_cost", values };
    if (cost === null && !articles.some((a) => a.code === code)) return { error: "perr_cost_required", values };

    if (!colour.sizes.length) return { error: "perr_sizes", values };
    const joining = joiningArticle(draft, colour, articles);
    const sizes: ProductBody["colours"][number]["sizes"] = [];
    for (const { size, stock } of colour.sizes) {
      if (draft.shopSkus.includes(`${code}/${size}`)) {
        sizes.push({ size });
        continue;
      }
      if (!stock.trim()) {
        if (joining) return { error: "perr_count_required", values };
        sizes.push({ size });
        continue;
      }
      const count = parseDinars(stock);
      if (count === null || count > 1_000_000) return { error: "perr_count", values };
      sizes.push({ size, stock: count });
    }

    colours.push({
      name: name
        ? {
            fr: name,
            ...(colour.nameAr.trim() && { ar: colour.nameAr.trim() }),
            ...(colour.nameEn.trim() && { en: colour.nameEn.trim() }),
          }
        : null,
      code,
      price,
      cost,
      ...(colour.category && { category: colour.category }),
      photos: colour.photos,
      sizes,
    });
  }

  const { brand, categories, published, featured, is_new, no_member_discount, version, had } = draft;
  const some = (texts: Texts) => Boolean(texts.title || texts.subtitle || texts.description);
  return {
    body: {
      texts: { fr, ...(some(ar) && { ar }), ...(some(en) && { en }) },
      brand: brand.trim(),
      categories,
      published,
      featured,
      is_new,
      no_member_discount,
      ...(version && { version }),
      had,
      colours,
    },
  };
}

/**
 * The product changed since the form was read: the form is replaced by what the shop has now.
 * Except when it has no size left (a save stopped halfway): then what was typed is kept, to send again.
 */
export function afterStale(typed: Draft, fresh: ShopProduct): Draft {
  if (!fresh.colours.length) return { ...typed, version: fresh.version, shopSkus: [] };
  const next = toDraft(fresh);
  return { ...next, had: Array.from(new Set([...typed.had, ...next.had])) };
}

/** The shop saved it but the ERP did not: the same save again, now as an edit of that product. */
export function afterUnrecorded(typed: Draft, saved: ShopProduct): Draft {
  const next = afterStale(typed, saved);
  return {
    ...next,
    id: saved.id,
    colours: next.colours.map((colour) => {
      const was = typed.colours.find((c) => trimSlugEdges(c.code) === colour.code);
      return was ? { ...colour, cost: was.cost, category: was.category } : colour;
    }),
  };
}

/** Colours the ERP does not follow: no article, not marked as in the shop, or other sizes. */
export function unlinkedCodes(product: ShopProduct, articles: ArticleInfo[]): string[] {
  return product.colours
    .filter(({ code, sizes }) => {
      const article = articles.find((a) => a.code === code);
      return (
        !article?.inStore ||
        article.sizes.length !== sizes.length ||
        sizes.some(({ size }) => !article.sizes.includes(size))
      );
    })
    .map(({ code }) => code);
}

export function photoProblem(file: { name: string; type: string }): "perr_photo_heic" | "perr_photo_type" | null {
  if (/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name)) return "perr_photo_heic";
  return file.type === "image/jpeg" || file.type === "image/png" ? null : "perr_photo_type";
}

export function fitWithin(width: number, height: number, max = 1600) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}
