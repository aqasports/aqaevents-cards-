import { describe, expect, it } from "vitest";
import {
  canHaveVolume,
  changedBars,
  findScannedSwimmer,
  hasEvaluationChange,
  serverMessageKey,
} from "../../coach-mobile/src/contract/rules";
import { normalizeBootstrapPayload } from "../../coach-mobile/src/contract";

const rows = [{ memberId: "m1", swimId: "AQA-7", cardCode: "C-100", publicToken: "Tok3n" }];

describe("coach app: scanned codes", () => {
  it("matches the link printed on a card", () => {
    expect(findScannedSwimmer(rows, "https://aqasports.com/swim/card/Tok3n")?.memberId).toBe("m1");
  });

  it("still matches the profile link, the card code and the swim id", () => {
    for (const data of ["https://aqasports.com/swim/profile/AQA-7/?x=1", "c-100", " aqa-7 "]) {
      expect(findScannedSwimmer(rows, data)?.memberId).toBe("m1");
    }
    expect(findScannedSwimmer(rows, "https://example.com/")).toBeUndefined();
  });
});

describe("coach app: evaluations", () => {
  const loaded = {
    bars: { basics: 10, crawl: 0, backstroke: 0, breaststroke: 0, butterfly: 0 },
    lastTouchedBar: "basics",
    badgeKey: "starter",
    wordFromCoach: "keep going",
    observation: "",
    sessionVolumeMeters: "",
    record50m: "",
    recordApnea: "",
    weightKg: "",
    heightCm: "",
    honorRequestType: null,
  };

  it("sends nothing for an untouched swimmer", () => {
    expect(hasEvaluationChange({ ...loaded }, loaded)).toBe(false);
  });

  it("sends a changed bar or a typed note", () => {
    expect(hasEvaluationChange({ ...loaded, bars: { ...loaded.bars, crawl: 5 } }, loaded)).toBe(true);
    expect(hasEvaluationChange({ ...loaded, observation: "good kick" }, loaded)).toBe(true);
  });
});

describe("coach app: server messages and absences", () => {
  it("translates the refusals it knows and leaves the others", () => {
    expect(serverMessageKey("EMPTY_ATTENDANCE")).toBe("errors.empty_attendance");
    expect(serverMessageKey("OTHER")).toBeNull();
  });

  it("reads the dates and note the server sends for an absence", () => {
    const data = normalizeBootstrapPayload({
      myAbsences: [{ id: "a1", startsAt: "2026-02-01T00:00:00Z", endsAt: "2026-02-03T00:00:00Z", details: "trip" }],
    });
    expect(data.myAbsences[0]).toMatchObject({ startDate: "2026-02-01", endDate: "2026-02-03", notes: "trip" });
  });
});

describe("coach app: bars and distance", () => {
  const zero = { basics: 0, crawl: 0, backstroke: 0, breaststroke: 0, butterfly: 0 };

  it("sends only the bars the coach moved", () => {
    expect(changedBars({ ...zero, crawl: 40 }, zero)).toEqual({ crawl: 40 });
    expect(changedBars(zero, zero)).toEqual({});
  });

  it("asks for a distance only when the server keeps it", () => {
    expect(canHaveVolume({ ...zero, basics: 50 }, "basics")).toBe(false);
    expect(canHaveVolume({ ...zero, basics: 50 }, "crawl")).toBe(true);
    expect(canHaveVolume({ ...zero, basics: 50, crawl: 10 }, "basics")).toBe(true);
    expect(canHaveVolume({ ...zero, crawl: 10 }, "crawl")).toBe(false);
  });
});
