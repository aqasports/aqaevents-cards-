import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";

const { db } = vi.hoisted(() => ({
  db: {
    swimGroup: { findMany: vi.fn() },
    coach: { findMany: vi.fn() },
    swimSession: { findMany: vi.fn(), createMany: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { ensureSessions, isDateExcluded, toMidnightUTC } from "./swim-sessions";

describe("swim-sessions", () => {
  it("normalizes dates to UTC midnight", () => {
    const d = new Date("2026-10-15T18:45:00.000Z");
    const m = toMidnightUTC(d);
    expect(m.getUTCHours()).toBe(0);
    expect(m.getUTCMinutes()).toBe(0);
    expect(m.getUTCSeconds()).toBe(0);
    expect(m.toISOString().startsWith("2026-10-15T00:00:00")).toBe(true);
  });

  it("identifies Ramadan and Eid as excluded periods", () => {
    // Ramadan 2026: 17 Feb 2026 - 17 Mar 2026
    const ramadanDay = new Date("2026-03-01T00:00:00.000Z");
    expect(isDateExcluded(ramadanDay)).toBe(true);

    // Normal day in October 2026
    const normalDay = new Date("2026-10-20T00:00:00.000Z");
    expect(isDateExcluded(normalDay)).toBe(false);
  });
});

describe("ensureSessions follows the ERP", () => {
  const from = new Date("2026-10-05T00:00:00.000Z"); // Monday
  const to = new Date("2026-10-11T00:00:00.000Z");
  const upcoming = (id: string, day: string, startTime: string, actualCoachId = "old") => ({
    id,
    groupId: "g1",
    sessionDate: new Date(`2026-10-${day}T00:00:00.000Z`),
    startTime,
    location: "Azal",
    actualCoachId,
  });
  const run = async (schedule: string, sessions: ReturnType<typeof upcoming>[]) => {
    db.swimGroup.findMany.mockResolvedValue([{ id: "g1", schedule, coachName: "New", staff: [{ coachId: "new" }] }]);
    db.coach.findMany.mockResolvedValue([]);
    db.swimSession.findMany.mockResolvedValue(sessions);
    await ensureSessions(["g1"], from, to);
  };
  const slots = (...list: Array<[string, string]>) =>
    `${list.map((slot) => slot.join(" ")).join(" + ")} \u00b7 Azal`;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now: new Date("2026-10-05T08:00:00.000Z") });
  });
  afterEach(() => vi.useRealTimers());

  it("gives upcoming sessions to the new coach, removes the ones off the timetable, adds the missing", async () => {
    await run(slots(["Mardi", "18:00"], ["Jeudi", "18:00"]), [upcoming("keep", "06", "18:00"), upcoming("gone", "07", "18:00")]);
    expect(db.swimSession.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: { in: ["keep"] }, attendances: { none: {} }, techReviews: { none: {} } },
      data: { plannedCoachId: "new", actualCoachId: "new" },
    });
    expect(db.swimSession.deleteMany.mock.calls[0][0].where).toMatchObject({
      id: { in: ["gone"] },
      status: "scheduled",
      attendances: { none: {} },
      techReviews: { none: {} },
      replacements: { none: {} },
    });
    expect(db.swimSession.createMany.mock.calls[0][0].data.map((d: { sessionDate: Date }) => d.sessionDate.getUTCDate())).toEqual([8]);
  });

  it("removes nothing when a slot of the timetable cannot be read, nor today's session", async () => {
    await run(slots(["Mardi", "18:00"], ["???", "18:00"]), [upcoming("maybe", "07", "18:00", "new")]);
    await run(slots(["Mardi", "18:00"]), [upcoming("today", "05", "18:00", "new")]);
    await run("", [upcoming("any", "07", "18:00", "new")]);
    expect(db.swimSession.deleteMany).not.toHaveBeenCalled();
  });
});
