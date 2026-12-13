import { describe, it, expect } from "vitest";
import { ratesToSend, settingsToSend, toRateDraft, type Rate } from "./settings-input";

const alger: Rate = { wilaya_code: 16, wilaya_name: "Alger", home_price: 500, desk_price: null, active: true };
const oran: Rate = { wilaya_code: 31, wilaya_name: "Oran", home_price: 700, desk_price: 400, active: true };
const fresh = { code: "9", name: " Blida ", home: "٦٠٠", desk: "", active: true, isNew: true };
const drafts = () => [alger, oran].map(toRateDraft);

describe("delivery prices to save", () => {
  it("sends nothing when nothing changed, and never an empty price as 0", () => {
    expect(drafts()[0]).toMatchObject({ home: "500", desk: "" });
    expect(ratesToSend(drafts(), [alger, oran])).toEqual({ rates: [] });
  });

  it("sends the changed and the new rows only, 0 as a real price", () => {
    const [a, o] = drafts();
    expect(ratesToSend([{ ...a, desk: "0" }, o, fresh], [alger, oran])).toEqual({
      rates: [
        { ...alger, desk_price: 0 },
        { wilaya_code: 9, wilaya_name: "Blida", home_price: 600, desk_price: null, active: true },
      ],
    });
  });

  it("names what cannot be sent", () => {
    const bad = (row: object) => ratesToSend([...drafts(), { ...fresh, ...row }], [alger, oran]);
    expect(bad({ code: "100" })).toEqual({ error: "dErr_number" });
    expect(bad({ code: "" })).toEqual({ error: "dErr_number" });
    expect(bad({ name: " " })).toEqual({ error: "dErr_name" });
    expect(bad({ code: "16" })).toEqual({ error: "dErr_twice", values: { n: 16 } });
    expect(bad({ home: "12.5" })).toEqual({ error: "dErr_price", values: { name: "Blida" } });
  });
});

describe("settings to save", () => {
  const saved = { settings: { whatsapp: "213550000000", announcement_fr: "Promo" }, featured_product_ids: ["a", "b"] };

  it("sends nothing when nothing changed, whatever the order of the ticks", () => {
    expect(settingsToSend(saved, { ...saved.settings, seller_fr: "  " }, ["b", "a"])).toEqual({});
  });

  it("sends the changed keys only, an emptied one as empty", () => {
    expect(
      settingsToSend(saved, { ...saved.settings, announcement_fr: "", member_discount_percent: "١٠" }, ["a", "b"])
    ).toEqual({ settings: { announcement_fr: "", member_discount_percent: "10" } });
    expect(settingsToSend(saved, saved.settings, ["a"])).toEqual({ featured_product_ids: ["a"] });
  });
});
