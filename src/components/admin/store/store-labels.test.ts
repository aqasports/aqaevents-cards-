import { describe, it, expect } from "vitest";
import { productError, STORE_LABELS, storeError, storeLabel } from "./store-labels";

const { en, fr, ar } = STORE_LABELS;
const keys = Object.keys(en).sort();
const REFUSALS = ["not_allowed", "out_of_stock", "no_discount_rate", "nothing_to_discount", "fee_required", "not_found"];

describe("store screen texts", () => {
  it("has the same keys in the three languages, none empty", () => {
    expect(Object.keys(fr).sort()).toEqual(keys);
    expect(Object.keys(ar).sort()).toEqual(keys);
    for (const texts of [en, fr, ar]) {
      for (const text of Object.values(texts)) expect(text.trim()).not.toBe("");
    }
  });

  it("asks for the same values in each language", () => {
    const values = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const key of keys as Array<keyof typeof en>) {
      expect([key, values(fr[key])]).toEqual([key, values(en[key])]);
      expect([key, values(ar[key])]).toEqual([key, values(en[key])]);
    }
  });

  it("uses digits 0-9 only and no emoji", () => {
    const all = [en, fr, ar].flatMap((texts) => Object.values(texts)).join(" ");
    expect(all).not.toMatch(/[٠-٩۰-۹]/);
    expect(all).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("never gives a dialog's close button the name of an action", () => {
    for (const texts of [en, fr, ar]) {
      const actions = Object.entries(texts).filter(([key]) => /^(act_|confirm(Record|Remove))/.test(key));
      for (const [, action] of actions) {
        expect([texts.back, texts.close]).not.toContain(action);
      }
    }
  });

  it("fills the values", () => {
    expect(storeLabel("en", "orderNumber", { n: 12 })).toBe("Order #12");
  });

  it("says each store refusal in plain words, in each language", () => {
    for (const lang of ["en", "fr", "ar"] as const) {
      for (const code of REFUSALS) {
        const text = storeError(lang, code);
        expect(text).not.toContain(code);
        expect(text).not.toContain(storeLabel(lang, "err_other"));
      }
    }
  });

  it("says each refusal of a product save in plain words, in each language", () => {
    const codes = ["code_taken", "size_in_open_order", "no_colours", "not_allowed", "not_found", "cost_required",
      "erp_failed", "unknown_sku", "photo_type", "photo_too_big"];
    for (const lang of ["en", "fr", "ar"] as const) {
      for (const code of codes) {
        expect(productError(lang, code)).toBe((STORE_LABELS[lang] as Record<string, string>)[`serr_${code}`]);
      }
      expect(productError(lang, "store unavailable")).toBe(STORE_LABELS[lang].serr_unavailable);
      expect(productError(lang, "store not connected")).toBe(STORE_LABELS[lang].notConnected);
    }
  });

  it("shows any other message from the store with a general failure", () => {
    expect(storeError("fr", "Invalid request: fee")).toBe(`${fr.err_other} (Invalid request: fee)`);
    expect(storeError("en", "store unavailable")).toBe(en.err_unavailable);
    expect(storeError("en", "store not connected")).toBe(en.notConnected);
  });
});
