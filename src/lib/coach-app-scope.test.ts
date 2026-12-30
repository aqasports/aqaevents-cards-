import { describe, expect, it } from "vitest";
import { applyGroupScope, findCurrentSession, knownGroupScope, toggleGroupScope } from "../../coach-mobile/src/contract/rules";
import { normalizeBootstrapPayload } from "../../coach-mobile/src/contract";
import { matchGroupCoaches } from "./coach-rbac";

const session = (id: string, sessionDate: string, startTime: string, endTime: string, extra: object = {}) => ({
  id, sessionDate, startTime, endTime, isCompleted: false, isCancelled: false, ...extra,
});
const at = (h: number, m: number) => new Date(2026, 11, 30, h, m);
const nobody = () => false;
const day = "2026-12-30";

describe("coach app: current or next session", () => {
  const list = [
    session("tomorrow", "2026-12-31", "09:00", "10:00"),
    session("evening", day, "19:00", "20:00"),
    session("afternoon", day, "17:30", "18:30"),
  ];
  const pick = (now: Date, sessions = list) => {
    const found = findCurrentSession(sessions, now, nobody);
    return found && [found.session.id, found.live];
  };

  it("follows the phone's clock through the day, then goes to the next day", () => {
    expect(pick(at(8, 0))).toEqual(["afternoon", false]);
    expect(pick(at(17, 30))).toEqual(["afternoon", true]);
    expect(pick(at(18, 29))).toEqual(["afternoon", true]);
    expect(pick(at(18, 30))).toEqual(["evening", false]);
    expect(pick(at(20, 0))).toEqual(["tomorrow", false]);
    expect(pick(new Date(2026, 11, 31, 10, 0))).toBeNull();
  });

  it("skips closed and cancelled sessions", () => {
    const sessions = [
      session("closed", day, "17:30", "18:30", { isCompleted: true }),
      session("cancelled", day, "17:45", "18:45", { isCancelled: true }),
      session("open", day, "19:00", "20:00"),
    ];
    expect(pick(at(18, 0), sessions)).toEqual(["open", false]);
  });

  it("puts the coach's own session first when two run or start together", () => {
    const pair = [session("other", day, "18:00", "19:00"), session("mine", day, "18:00", "19:00")];
    const mine = (s: { id: string }) => s.id === "mine";
    expect(findCurrentSession(pair, at(18, 10), mine)?.session.id).toBe("mine");
    expect(findCurrentSession(pair, at(12, 0), mine)?.session.id).toBe("mine");
  });

  it("reads 9:00 as the morning and keeps a session that ends after midnight running", () => {
    expect(pick(at(8, 0), [session("late", day, "10:00", "11:00"), session("early", day, "9:00", "10:00")])).toEqual(["early", false]);
    expect(pick(at(23, 45), [session("night", day, "23:30", "00:30")])).toEqual(["night", true]);
  });
});

describe("coach app: groups shown to the head coach", () => {
  const data = {
    groups: [{ id: "g1", coachIds: ["me"] }, { id: "g2", coachIds: ["hani"] }, { id: "g3", coachIds: ["riyad"] }],
    sessions: [
      { id: "s1", groupId: "g1", actualCoachId: "me" },
      { id: "s2", groupId: "g2", actualCoachId: "hani" },
      { id: "s3", groupId: "g3", actualCoachId: "me" },
      { id: "s4", groupId: "g3", actualCoachId: "riyad" },
    ],
    swimmers: [
      { id: "m1", groupId: "g1", groupIds: ["g1"] },
      { id: "m2", groupId: "g3", groupIds: ["g3", "g2"] },
      { id: "m3", groupId: "g3", groupIds: ["g3"] },
    ],
  };
  const ids = (rows: Array<{ id: string }>) => rows.map((r) => r.id);

  it("shows all, only mine, or mine and another coach's", () => {
    expect(applyGroupScope(data, null, "me")).toBe(data);
    const mine = applyGroupScope(data, ["me"], "me");
    expect(ids(mine.groups)).toEqual(["g1"]);
    // s3: a session of another coach's group that I run myself.
    expect(ids(mine.sessions)).toEqual(["s1", "s3"]);
    const both = applyGroupScope(data, ["me", "hani"], "me");
    expect(ids(both.groups)).toEqual(["g1", "g2"]);
    // m2 is in Hani's group as a second group.
    expect(ids(both.swimmers)).toEqual(["m1", "m2"]);
  });

  it("shows everything saved by a version that had no coach ids", () => {
    const old = normalizeBootstrapPayload({ groups: [{ id: "g1" }], sessions: [{ id: "s1", groupId: "g1" }], swimmers: [{ id: "m1", groupId: "g1" }] });
    const shown = applyGroupScope(old, ["hani"], "me");
    expect([shown.groups.length, shown.sessions.length, shown.swimmers.length]).toEqual([1, 1, 1]);
  });

  it("matches the signed-in coach in the data the server sends", () => {
    const server = normalizeBootstrapPayload({
      coach: { id: "cm1", coachId: "cm1", name: "Amine", role: "head_coach" },
      groups: [{ id: "g1", coachIds: ["cm1"] }, { id: "g2", coachIds: ["cm2"] }],
      sessions: [
        { id: "s1", groupId: "g1", actualCoachId: "cm1" },
        { id: "s2", groupId: "g2", actualCoachId: "cm1" },
        { id: "s3", groupId: "g2", actualCoachId: "cm2" },
      ],
      swimmers: [{ id: "m1", groupId: "g2", groupIds: ["g2", "g1"] }],
    });
    const mine = applyGroupScope(server, [server.coach.coachId], server.coach.coachId);
    expect([ids(mine.groups), ids(mine.sessions), ids(mine.swimmers)]).toEqual([["g1"], ["s1", "s2"], ["m1"]]);
  });

  it("forgets a chosen coach who left", () => {
    expect(knownGroupScope(["me", "gone"], ["me", "hani"])).toEqual(["me"]);
    expect(knownGroupScope(["gone"], ["me", "hani"])).toBeNull();
    expect(knownGroupScope(null, ["me"])).toBeNull();
  });

  it("never ends on an empty choice", () => {
    expect(toggleGroupScope(null, "me")).toEqual(["me"]);
    expect(toggleGroupScope(["me"], "hani")).toEqual(["me", "hani"]);
    expect(toggleGroupScope(["me", "hani"], "me")).toEqual(["hani"]);
    expect(toggleGroupScope(["hani"], "hani")).toBeNull();
  });
});

describe("current coaches of a group", () => {
  it("takes staff rows and the name written on the group", () => {
    const coaches = [{ id: "c1", name: "Hani B" }, { id: "c2", name: "Riyad" }, { id: "c3", name: "Nouga" }];
    const names = (group: Parameters<typeof matchGroupCoaches>[0]) => matchGroupCoaches(group, coaches).map((c) => c.id);
    expect(names({ coachName: "hani", staff: [{ coachId: "c2" }] })).toEqual(["c1", "c2"]);
    expect(names({ coachName: null, staff: [] })).toEqual([]);
  });
});
