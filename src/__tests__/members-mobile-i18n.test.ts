import { describe, expect, it } from "vitest";
import {
  SUPPORTED_LOCALES,
  TRANSLATIONS,
  translate,
} from "../../members-mobile/src/i18n/translations";
import { MEMBER_API_ERROR_CODES } from "../lib/member-contract";

const EASTERN_DIGITS = /[٠-٩۰-۹]/;
// Built at runtime: the root tsconfig targets ES2017, where TypeScript rejects \p{...} literals.
const EMOJI = new RegExp("\\p{Extended_Pictographic}", "u");

describe("members-mobile translations", () => {
  it("defines the same keys in fr, en and ar", () => {
    const frKeys = Object.keys(TRANSLATIONS.fr).sort();
    expect(Object.keys(TRANSLATIONS.en).sort()).toEqual(frKeys);
    expect(Object.keys(TRANSLATIONS.ar).sort()).toEqual(frKeys);
  });

  it("has no empty value, no Eastern Arabic or Persian digit and no emoji", () => {
    for (const locale of SUPPORTED_LOCALES) {
      for (const [key, value] of Object.entries(TRANSLATIONS[locale])) {
        expect(value.trim(), `${locale}:${key} is empty`).not.toBe("");
        expect(EASTERN_DIGITS.test(value), `${locale}:${key} has Eastern digits`).toBe(false);
        expect(EMOJI.test(value), `${locale}:${key} has an emoji`).toBe(false);
      }
    }
  });

  it("keeps the same placeholders in every language", () => {
    const placeholders = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();
    for (const key of Object.keys(TRANSLATIONS.fr)) {
      const expected = placeholders(TRANSLATIONS.fr[key]);
      expect(placeholders(TRANSLATIONS.en[key]), `en:${key}`).toEqual(expected);
      expect(placeholders(TRANSLATIONS.ar[key]), `ar:${key}`).toEqual(expected);
    }
  });

  it("has a message for every API error code and for network errors", () => {
    for (const code of [...MEMBER_API_ERROR_CODES, "NETWORK_ERROR"]) {
      for (const locale of SUPPORTED_LOCALES) {
        expect(TRANSLATIONS[locale][`errors.${code}`], `${locale}:errors.${code}`).toBeTruthy();
      }
    }
  });

  it("writes parameters with Western digits", () => {
    expect(translate("ar", "common.version", { version: "١.٢.٠" })).toBe("الإصدار 1.2.0");
  });
});
