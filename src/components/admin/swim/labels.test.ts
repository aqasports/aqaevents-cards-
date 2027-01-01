import { describe, it, expect } from "vitest";
import { LEADS_LABELS } from "./leads/leads-labels";
import { PROFILE_LABELS } from "./members/profile-labels";

describe.each([
  ["waitlist", LEADS_LABELS],
  ["swimmer page", PROFILE_LABELS],
])("%s labels", (_name, labels) => {
  const slots = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

  it("have the same texts with the same values in the 3 languages", () => {
    for (const locale of ["fr", "ar"] as const) {
      expect(Object.keys(labels[locale]).sort()).toEqual(Object.keys(labels.en).sort());
      for (const [key, text] of Object.entries(labels.en))
        expect([key, slots((labels[locale] as Record<string, string>)[key])]).toEqual([key, slots(text)]);
    }
  });
});
