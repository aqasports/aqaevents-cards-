import { describe, it, expect } from "vitest";
import { noteFormSummary, noteText, withNoteText } from "./swim-note-tags";
import { keepSystemTags } from "./swim-billing";
import { decodeMemberGroupIds, parseDebtFromNotes, isMemberPoolPaid } from "./swim-groups";

const TAGS = [
  "[GROUPS:g1,g2]",
  "[DEBT:5000:Old season]",
  "[POOLPAID:2026-12]",
  "[PERKS:eyJhIjoxfQ==]",
  "[TERM:2026-10-01:3m:21900:2026-12-31:renewal]",
  "[SIDE_POCKET:900]",
  "[NEXT_MONTH_PAID:2027-01]",
  "[AQA_EVENT_CARD:AQA-1:300]",
  "[PAY_REQ_SENT:2026-12-20:both]",
  '[AQA_META_START]{"demographics":{"selectedGroupIds":["g1"]}}[AQA_META_END]',
  "[DETAILS_SUMMARY: Ville: Oran | Age: 20]",
];

describe("swimmer notes without the hidden tags", () => {
  it("shows only what staff typed, with its line breaks", () => {
    expect(noteText(`[DEBT:5000:Old season] First line\nSecond line | ${TAGS[0]} | ${TAGS[4]}`)).toBe("First line\nSecond line");
    expect(noteText(`Before | ${TAGS[2]} | after`)).toBe("Before | after");
    expect(noteText(TAGS.join(" | "))).toBe("");
    expect(noteText(TAGS.join("\n"))).toBe("");
    expect(noteText("A\n\nB")).toBe("A\n\nB");
    expect(noteText("Paid [cash] by the father")).toBe("Paid [cash] by the father");
    expect(noteText(null)).toBe("");
    expect(noteText(`${TAGS[9]}\n${TAGS[10]}\nCall in January`)).toBe("Call in January");
    expect(noteFormSummary(`${TAGS[9]}\n${TAGS[10]}\nCall`)).toBe("Ville: Oran | Age: 20");
    expect(noteFormSummary("Call")).toBe("");
  });

  it("saves the same notes when the text did not change", () => {
    const stored = `${TAGS[1]} Call\nin January | ${TAGS[0]}`;
    expect(withNoteText(stored, noteText(stored))).toBe(stored);
  });

  it("keeps each tag when the text changes, after the server too", () => {
    const stored = `Old text | ${TAGS.join(" | ")}`;
    for (const text of ["New text\nsecond line", ""]) {
      const saved = keepSystemTags(withNoteText(stored, text), stored) ?? "";
      for (const tag of TAGS) expect(saved.split(tag)).toHaveLength(2);
      expect(noteText(saved)).toBe(text);
    }
    const saved = keepSystemTags(withNoteText(stored, "New"), stored);
    expect(decodeMemberGroupIds(saved, "g1")).toEqual(["g1", "g2"]);
    expect(parseDebtFromNotes(saved)).toEqual({ hasDebt: true, amount: 5000, reason: "Old season" });
    expect(isMemberPoolPaid(saved)).toBe(isMemberPoolPaid(stored));
  });

  it("removes only the debt when asked", () => {
    const stored = `Text | ${TAGS.join(" | ")}`;
    const saved = withNoteText(stored, "Text", true);
    expect(parseDebtFromNotes(saved).hasDebt).toBe(false);
    for (const tag of TAGS.filter((t) => !t.startsWith("[DEBT"))) expect(saved).toContain(tag);
  });
});
