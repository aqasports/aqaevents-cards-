import { beforeEach, describe, expect, it, vi } from "vitest";

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { swimGroup: { findMany } } }));

import { withGroupNames } from "./swim-group-directory";

beforeEach(() => {
  vi.clearAllMocks();
  findMany.mockResolvedValue([
    { id: "g1", name: "Morning" },
    { id: "g2", name: "Evening" },
  ]);
});

describe("withGroupNames", () => {
  it("names every group of a swimmer, first group first", async () => {
    const [m] = await withGroupNames([{ groupId: "g2", notes: "[GROUPS:g1,g2]", group: { name: "Evening" } }]);
    expect(m.groupIds).toEqual(["g2", "g1"]);
    expect(m.groupNames).toBe("Evening + Morning");
  });

  it("asks for the group list only when somebody has a second group", async () => {
    const [one, none] = await withGroupNames([
      { groupId: "g1", notes: null, group: { name: "Morning" } },
      { groupId: null, notes: "[GROUPS:g1,g2]", group: null },
    ]);
    expect(one).toMatchObject({ groupIds: ["g1"], groupNames: "Morning" });
    expect(none).toMatchObject({ groupIds: [] });
    expect(none.groupNames).toBeNull();
    expect(findMany).toHaveBeenCalledTimes(0);
  });
});
