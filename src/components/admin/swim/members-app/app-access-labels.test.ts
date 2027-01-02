import { describe, expect, it } from "vitest";
import { APP_ACCESS_LABELS, fill } from "./app-access-labels";

describe("app access labels", () => {
  it("has the same texts and holes in the three languages, with digits 0-9 and no emoji", () => {
    const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const texts of Object.values(APP_ACCESS_LABELS)) {
      for (const [key, text] of Object.entries(texts)) {
        expect(text.trim(), key).not.toBe("");
        expect(holes(text), key).toEqual(holes(APP_ACCESS_LABELS.en[key as keyof typeof texts]));
        expect(text, key).not.toMatch(/[٠-٩۰-۹]|\p{Extended_Pictographic}/u);
      }
    }
    expect(fill("{n} of {total}", { n: 0, total: 9 })).toBe("0 of 9");
  });
});
