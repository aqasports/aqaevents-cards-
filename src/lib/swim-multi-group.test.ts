import { describe, expect, it } from "vitest";
import { joinCoachNames, resolveMemberGroups, visibleGroups, combinedGroup } from "./swim-groups";

const a = { id: "a", name: "A", coachName: "Amine", schedule: "Samedi 18:00", active: true };
const b = { id: "b", name: "B", coachName: "Walid", schedule: "Mardi 19:00", active: true };
const c = { id: "c", name: "C", coachName: "Amine", schedule: "Jeudi 17:00", active: true };
const old = { id: "old", name: "Old", coachName: "Sami", schedule: "Lundi 10:00", active: false };
const all = [a, b, c, old];

describe("multi-group display", () => {
  it.each([
    ["1 group", "a", null, ["a"]],
    ["2 groups", "a", "[GROUPS:a,b]", ["a", "b"]],
    ["3 groups", "a", "[GROUPS:a,b,c]", ["a", "b", "c"]],
    ["stale tag without the primary", "c", "[GROUPS:a,b]", ["c"]],
    ["unassigned", null, "[GROUPS:a,b]", []],
  ])("resolves %s", (_label, groupId, notes, expected) => {
    expect(resolveMemberGroups({ groupId, notes }, all).map((g) => g.id)).toEqual(expected);
  });

  it("hides archived groups while an active one remains", () => {
    expect(visibleGroups([old, b]).map((g) => g.id)).toEqual(["b"]);
  });

  it("keeps archived groups when nothing else exists", () => {
    expect(visibleGroups([old]).map((g) => g.id)).toEqual(["old"]);
  });

  it("lists each coach once", () => {
    expect(joinCoachNames([a, b, c, { coachName: null }])).toBe("Amine · Walid");
  });
});

describe("combinedGroup", () => {
  const groups = [
    { id: "a", name: "Morning", schedule: "Sat 09:00", coachName: "Sam", active: true },
    { id: "b", name: "Evening", schedule: "Mon 18:00", coachName: "Lee", active: true },
    { id: "z", name: "Closed", schedule: "Sun 10:00", coachName: "Old", active: false },
  ];

  it("folds every open group into one entry for lists and messages", () => {
    expect(combinedGroup({ groupId: "a", notes: "[GROUPS:a,b,z]", group: groups[0] }, groups)).toMatchObject({
      id: "a",
      name: "Morning + Evening",
      schedule: "Sat 09:00 / Mon 18:00",
      coachName: "Sam · Lee",
    });
  });

  it("keeps the open second group when the first one is closed, and null when none is open", () => {
    expect(combinedGroup({ groupId: "z", notes: "[GROUPS:z,b]", group: groups[2] }, groups)?.name).toBe("Evening");
    expect(combinedGroup({ groupId: "z", notes: null, group: groups[2] }, groups)).toBeNull();
    expect(combinedGroup({ groupId: null, notes: "[GROUPS:a]", group: null }, groups)).toBeNull();
  });
});
