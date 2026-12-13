/**
 * The delivery prices and shop settings forms: what is typed and what is sent.
 * Safe for browser code. No emojis, Western Arabic numerals only.
 */

import { parseDinars, plainDigits } from "./order-input";
import type { StoreKey } from "./store-labels";

export interface Rate {
  wilaya_code: number;
  wilaya_name: string;
  home_price: number | null;
  desk_price: number | null;
  active: boolean;
}

/** One wilaya as typed. An empty price: the shop does not deliver that way there. */
export interface RateDraft {
  code: string;
  name: string;
  home: string;
  desk: string;
  active: boolean;
  isNew?: boolean;
}

export const toRateDraft = (rate: Rate): RateDraft => ({
  code: String(rate.wilaya_code),
  name: rate.wilaya_name,
  home: String(rate.home_price ?? ""),
  desk: String(rate.desk_price ?? ""),
  active: rate.active,
});

type Problem = { error: StoreKey; values?: Record<string, string | number> };

/** The new wilayas and the changed ones only. */
export function ratesToSend(rows: RateDraft[], saved: Rate[]): { rates: Rate[] } | Problem {
  const rates: Rate[] = [];
  const codes = new Set<number>(saved.map((rate) => rate.wilaya_code));
  for (const row of rows) {
    const code = parseDinars(row.code);
    if (code === null || code < 1 || code > 99) return { error: "dErr_number" };
    const name = row.name.trim();
    if (!name) return { error: "dErr_name" };
    if (row.isNew && codes.has(code)) return { error: "dErr_twice", values: { n: code } };
    codes.add(code);

    const prices = [row.home, row.desk].map((text) => (text.trim() ? parseDinars(text) : null));
    if (prices.some((price, i) => price === null && [row.home, row.desk][i].trim())) {
      return { error: "dErr_price", values: { name } };
    }
    const [home_price, desk_price] = prices;
    const before = saved.find((rate) => rate.wilaya_code === code);
    if (
      before &&
      before.home_price === home_price &&
      before.desk_price === desk_price &&
      before.active === row.active
    ) {
      continue;
    }
    rates.push({ wilaya_code: code, wilaya_name: name, home_price, desk_price, active: row.active });
  }
  return { rates };
}

/** The settings written in French, Arabic and English: `announcement_fr` and so on. */
export const TEXT_SETTINGS = ["announcement", "hero_title", "hero_text", "returns", "seller"] as const;

export interface ShopSettings {
  settings: Record<string, string>;
  featured_product_ids: string[];
}

const DIGIT_SETTINGS = ["whatsapp", "pixel_id", "member_discount_percent"];

/** The changed keys only, so a saved form leaves the rest as it is. An emptied key is cleared. */
export function settingsToSend(saved: ShopSettings, typed: Record<string, string>, featured: string[]) {
  const settings: Record<string, string> = {};
  for (const [key, value] of Object.entries(typed)) {
    const text = DIGIT_SETTINGS.includes(key) ? plainDigits(value).trim() : value.trim();
    if (text !== (saved.settings[key] ?? "")) settings[key] = text;
  }
  const before = saved.featured_product_ids;
  const moved = featured.length !== before.length || featured.some((id) => !before.includes(id));
  return {
    ...(Object.keys(settings).length > 0 && { settings }),
    ...(moved && { featured_product_ids: featured }),
  };
}
