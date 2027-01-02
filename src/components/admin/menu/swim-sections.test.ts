import { describe, it, expect } from "vitest";
import { SWIM_SECTIONS, swimScreenAt, swimScreenCount, swimSectionOf } from "./swim-sections";
import { MENU_LABELS } from "./menu-labels";

const OLD_TABS = [
  "confirmed", "leads", "formations", "groups", "calendar", "cards", "sectors", "calls", "payments", "backups",
  "equipment", "pool", "apnea", "kids", "finance", "appRequests", "appNews", "appChat",
];

describe("AQA Swim sections", () => {
  it("opens every old tab address on its own screen", () => {
    for (const tab of OLD_TABS) expect(swimScreenAt("/admin/swim", tab)?.key).toBe(tab);
    const screens = SWIM_SECTIONS.flatMap((section) => section.screens.map((screen) => screen.key)).sort();
    expect(screens).toEqual([...OLD_TABS, "coaching", "appCoaches", "appMembers", "appSettings"].sort());
  });

  it("finds its own screen from every address it links to", () => {
    for (const { screens } of SWIM_SECTIONS) {
      for (const screen of screens) {
        const url = new URL(screen.href, "http://localhost");
        expect(swimScreenAt(url.pathname, url.searchParams.get("tab"))).toEqual(screen);
      }
    }
  });

  it("knows the swimmer pages, unknown tabs and the pages outside AQA Swim", () => {
    expect(swimScreenAt("/admin/swim", null)?.key).toBe("confirmed");
    expect(swimScreenAt("/admin/swim", "nothing")?.key).toBe("confirmed");
    expect(swimScreenAt("/admin/swim/members/SWM-000000", null)?.key).toBe("confirmed");
    expect(swimScreenAt("/admin/swimming", null)).toBeNull();
    expect(swimSectionOf(null)).toBeNull();
    expect(swimSectionOf(swimScreenAt("/admin/swim/pool", null))?.key).toBe("money");
  });

  it("splits the pending registrations without counting one twice", () => {
    const counts = { swim: 163, swimFormations: 40, appRequests: 2 };
    expect(swimScreenCount("leads", counts)).toBe(123);
    expect(swimScreenCount("formations", counts)).toBe(40);
    expect(swimScreenCount("appRequests", counts)).toBe(2);
    expect(swimScreenCount("payments", counts)).toBe(0);
  });
});

describe("menu labels", () => {
  it("has every text in the three languages, with digits 0-9 and no emoji", () => {
    const keys = Object.keys(MENU_LABELS.en).sort();
    for (const texts of Object.values(MENU_LABELS)) {
      expect(Object.keys(texts).sort()).toEqual(keys);
      expect(texts.paletteSwimmer).toContain("{q}");
      for (const text of Object.values(texts)) {
        expect(text.trim()).not.toBe("");
        expect(text).not.toMatch(/[٠-٩۰-۹]|\p{Extended_Pictographic}/u);
      }
    }
  });
});
