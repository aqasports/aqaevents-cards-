import { describe, expect, it } from "vitest";
import {
  groupIdsAfterRequest,
  isRequestApplied,
  resolveFromGroupId,
  toGroupOption,
  validateGroupRequest,
} from "./swim-group-requests";
import { buildGroupDecisionPushContent } from "./member-push";

const target = { id: "grp_b", active: true, category: "enfants" };

function validate(overrides: Partial<Parameters<typeof validateGroupRequest>[0]> = {}) {
  return validateGroupRequest({
    draft: { kind: "move", toGroupId: "grp_b" },
    currentGroupIds: ["grp_a"],
    memberCategory: "enfants",
    target,
    hasPendingRequest: false,
    ...overrides,
  });
}

describe("validateGroupRequest", () => {
  it("accepts a move from the only current group", () => {
    expect(validate()).toBeNull();
  });

  it("allows one pending request per swimmer", () => {
    expect(validate({ hasPendingRequest: true })).toBe("REQUEST_PENDING");
  });

  it("refuses unknown, archived, other-category and already-held groups", () => {
    expect(validate({ target: null })).toBe("GROUP_NOT_AVAILABLE");
    expect(validate({ target: { ...target, active: false } })).toBe("GROUP_NOT_AVAILABLE");
    expect(validate({ target: { ...target, category: "homme" } })).toBe("GROUP_NOT_AVAILABLE");
    expect(validate({ currentGroupIds: ["grp_a", "grp_b"] })).toBe("GROUP_NOT_AVAILABLE");
  });

  it("needs to know which group a move leaves", () => {
    expect(validate({ currentGroupIds: ["grp_a", "grp_c"] })).toBe("INVALID_REQUEST");
    expect(
      validate({ currentGroupIds: ["grp_a", "grp_c"], draft: { kind: "move", toGroupId: "grp_b", fromGroupId: "grp_c" } })
    ).toBeNull();
    expect(
      validate({ draft: { kind: "move", toGroupId: "grp_b", fromGroupId: "grp_not_mine" } })
    ).toBe("INVALID_REQUEST");
    expect(validate({ currentGroupIds: [] })).toBe("INVALID_REQUEST");
  });

  it("lets a swimmer without a group ask to be added", () => {
    expect(validate({ currentGroupIds: [], draft: { kind: "add", toGroupId: "grp_b" } })).toBeNull();
  });
});

describe("resolveFromGroupId", () => {
  it("uses the only current group for a move and nothing for an add", () => {
    expect(resolveFromGroupId({ kind: "move", toGroupId: "grp_b" }, ["grp_a"])).toBe("grp_a");
    expect(resolveFromGroupId({ kind: "move", toGroupId: "grp_b" }, ["grp_a", "grp_c"])).toBeNull();
    expect(resolveFromGroupId({ kind: "add", toGroupId: "grp_b", fromGroupId: "grp_a" }, ["grp_a"])).toBeNull();
  });
});

describe("groups after the request and approval check", () => {
  const move = { kind: "move", fromGroupId: "grp_a", toGroupId: "grp_b" };
  const add = { kind: "add", fromGroupId: null, toGroupId: "grp_b" };

  it("replaces the group left in place for a move and appends for an add", () => {
    expect(groupIdsAfterRequest(move, ["grp_a", "grp_c"])).toEqual(["grp_b", "grp_c"]);
    expect(groupIdsAfterRequest(add, ["grp_a"])).toEqual(["grp_a", "grp_b"]);
    expect(groupIdsAfterRequest(add, ["grp_b"])).toEqual(["grp_b"]);
  });

  it("only counts a request as applied when the saved groups match it", () => {
    expect(isRequestApplied(move, ["grp_a"])).toBe(false);
    expect(isRequestApplied(move, ["grp_a", "grp_b"])).toBe(false);
    expect(isRequestApplied(move, ["grp_b"])).toBe(true);
    expect(isRequestApplied(add, ["grp_a"])).toBe(false);
    expect(isRequestApplied(add, ["grp_a", "grp_b"])).toBe(true);
  });
});

describe("toGroupOption", () => {
  it("translates the schedule and counts places like the ERP", () => {
    expect(
      toGroupOption({
        id: "grp_b",
        name: "Kids Requins",
        level: "intermediate",
        schedule: "Mercredi 17:30 · Azal",
        capacity: 12,
        _count: { swimmers: 12 },
      })
    ).toEqual({
      id: "grp_b",
      name: "Kids Requins",
      level: "intermediate",
      slots: [{ day: "wednesday", time: "17:30", location: "Azal" }],
      placesLeft: 0,
    });
  });
});

describe("group decision push", () => {
  it("names the swimmer and the group, in the account language", () => {
    const approved = buildGroupDecisionPushContent("approved", "Kids Requins");
    expect(approved({ locale: "fr", firstName: "Lina", swimmerId: "mem_1" })).toEqual({
      title: "Demande de groupe acceptée",
      body: "Lina rejoint le groupe Kids Requins.",
      data: { type: "group_request", swimmerId: "mem_1" },
    });
    const rejected = buildGroupDecisionPushContent("rejected", "Kids Requins");
    expect(rejected({ locale: "en", firstName: "Lina", swimmerId: "mem_1" }).title).toBe("Group request not approved");
    expect(rejected({ locale: "ar", firstName: "", swimmerId: "mem_1" }).body).not.toMatch(/[٠-٩]/);
  });
});
