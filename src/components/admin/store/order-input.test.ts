import { describe, it, expect } from "vitest";
import { dayInput, moneyAt, parseDinars, phoneLinks } from "./order-input";

describe("phoneLinks", () => {
  it("builds the call and WhatsApp links of an Algerian mobile however it was typed", () => {
    for (const typed of [
      "0550123456",
      "05 50 12 34 56",
      "+213 550 12 34 56",
      "00213550123456",
      "213550123456",
      "+213 (0) 550-12-34-56",
      "٠٥٥٠١٢٣٤٥٦",
    ]) {
      expect(phoneLinks(typed).whatsapp).toBe("https://wa.me/213550123456");
      expect(phoneLinks(typed).tel).toMatch(/^tel:\+?\d+$/);
    }
    expect(phoneLinks("0550 12 34 56").tel).toBe("tel:0550123456");
  });

  it("offers a call but no WhatsApp for a number that is not a mobile", () => {
    expect(phoneLinks("021 23 45 67")).toEqual({ tel: "tel:021234567", whatsapp: null });
    expect(phoneLinks("055012345")).toEqual({ tel: "tel:055012345", whatsapp: null });
  });

  it("offers nothing when there is no number to read", () => {
    for (const typed of ["", "abc", "12", "0550123456 / 0660123456"]) {
      expect(phoneLinks(typed)).toEqual({ tel: null, whatsapp: null });
    }
  });
});

describe("parseDinars", () => {
  it("reads whole dinars as typed, in either digits", () => {
    expect(parseDinars("10000")).toBe(10000);
    expect(parseDinars(" 10 000 ")).toBe(10000);
    expect(parseDinars("0")).toBe(0);
    expect(parseDinars("١٠٠")).toBe(100);
  });

  it("guesses nothing", () => {
    for (const typed of ["", " ", "-5", "10.000", "10,5", "1e3", "abc", "3000000000"]) {
      expect(parseDinars(typed)).toBeNull();
    }
  });
});

describe("the money date", () => {
  it("is the day staff picked, at noon in Algeria", () => {
    expect(moneyAt("2026-12-01")).toBe("2026-12-01T12:00:00+01:00");
    expect(new Date(moneyAt("2026-12-01")).toISOString()).toBe("2026-12-01T11:00:00.000Z");
  });

  it("preselects today by the browser's own calendar", () => {
    expect(dayInput(new Date(2026, 0, 5, 0, 30))).toBe("2026-01-05");
  });
});
