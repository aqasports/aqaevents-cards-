import { describe, it, expect } from "vitest";
import { matchesSwimmer } from "./swimmer-search";
import { fillLabel, SWIMMERS_LABELS } from "./swimmers-labels";

const swimmer = {
  fullName: "Test Swimmer",
  swimId: "SWM-ABC123",
  phone: "0550 00 00 01",
  groupNames: "Mar 18:00 + Jeu 18:00",
  card: { cardCode: "SWM-000009" },
};

describe("swimmer search", () => {
  it("finds a swimmer by name, phone, ID, card or group", () => {
    for (const term of ["", "  ", "swimmer", "0550000001", "055000", "0550 00 00", "abc123", "000009", "jeu 18"]) {
      expect([term, matchesSwimmer(swimmer, term)]).toEqual([term, true]);
    }
    for (const term of ["nobody", "0551", "-"]) {
      expect([term, matchesSwimmer({ ...swimmer, swimId: "SWMABC", card: null }, term)]).toEqual([term, false]);
    }
  });

  it("does not fail on a swimmer without phone, card or group", () => {
    expect(matchesSwimmer({ fullName: "A", swimId: "B", phone: null, group: null, card: null }, "055")).toBe(false);
  });
});

describe("swimmers labels", () => {
  it("has the same texts and the same values in the three languages", () => {
    const places = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(SWIMMERS_LABELS.en) as Array<keyof typeof SWIMMERS_LABELS.en>) {
      for (const texts of [SWIMMERS_LABELS.fr, SWIMMERS_LABELS.ar]) {
        expect([key, places(texts[key])]).toEqual([key, places(SWIMMERS_LABELS.en[key])]);
        expect(texts[key].trim()).not.toBe("");
        expect(texts[key]).not.toMatch(/[٠-٩۰-۹]|\p{Extended_Pictographic}/u);
      }
    }
  });

  it("fills the values", () => {
    expect(fillLabel("{n} of {total}", { n: 2, total: 0 })).toBe("2 of 0");
  });
});
