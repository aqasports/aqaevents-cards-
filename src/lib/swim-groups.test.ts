import { describe, it, expect } from "vitest";
import {
  generateSwimGroupName,
  generateKidsGroupName,
  buildScheduleString,
  parseScheduleSlots,
  encodeSolidNotes,
  decodeSolidNotes,
  SWIM_GROUP_DEFAULT_CAPACITIES,
  SWIM_TIME_SLOTS,
  getSwimLevelLabel,
  isOldSwimMember,
  encodeMemberGroupIds,
  decodeMemberGroupIds,
  extractFirstName,
  isMemberPoolPaid,
  encodePoolPaidNotes,
  POOL_PAID_TAG,
  FRENCH_MONTHS,
  getCurrentFrenchMonth,
  normalizeMonth,
  isMemberAssignedToGroup,
  parseDebtFromNotes,
  encodeDebtInNotes,
  renewablePriceDA,
  removeDebtFromNotes,
  getMemberPaymentSituation,
  calculateGroupRemainingPlaces,
  calculateTotalRemainingPlaces,
} from "./swim-groups";

describe("Swim Groups Utilities", () => {
  describe("generateSwimGroupName", () => {
    it("generates group name according to exact specification", () => {
      // (first 3 letters of French day) (space) (time) (space) (7 first letters coach) (space) (4 first letters loc)
      const name = generateSwimGroupName(
        "Lundi",
        "18:00",
        "Karim Benali",
        "Azal"
      );
      expect(name).toBe("Lun 18:00 Karim B Azal");
    });

    it("handles short coach and location names correctly", () => {
      const name = generateSwimGroupName(
        "Mercredi",
        "19:30",
        "Amine",
        "Kouba"
      );
      // "Amine" is 5 chars (< 7 chars), "Kouba" trimmed to 4 is "Koub"
      expect(name).toBe("Mer 19:30 Amine Koub");
    });

    it("handles coach names with prefix like Coach Mustapha", () => {
      const name = generateSwimGroupName(
        "Vendredi",
        "09:00",
        "Coach Mustapha",
        "Piscine El Biar"
      );
      // "Coach M" (7 chars), "Pisc" (4 chars)
      expect(name).toBe("Ven 09:00 Coach M Pisc");
    });

    it("gracefully omits missing parts when fields are not yet provided", () => {
      expect(generateSwimGroupName("Samedi", "10:00", null, null)).toBe("Sam 10:00");
      expect(generateSwimGroupName(null, null, null, null)).toBe("");
    });
  });

  describe("Solid Notes Encoding and Decoding", () => {
    it("encodes solid flag into notes with [SOLID] prefix", () => {
      expect(encodeSolidNotes("Ligne 3 et 4", true)).toBe("[SOLID] Ligne 3 et 4");
      expect(encodeSolidNotes("", true)).toBe("[SOLID]");
      expect(encodeSolidNotes(null, true)).toBe("[SOLID]");
    });

    it("removes solid tag when isSolid is false", () => {
      expect(encodeSolidNotes("[SOLID] Ligne 3 et 4", false)).toBe("Ligne 3 et 4");
      expect(encodeSolidNotes("[SOLID]", false)).toBe(null);
      expect(encodeSolidNotes("Normal note", false)).toBe("Normal note");
    });

    it("decodes solid notes correctly", () => {
      const decoded1 = decodeSolidNotes("[SOLID] Ligne 3 et 4");
      expect(decoded1.isSolid).toBe(true);
      expect(decoded1.cleanNotes).toBe("Ligne 3 et 4");

      const decoded2 = decodeSolidNotes("Just notes");
      expect(decoded2.isSolid).toBe(false);
      expect(decoded2.cleanNotes).toBe("Just notes");

      const decoded3 = decodeSolidNotes(null);
      expect(decoded3.isSolid).toBe(false);
      expect(decoded3.cleanNotes).toBe("");
    });
  });

  describe("Group capacities and time slots", () => {
    it("provides expected defaults for each group type", () => {
      expect(SWIM_GROUP_DEFAULT_CAPACITIES.G10).toBe(10);
      expect(SWIM_GROUP_DEFAULT_CAPACITIES.MAX5).toBe(5);
      expect(SWIM_GROUP_DEFAULT_CAPACITIES.indiv).toBe(1);
    });

    it("starts time slots from 06:00", () => {
      expect(SWIM_TIME_SLOTS[0]).toBe("06:00");
      expect(SWIM_TIME_SLOTS[1]).toBe("06:30");
      expect(SWIM_TIME_SLOTS[2]).toBe("07:00");
    });
  });

  describe("Swim Levels", () => {
    it("maps new and legacy level labels properly", () => {
      expect(getSwimLevelLabel("new_aqa")).toBe("New AQA Member");
      expect(getSwimLevelLabel("old_aqa")).toBe("Old AQA Member");
      expect(getSwimLevelLabel("beginner")).toBe("New AQA Member");
      expect(getSwimLevelLabel("intermediate")).toBe("Old AQA Member");
      expect(getSwimLevelLabel("advanced")).toBe("Old AQA Member");
    });

    it("correctly identifies old members who can view cohort roster", () => {
      expect(isOldSwimMember("old_aqa")).toBe(true);
      expect(isOldSwimMember("intermediate")).toBe(true);
      expect(isOldSwimMember("advanced")).toBe(true);
      expect(isOldSwimMember("OLD_AQA")).toBe(true);

      expect(isOldSwimMember("new_aqa")).toBe(false);
      expect(isOldSwimMember("beginner")).toBe(false);
      expect(isOldSwimMember(null)).toBe(false);
      expect(isOldSwimMember(undefined)).toBe(false);
      expect(isOldSwimMember("")).toBe(false);
    });
  });

  describe("Multi-group notes encoding and decoding", () => {
    it("encodes and decodes multiple group IDs cleanly", () => {
      const encoded = encodeMemberGroupIds("Existing note", ["grp-1", "grp-2", "grp-3"]);
      expect(encoded).toBe("[GROUPS:grp-1,grp-2,grp-3] Existing note");

      const decoded = decodeMemberGroupIds(encoded, "grp-1");
      expect(decoded).toEqual(["grp-1", "grp-2", "grp-3"]);
    });

    it("handles single group with primary group ID fallback", () => {
      const decoded = decodeMemberGroupIds(null, "grp-primary");
      expect(decoded).toEqual(["grp-primary"]);
    });

    it("returns empty array when member is disassigned (primaryGroupId is null) even if stale [GROUPS:...] tag exists in notes", () => {
      expect(decodeMemberGroupIds("[GROUPS:grp-1] Existing note", null)).toEqual([]);
      expect(decodeMemberGroupIds("[GROUPS:grp-1,grp-2]", "")).toEqual([]);
    });

    it("ignores stale [GROUPS:...] tag if primaryGroupId was transferred to a new group not in the tag", () => {
      expect(decodeMemberGroupIds("[GROUPS:grp-old]", "grp-new")).toEqual(["grp-new"]);
    });

    it("strips [GROUPS:...] tag completely when encoding an empty group list", () => {
      expect(encodeMemberGroupIds("[GROUPS:grp-1] Existing note", [])).toBe("Existing note");
      expect(encodeMemberGroupIds("[GROUPS:grp-1]", [])).toBeNull();
    });
  });

  describe("extractFirstName (First name before space)", () => {
    it("extracts first name before space correctly", () => {
      expect(extractFirstName("Salim Benali")).toBe("Salim");
      expect(extractFirstName("Mohamed Amine Bouzid")).toBe("Mohamed");
      expect(extractFirstName("  Amina   Zitouni ")).toBe("Amina");
    });

    it("returns whole name when there is no space", () => {
      expect(extractFirstName("Karim")).toBe("Karim");
      expect(extractFirstName("  Yacine  ")).toBe("Yacine");
    });

    it("works with Arabic text", () => {
      expect(extractFirstName("محمد علي")).toBe("محمد");
      expect(extractFirstName("كريم")).toBe("كريم");
    });

    it("handles empty or null values gracefully", () => {
      expect(extractFirstName("")).toBe("");
      expect(extractFirstName(null)).toBe("");
      expect(extractFirstName(undefined)).toBe("");
    });
  });

  describe("generateKidsGroupName", () => {
    it("produces dual-slot name with both days and times", () => {
      expect(
        generateKidsGroupName("Samedi", "18:00", "Mercredi", "18:00", "Karim Benali", "Azal")
      ).toBe("Sam 18:00+Mer 18:00 Karim B Azal");
    });

    it("falls back to single-slot name when second day/time is absent", () => {
      expect(
        generateKidsGroupName("Samedi", "18:00", null, null, "Amine", "Kouba")
      ).toBe("Sam 18:00 Amine Koub");
    });

    it("handles missing coach and location", () => {
      expect(
        generateKidsGroupName("Lundi", "09:00", "Jeudi", "09:00", null, null)
      ).toBe("Lun 09:00+Jeu 09:00");
    });
  });

  describe("buildScheduleString", () => {
    it("builds single-slot string correctly", () => {
      expect(buildScheduleString("Samedi", "18:00", "Azal")).toBe(
        "Samedi 18:00 \u00b7 Azal"
      );
    });

    it("builds dual-slot string correctly", () => {
      expect(
        buildScheduleString("Samedi", "18:00", "Azal", "Mercredi", "18:00")
      ).toBe("Samedi 18:00 + Mercredi 18:00 \u00b7 Azal");
    });

    it("builds single-slot string when day2 provided but time2 is missing", () => {
      expect(
        buildScheduleString("Samedi", "18:00", "Azal", "Mercredi", null)
      ).toBe("Samedi 18:00 \u00b7 Azal");
    });
  });

  describe("parseScheduleSlots", () => {
    it("parses a single-slot schedule string", () => {
      const slots = parseScheduleSlots("Samedi 18:00 \u00b7 Azal");
      expect(slots).toHaveLength(1);
      expect(slots[0]).toMatchObject({ day: "Samedi", time: "18:00", location: "Azal" });
    });

    it("parses a dual-slot schedule string into two slots", () => {
      const slots = parseScheduleSlots("Samedi 18:00 + Mercredi 18:00 \u00b7 Azal");
      expect(slots).toHaveLength(2);
      expect(slots[0]).toMatchObject({ day: "Samedi", time: "18:00", location: "Azal" });
      expect(slots[1]).toMatchObject({ day: "Mercredi", time: "18:00", location: "Azal" });
    });

    it("automatically normalizes legacy Bassin Olympique to Azal", () => {
      const slots = parseScheduleSlots("Samedi 18:00 \u00b7 Bassin Olympique");
      expect(slots).toHaveLength(1);
      expect(slots[0]).toMatchObject({ day: "Samedi", time: "18:00", location: "Azal" });
    });

    it("parses dual slot with different times", () => {
      const slots = parseScheduleSlots("Samedi 09:30 + Mercredi 17:00 \u00b7 Piscine Kouba");
      expect(slots).toHaveLength(2);
      expect(slots[0]).toMatchObject({ day: "Samedi", time: "09:30", location: "Piscine Kouba" });
      expect(slots[1]).toMatchObject({ day: "Mercredi", time: "17:00", location: "Piscine Kouba" });
    });

    it("returns empty slot for empty string", () => {
      const slots = parseScheduleSlots("");
      expect(slots).toHaveLength(1);
      expect(slots[0]).toMatchObject({ day: "", time: "", location: "" });
    });

    it("handles legacy plain text schedules gracefully", () => {
      const slots = parseScheduleSlots("Lundi 18h00");
      expect(slots).toHaveLength(1);
      expect(slots[0].day).toBe("Lundi");
    });
  });

  describe("Pool Paid Tag and Status", () => {
    it("checks correctly if member notes contain pool paid tag for target month", () => {
      expect(POOL_PAID_TAG).toBe("[POOLPAID]");
      expect(isMemberPoolPaid(null)).toBe(false);
      expect(isMemberPoolPaid(undefined)).toBe(false);
      expect(isMemberPoolPaid("")).toBe(false);
      expect(isMemberPoolPaid("Normal note")).toBe(false);

      // Month-specific checks: confirms client when confirmed for target month
      expect(isMemberPoolPaid("[POOLPAID:Octobre]", "Octobre")).toBe(true);
      expect(isMemberPoolPaid("[POOLPAID:Octobre 2026]", "Octobre")).toBe(true);

      // Production Rule: after the 1st of every month all poolpaid reset,
      // system waits until realfinalpool confirmed for that month
      expect(isMemberPoolPaid("[POOLPAID:Octobre]", "Novembre")).toBe(false);
      expect(isMemberPoolPaid("[POOLPAID]", "Novembre")).toBe(false);
      expect(isMemberPoolPaid("[POOLPAID]")).toBe(false);

      // Current month check
      const currentMonth = getCurrentFrenchMonth();
      expect(isMemberPoolPaid(`[POOLPAID:${currentMonth}]`)).toBe(true);

      // Multi-month support
      expect(isMemberPoolPaid("[POOLPAID:Octobre,Novembre]", "Octobre")).toBe(true);
      expect(isMemberPoolPaid("[POOLPAID:Octobre,Novembre]", "Novembre")).toBe(true);
      expect(isMemberPoolPaid("[POOLPAID:Octobre,Novembre]", "Décembre")).toBe(false);
    });

    it("encodes pool paid tag while preserving other notes and tags", () => {
      const currentMonth = getCurrentFrenchMonth();

      // Adding pool paid with specific month
      expect(encodePoolPaidNotes(null, true, "Octobre")).toBe("[POOLPAID:Octobre]");
      expect(encodePoolPaidNotes("", true, "Octobre")).toBe("[POOLPAID:Octobre]");
      expect(encodePoolPaidNotes("Note test", true, "Octobre")).toBe("[POOLPAID:Octobre] Note test");
      expect(encodePoolPaidNotes("[SOLID] Note test", true, "Octobre")).toBe("[POOLPAID:Octobre] [SOLID] Note test");

      // Adding pool paid defaulting to current month when month omitted
      expect(encodePoolPaidNotes(null, true)).toBe(`[POOLPAID:${currentMonth}]`);

      // Preserving previous confirmed months (multi-month confirmation)
      expect(encodePoolPaidNotes("[POOLPAID:Octobre]", true, "Novembre")).toBe("[POOLPAID:Octobre,Novembre]");

      // Idempotent
      expect(encodePoolPaidNotes("[POOLPAID:Octobre] Note test", true, "Octobre")).toBe("[POOLPAID:Octobre] Note test");

      // Removing pool paid for specific month
      expect(encodePoolPaidNotes("[POOLPAID:Octobre,Novembre]", false, "Novembre")).toBe("[POOLPAID:Octobre]");
      expect(encodePoolPaidNotes("[POOLPAID:Octobre] Note test", false, "Octobre")).toBe("Note test");
      expect(encodePoolPaidNotes("[POOLPAID:Octobre]", false, "Octobre")).toBe(null);

      // Removing all pool paid tags
      expect(encodePoolPaidNotes("[POOLPAID:Octobre] Note test", false)).toBe("Note test");
      expect(encodePoolPaidNotes("[POOLPAID]", false)).toBe(null);
      expect(encodePoolPaidNotes("[POOLPAID:Octobre]", false)).toBe(null);
      expect(encodePoolPaidNotes("[POOLPAID:Octobre] [SOLID] Note test", false)).toBe("[SOLID] Note test");
      expect(encodePoolPaidNotes("Note test without tag", false)).toBe("Note test without tag");
    });
  });

  describe("French Months Utilities & PoolPaid Expiration", () => {
    it("contains all 12 French months in order", () => {
      expect(FRENCH_MONTHS).toHaveLength(12);
      expect(FRENCH_MONTHS[0]).toBe("Janvier");
      expect(FRENCH_MONTHS[9]).toBe("Octobre");
      expect(FRENCH_MONTHS[11]).toBe("Décembre");
    });

    it("returns current French month accurately", () => {
      const current = getCurrentFrenchMonth();
      expect(FRENCH_MONTHS).toContain(current);
    });

    it("normalizes month names correctly across accents and case", () => {
      expect(normalizeMonth("Décembre")).toBe("decembre");
      expect(normalizeMonth("Août")).toBe("aout");
      expect(normalizeMonth("  Février  ")).toBe("fevrier");
      expect(normalizeMonth("OCTOBRE 2026")).toBe("octobre");
    });

    it("expires poolpaid status when checked against another month", () => {
      const notes = "[POOLPAID:Octobre]";
      expect(isMemberPoolPaid(notes, "Octobre")).toBe(true);
      expect(isMemberPoolPaid(notes, "Novembre")).toBe(false);
      expect(isMemberPoolPaid(notes, "Janvier")).toBe(false);
    });
  });

  describe("Swimmer Assignment & Payment Situation Rule", () => {
    it("correctly identifies assigned vs unassigned members", () => {
      expect(isMemberAssignedToGroup({ groupId: "grp-1" })).toBe(true);
      expect(isMemberAssignedToGroup({ groupId: null })).toBe(false);
      expect(isMemberAssignedToGroup({ effectivelyUnassigned: true, groupId: "grp-1" })).toBe(false);
      expect(isMemberAssignedToGroup({ effectiveGroup: { id: "grp-1", active: true } })).toBe(true);
      expect(isMemberAssignedToGroup({ effectiveGroup: { id: "grp-1", active: false } })).toBe(false);
      expect(isMemberAssignedToGroup({ groups: [{ id: "grp-1", active: true }] })).toBe(true);
      expect(isMemberAssignedToGroup(null)).toBe(false);
    });

    it("parses, encodes, and removes debt tags in member notes", () => {
      const parsedEmpty = parseDebtFromNotes(null);
      expect(parsedEmpty.hasDebt).toBe(false);
      expect(parsedEmpty.amount).toBe(0);

      const encoded = encodeDebtInNotes("Existing user note", 5000, "Ancien impaye saison 2023-2024");
      expect(encoded).toContain("[DEBT:5000:Ancien impaye saison 2023-2024]");
      expect(encoded).toContain("Existing user note");

      const parsed = parseDebtFromNotes(encoded);
      expect(parsed.hasDebt).toBe(true);
      expect(parsed.amount).toBe(5000);
      expect(parsed.reason).toBe("Ancien impaye saison 2023-2024");

      const removed = removeDebtFromNotes(encoded);
      expect(removed).toBe("Existing user note");
      expect(parseDebtFromNotes(removed).hasDebt).toBe(false);

      expect(renewablePriceDA({ priceDA: 20000, notes: removed })).toBe(20000);
      expect(renewablePriceDA({ priceDA: 25000, notes: encoded })).toBe(0);
      expect(renewablePriceDA({ priceDA: 5800, duration: "1m", notes: encoded })).toBe(5800);
    });

    it("rule: assigned client is automatically linked to payment situation", () => {
      const assignedMember = {
        groupId: "grp-1",
        group: { id: "grp-1", active: true },
        priceDA: 18000,
        payments: [{ amount: 6000 }],
      };
      const situation = getMemberPaymentSituation(assignedMember);
      expect(situation.isAssigned).toBe(true);
      expect(situation.isLinkedToPayment).toBe(true);
      expect(situation.isDebtOnly).toBe(false);
      expect(situation.effectivePriceDA).toBe(18000);
      expect(situation.totalPaid).toBe(6000);
      expect(situation.debt).toBe(12000);
      expect(situation.hasDebt).toBe(true);
    });

    it("rule: non-assigned client is NOT automatically linked to payment situation even if priceDA was in DB", () => {
      const unassignedMember = {
        groupId: null,
        priceDA: 18000, // legacy auto-calculated tariff lingering in DB
        payments: [],
      };
      const situation = getMemberPaymentSituation(unassignedMember);
      expect(situation.isAssigned).toBe(false);
      expect(situation.isLinkedToPayment).toBe(false);
      expect(situation.isDebtOnly).toBe(false);
      expect(situation.effectivePriceDA).toBe(0);
      expect(situation.debt).toBe(0);
      expect(situation.hasDebt).toBe(false);
    });

    it("rule: non-assigned client WITH explicit debt tag IS linked to payment situation", () => {
      const unassignedWithDebt = {
        groupId: null,
        notes: "[DEBT:7000:Ancien impaye reste a payer]",
        priceDA: 7000,
        payments: [{ amount: 2000 }],
      };
      const situation = getMemberPaymentSituation(unassignedWithDebt);
      expect(situation.isAssigned).toBe(false);
      expect(situation.isLinkedToPayment).toBe(true);
      expect(situation.isDebtOnly).toBe(true);
      expect(situation.effectivePriceDA).toBe(7000);
      expect(situation.totalPaid).toBe(2000);
      expect(situation.debt).toBe(5000);
      expect(situation.hasDebt).toBe(true);
      expect(situation.debtDetails.reason).toBe("Ancien impaye reste a payer");
    });

    it("rule: assigned Starter subscriber past 25th cut-off owes renewal tariff and effectivePaymentStatus is 'unpaid'", () => {
      const octoberStarter = {
        groupId: "g-active-1",
        category: "femme",
        formula: "G10",
        duration: "1m",
        priceDA: 7800,
        paymentStatus: "paid",
        dateOfStart: "2026-10-01T00:00:00.000Z",
        subscriptionStart: "2026-10-01T00:00:00.000Z",
        subscriptionEnd: "2026-10-31T00:00:00.000Z",
        payments: [{ id: "p1", amount: 7800, paidAt: "2026-10-02T00:00:00.000Z" }],
      };

      // Before 25th: paid, 0 debt
      const oct20 = new Date("2026-10-20T10:00:00.000Z");
      const sitOct20 = getMemberPaymentSituation(octoberStarter, oct20);
      expect(sitOct20.effectivePaymentStatus).toBe("paid");
      expect(sitOct20.debt).toBe(0);
      expect(sitOct20.hasDebt).toBe(false);

      // On 25th: unpaid, debt = 7800
      const oct25 = new Date("2026-10-25T10:00:00.000Z");
      const sitOct25 = getMemberPaymentSituation(octoberStarter, oct25);
      expect(sitOct25.isAfterCutoff).toBe(true);
      expect(sitOct25.isNextMonthPaid).toBe(false);
      expect(sitOct25.effectivePaymentStatus).toBe("unpaid");
      expect(sitOct25.debt).toBe(7800);
      expect(sitOct25.hasDebt).toBe(true);

      // On Nov 1 (calendar month rollover): STILL unpaid, debt = 7800
      const nov1 = new Date("2026-11-01T10:00:00.000Z");
      const sitNov1 = getMemberPaymentSituation(octoberStarter, nov1);
      expect(sitNov1.isAfterCutoff).toBe(true);
      expect(sitNov1.isNextMonthPaid).toBe(false);
      expect(sitNov1.effectivePaymentStatus).toBe("unpaid");
      expect(sitNov1.debt).toBe(7800);
      expect(sitNov1.hasDebt).toBe(true);

      // With renewal payment on Oct 26: paid, debt = 0
      const octoberStarterRenewed = {
        ...octoberStarter,
        payments: [
          { id: "p1", amount: 7800, paidAt: "2026-10-02T00:00:00.000Z" },
          { id: "p2", amount: 7800, paidAt: "2026-10-26T14:00:00.000Z", notes: "[NEXT_MONTH:2026-11]" },
        ],
      };
      const sitRenewed = getMemberPaymentSituation(octoberStarterRenewed, nov1);
      expect(sitRenewed.isNextMonthPaid).toBe(true);
      expect(sitRenewed.effectivePaymentStatus).toBe("paid");
      expect(sitRenewed.debt).toBe(0);
      expect(sitRenewed.hasDebt).toBe(false);

      // With partial November payment (3000 DA out of 7800 DA tagged [MONTH:2026-11] or [NEXT_MONTH:2026-11]):
      // status is partial and debt is 4800 DA (so payment progress bar shows 38% instead of disappearing)
      const octoberStarterPartialNov = {
        ...octoberStarter,
        payments: [
          { id: "p1", amount: 7800, paidAt: "2026-10-02T00:00:00.000Z" },
          { id: "p2", amount: 3000, paidAt: "2026-11-05T14:00:00.000Z", notes: "[MONTH:2026-11]" },
        ],
      };
      const sitPartialNov = getMemberPaymentSituation(octoberStarterPartialNov, new Date("2026-11-07T10:00:00.000Z"));
      expect(sitPartialNov.isNextMonthPaid).toBe(false);
      expect(sitPartialNov.effectivePaymentStatus).toBe("partial");
      expect(sitPartialNov.debt).toBe(4800);
      expect(sitPartialNov.hasDebt).toBe(true);
    });
  });

  describe("calculateGroupRemainingPlaces & calculateTotalRemainingPlaces", () => {
    it("calculates remaining places correctly for a normal group", () => {
      expect(calculateGroupRemainingPlaces(10, 6)).toBe(4);
      expect(calculateGroupRemainingPlaces(5, 2)).toBe(3);
      expect(calculateGroupRemainingPlaces(1, 0)).toBe(1);
    });

    it("returns 0 when group is exactly full or overbooked", () => {
      expect(calculateGroupRemainingPlaces(10, 10)).toBe(0);
      expect(calculateGroupRemainingPlaces(10, 12)).toBe(0);
      expect(calculateGroupRemainingPlaces(5, 6)).toBe(0);
    });

    it("handles null or undefined capacities and swimmer counts safely", () => {
      expect(calculateGroupRemainingPlaces(null, 3)).toBe(7); // defaults capacity to 10
      expect(calculateGroupRemainingPlaces(undefined, undefined)).toBe(10);
      expect(calculateGroupRemainingPlaces(10, null)).toBe(10);
    });

    it("calculates total remaining places across active groups only", () => {
      const groups = [
        { active: true, capacity: 10, _count: { swimmers: 7 } }, // 3 left
        { active: true, capacity: 10, _count: { swimmers: 10 } }, // 0 left
        { active: true, capacity: 5, _count: { swimmers: 1 } },  // 4 left
        { active: false, capacity: 10, _count: { swimmers: 2 } }, // inactive -> 0 counted
        { active: true, capacity: 10, _count: { swimmers: 12 } }, // overbooked -> 0 left, does not deduct
      ];

      // Total active remaining = 3 + 0 + 4 + 0 = 7
      expect(calculateTotalRemainingPlaces(groups)).toBe(7);
    });

    it("returns 0 when there are no groups or all groups are full/inactive", () => {
      expect(calculateTotalRemainingPlaces([])).toBe(0);
      expect(
        calculateTotalRemainingPlaces([
          { active: false, capacity: 10, _count: { swimmers: 0 } },
          { active: true, capacity: 10, _count: { swimmers: 10 } },
        ])
      ).toBe(0);
    });
  });

  describe("RealFinalPool Monthly Reset & Confirmation Lifecycle", () => {
    it("resets poolpaid status after the 1st of every month and waits for RealFinalPool confirmation", () => {
      // 1. Client confirmed for October in October RealFinalPool
      const octoberNotes = encodePoolPaidNotes(null, true, "Octobre");
      expect(octoberNotes).toBe("[POOLPAID:Octobre]");

      // During October, client is labeled poolpaid
      expect(isMemberPoolPaid(octoberNotes, "Octobre")).toBe(true);

      // On November 1st, October poolpaid status resets
      // The system waits until a RealFinalPool for November is confirmed
      expect(isMemberPoolPaid(octoberNotes, "Novembre")).toBe(false);

      // Generic legacy [POOLPAID] also resets and does not bypass monthly reset
      expect(isMemberPoolPaid("[POOLPAID]", "Novembre")).toBe(false);

      // 2. Client is confirmed in November RealFinalPool
      const novemberNotes = encodePoolPaidNotes(octoberNotes, true, "Novembre");
      expect(novemberNotes).toBe("[POOLPAID:Octobre,Novembre]");

      // Now client is labeled poolpaid for November
      expect(isMemberPoolPaid(novemberNotes, "Novembre")).toBe(true);
      // October history is preserved
      expect(isMemberPoolPaid(novemberNotes, "Octobre")).toBe(true);

      // 3. On December 1st, November poolpaid status resets again automatically
      expect(isMemberPoolPaid(novemberNotes, "Décembre")).toBe(false);

      // 4. If November RealFinalPool confirmation is reverted
      const revertedNotes = encodePoolPaidNotes(novemberNotes, false, "Novembre");
      expect(revertedNotes).toBe("[POOLPAID:Octobre]");
      expect(isMemberPoolPaid(revertedNotes, "Novembre")).toBe(false);
    });
  });
});

