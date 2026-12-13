/**
 * Saving an online product: the shop holds the product, the ERP keeps one swim-shop article per
 * colour (article code = shop colour code), which carries the cost and takes the sales.
 * Order of a save: a missing article is made (off, not in the shop), then the shop saves, and only
 * then are the articles written from the shop's answer. A refused save changes no existing article.
 * Server code only. No emojis, Western Arabic numerals only.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { SHOP_CATEGORIES, type ArticleInfo, type ShopProduct } from "@/components/admin/store/product-input";
import { requireSuperAdminSession } from "@/lib/api-auth";
import { logAdminAction } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { getClientIp } from "@/lib/rate-limit";
import {
  STORE_ID,
  STORE_SLOW_TIMEOUT_MS,
  storeConfigured,
  storeFailure,
  storeFetch,
  storeNotConnected,
  StoreRefused,
  StoreUnavailable,
} from "@/lib/store-api";
import {
  EQUIPMENT_CATEGORIES,
  formatArticleDescription,
  inferArticleCategory,
  parseArticleDescription,
  type EquipmentCategory,
} from "@/lib/swim-equipment-utils";
import { ARTICLE_CODE_REGEX, MAX_UNIT_PRICE_DA } from "@/lib/swim-equipment-validation";

const word = z.string().trim();
const code = z.string().max(60).regex(ARTICLE_CODE_REGEX);
const texts = (title: z.ZodString) =>
  z.object({ title, subtitle: word.optional(), description: word.optional() });

/** Two values that are the same but for their capitals. */
const twice = (values: Array<string | undefined>) => {
  const given = values.flatMap((value) => (value ? [value.toLowerCase()] : []));
  return new Set(given).size < given.length;
};

const Colour = z.object({
  name: z.object({ fr: word.min(1), ar: word.optional(), en: word.optional() }).nullable(),
  code,
  price: z.number().int().positive().max(MAX_UNIT_PRICE_DA),
  /** Null: nothing was typed. */
  cost: z.number().int().min(0).max(MAX_UNIT_PRICE_DA).nullable(),
  category: z.enum(EQUIPMENT_CATEGORIES as [EquipmentCategory, ...EquipmentCategory[]]).optional(),
  photos: z.array(z.string().url().regex(/^https?:/)).max(100),
  sizes: z
    .array(z.object({ size: word.regex(/^[^/]+$/), stock: z.number().int().min(0).max(1_000_000).optional() }))
    .min(1)
    .max(100),
});

/** The store's product form, plus each colour's cost and ERP category. The store checks it again. */
export const ProductInput = z
  .object({
    texts: z.object({ fr: texts(word.min(1)), ar: texts(word).optional(), en: texts(word).optional() }),
    brand: word.max(100),
    categories: z.array(z.enum(SHOP_CATEGORIES)),
    published: z.boolean(),
    featured: z.boolean(),
    is_new: z.boolean(),
    no_member_discount: z.boolean(),
    colours: z.array(Colour).min(1).max(50),
    version: z.string().optional(),
    had: z.array(code).max(200).default([]),
  })
  // The shop's own rules, here too: or a refused form would leave articles behind.
  .superRefine(({ colours }, context) => {
    const refuse = (message: string) => context.addIssue({ code: "custom", path: ["colours"], message });
    if (colours.length > 1 && colours.some((c) => !c.name)) refuse("only one entry can be without a colour");
    if (twice(colours.map((c) => c.code))) refuse("two colours have the same code");
    if ((["fr", "ar", "en"] as const).some((lang) => twice(colours.map((c) => c.name?.[lang])))) {
      refuse("two colours have the same name");
    }
    if (colours.some((c) => twice(c.sizes.map(({ size }) => size)))) refuse("a size is there twice");
  });
export type ProductInput = z.infer<typeof ProductInput>;

/** A new article was given no cost: 0 is never made up. */
export class CostRequired extends Error {}

/** The swim shop's own limit for a name. */
const articleName = (title: string, colour?: string) => (colour ? `${title} - ${colour}` : title).slice(0, 100);

export async function erpArticles(): Promise<ArticleInfo[]> {
  const rows = await prisma.swimEquipmentArticle.findMany({
    select: { code: true, name: true, description: true, defaultCostPrice: true, active: true },
  });
  return rows.map((row) => {
    const { meta } = parseArticleDescription(row.description, row.code);
    return {
      code: row.code,
      name: row.name,
      cost: row.defaultCostPrice,
      category: meta.category!,
      sizes: meta.sizes ?? [],
      inStore: meta.inStore === true,
      active: row.active,
      stockQty: meta.stockQty ?? null,
    };
  });
}

/** Writes the articles from what the shop now has. */
async function writeArticles(product: ShopProduct, input: ProductInput) {
  if (!product.colours.length) throw new Error("the shop answered no colour");
  const inShop = product.colours.map((c) => c.code);
  const rows = await prisma.swimEquipmentArticle.findMany({
    where: { code: { in: [...inShop, ...input.had] } },
    select: { code: true, description: true },
  });

  for (const colour of product.colours) {
    const typed = input.colours.find((c) => c.code === colour.code);
    const { meta, cleanDescription } = parseArticleDescription(
      rows.find((r) => r.code === colour.code)?.description,
      colour.code
    );
    // Fails when the article is gone: saving again makes it.
    await prisma.swimEquipmentArticle.update({
      where: { code: colour.code },
      data: {
        name: articleName(product.texts.fr.title, colour.name?.fr),
        defaultSellPrice: colour.price,
        ...(typed && typed.cost !== null && { defaultCostPrice: typed.cost }),
        // The pool cannot sell an article that is off: joining the shop switches it on.
        ...(!meta.inStore && { active: true }),
        description: formatArticleDescription(
          {
            ...meta,
            category: typed?.category ?? meta.category,
            sizes: colour.sizes.map(({ size }) => size),
            inStore: true,
          },
          cleanDescription
        ),
      },
    });
  }

  // A colour that was removed leaves the shop: the ERP counts it itself again.
  for (const row of rows.filter((r) => !inShop.includes(r.code))) {
    const { meta, cleanDescription } = parseArticleDescription(row.description, row.code);
    if (!meta.inStore) continue;
    await prisma.swimEquipmentArticle.update({
      where: { code: row.code },
      data: { description: formatArticleDescription({ ...meta, inStore: false }, cleanDescription) },
    });
  }
}

/** `recorded: false`: the shop has it, the ERP does not yet. The same save again repairs that. */
export async function saveStoreProduct(
  input: ProductInput,
  id?: string
): Promise<{ product: ShopProduct; recorded: boolean }> {
  const found = await prisma.swimEquipmentArticle.findMany({
    where: { code: { in: input.colours.map((c) => c.code) } },
    select: { code: true },
  });
  const missing = input.colours.filter((c) => !found.some((article) => article.code === c.code));
  if (missing.some((c) => c.cost === null)) throw new CostRequired();

  for (const colour of missing) {
    await prisma.swimEquipmentArticle.create({
      data: {
        code: colour.code,
        name: articleName(input.texts.fr.title, colour.name?.fr),
        defaultSellPrice: colour.price,
        defaultCostPrice: colour.cost!,
        // Off until the shop has it, so a refused save leaves nothing on sale at the pool.
        active: false,
        description: formatArticleDescription({
          category: colour.category ?? inferArticleCategory(colour.code),
          sizes: colour.sizes.map(({ size }) => size),
        }),
      },
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { had, colours, ...form } = input;
  const { product } = await storeFetch<{ product: ShopProduct }>(
    id ? `/admin/aqa/products/${id}` : "/admin/aqa/products",
    {
      method: "POST",
      // The store refuses a key it does not know.
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      body: JSON.stringify({ ...form, colours: colours.map(({ cost, category, ...colour }) => colour) }),
      signal: AbortSignal.timeout(STORE_SLOW_TIMEOUT_MS),
    }
  );

  try {
    await writeArticles(product, input);
    return { product, recorded: true };
  } catch (err: unknown) {
    logger.error(`Store product ${product.id} not written in the ERP:`, err);
    return { product, recorded: false };
  }
}

/** The create and edit routes. `id` is absent for a create. */
export async function productSaveRoute(request: NextRequest, id?: string) {
  const { session, error } = await requireSuperAdminSession();
  if (error || !session) return error!;
  if (!storeConfigured()) return storeNotConnected();
  if (id !== undefined && !STORE_ID.test(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const parsed = ProductInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json({ error: `Invalid request: ${issue.path.join(".")} ${issue.message}` }, { status: 400 });
  }

  let saved: Awaited<ReturnType<typeof saveStoreProduct>>;
  try {
    saved = await saveStoreProduct(parsed.data, id);
  } catch (err: unknown) {
    if (err instanceof CostRequired) return NextResponse.json({ error: "cost_required" }, { status: 400 });
    if (err instanceof StoreRefused || err instanceof StoreUnavailable) return storeFailure(err, "POST store product");
    logger.error("POST store product error:", err);
    return NextResponse.json({ error: "erp_failed" }, { status: 500 });
  }

  await logAdminAction(
    session.user.id,
    id ? "STORE_PRODUCT_UPDATE" : "STORE_PRODUCT_CREATE",
    saved.product.id,
    JSON.stringify({
      colours: parsed.data.colours.map(({ code, price, cost }) => ({ code, price, cost })),
      recorded: saved.recorded,
    }),
    getClientIp(request)
  );
  return NextResponse.json(saved);
}
