import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { parseScheduleSlots, FRENCH_DAYS } from "@/lib/swim-groups";
import { DEFAULT_EXCLUDED_PERIODS } from "@/lib/swim-subscription";

const DAY_NAME_TO_INDEX: Record<string, number> = {
  dimanche: 0,
  lundi: 1,
  mardi: 2,
  mercredi: 3,
  jeudi: 4,
  vendredi: 5,
  samedi: 6,
};

/**
 * Checks if a date falls within any excluded period (Ramadan, Eid al-Fitr, Eid al-Adha).
 */
export function isDateExcluded(date: Date): boolean {
  const time = date.getTime();
  for (const period of DEFAULT_EXCLUDED_PERIODS) {
    if (time >= period.start.getTime() && time <= period.end.getTime()) {
      return true;
    }
  }
  return false;
}

/**
 * Normalizes a Date to UTC midnight for consistent database comparison.
 */
export function toMidnightUTC(date: Date): Date {
  const d = new Date(date);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0));
}

/**
 * Computes end time string (HH:MM) given a startTime string (HH:MM) and duration in minutes (default 60).
 */
export function computeEndTime(startTime: string | null | undefined, durationMinutes = 60): string {
  if (!startTime || !startTime.includes(":")) return "19:30";
  const parts = startTime.trim().split(":");
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (Number.isNaN(h) || Number.isNaN(m)) return "19:30";
  const totalMinutes = h * 60 + m + durationMinutes;
  const endH = Math.floor(totalMinutes / 60) % 24;
  const endM = totalMinutes % 60;
  return `${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}`;
}

// Every session is worth 60 minutes (see computeEndTime).
const HALF_SESSION_MS = 30 * 60 * 1000;
// Session times are Algeria local time: UTC+1 all year, whatever the server's own time zone.
const ALGERIA_OFFSET_MS = 60 * 60 * 1000;

/** Coaches may take attendance once half of the session has passed. */
export function attendanceOpensAt(session: { sessionDate: Date; startTime: string }): Date {
  const [h, m] = session.startTime.split(":").map(Number);
  const start = toMidnightUTC(session.sessionDate).getTime() + ((h || 0) * 60 + (m || 0)) * 60 * 1000 - ALGERIA_OFFSET_MS;
  return new Date(start + HALF_SESSION_MS);
}

/**
 * Extracts structured schedule metadata from a group's raw schedule string.
 * Example input: "Samedi 18:30 + Mercredi 18:30 • Azal"
 */
export function extractGroupScheduleMeta(schedule: string | null | undefined): {
  scheduleDays: string[];
  startTime: string;
  endTime: string;
  pool: string;
  slots: Array<{ day: string; time: string; endTime: string; location: string }>;
} {
  const slots = parseScheduleSlots(schedule || "");
  if (slots.length === 0) {
    return {
      scheduleDays: [],
      startTime: "18:00",
      endTime: "19:00",
      pool: "Piscine AQA",
      slots: [],
    };
  }

  const scheduleDays = Array.from(
    new Set(slots.map((s) => s.day).filter((d): d is string => Boolean(d)))
  );
  const firstTime = slots.find((s) => s.time)?.time || "18:00";
  const endTime = computeEndTime(firstTime, 60);
  const firstPool = slots.find((s) => s.location)?.location || "Piscine AQA";

  return {
    scheduleDays,
    startTime: firstTime,
    endTime,
    pool: firstPool,
    slots: slots.map((s) => ({
      day: s.day || "",
      time: s.time || firstTime,
      endTime: computeEndTime(s.time || firstTime, 60),
      location: s.location || firstPool,
    })),
  };
}

/** A substitute was asked for or named: the session must not be moved, reassigned or removed. */
const LIVE_REPLACEMENT = ["proposed", "accepted", "assigned"];

/** Upcoming sessions nobody has worked on yet, so they can still follow the group's coach and timetable. */
function untouchedSessionWhere(from: Date) {
  return {
    status: "scheduled",
    sessionDate: { gte: from },
    attendances: { none: {} },
    techReviews: { none: {} },
    replacements: { none: { status: { in: LIVE_REPLACEMENT } } },
  } satisfies Prisma.SwimSessionWhereInput;
}

/**
 * Brings the sessions of the given groups within [fromDate, toDate] in line with the ERP on-demand:
 * creates the missing ones, and moves untouched upcoming ones to the group's current coach, pool and
 * timetable. Fully idempotent, skips excluded periods (Ramadan/Eid), and requires zero cron/polling.
 */
export async function ensureSessions(
  groupIds: string[],
  fromDate: Date,
  toDate: Date
): Promise<void> {
  if (groupIds.length === 0) return;

  // Safety cap: max 31 days window per execution to protect compute quota
  const start = toMidnightUTC(fromDate);
  const end = toMidnightUTC(toDate);
  const maxSpanMs = 31 * 24 * 60 * 60 * 1000;
  if (end.getTime() - start.getTime() > maxSpanMs) {
    end.setTime(start.getTime() + maxSpanMs);
  }

  // Fetch groups, current active lead coaches, and all active coaches for legacy coachName fallback
  const today = toMidnightUTC(new Date());
  const [groups, allCoaches, existingSessions, untouchedSessions] = await Promise.all([
    prisma.swimGroup.findMany({
      where: {
        id: { in: groupIds },
        active: true,
      },
      include: {
        staff: {
          where: { role: "lead", endsOn: null },
          take: 1,
        },
      },
    }),
    prisma.coach.findMany({
      where: { active: true },
      select: { id: true, name: true },
    }),
    prisma.swimSession.findMany({
      where: {
        groupId: { in: groupIds },
        sessionDate: { gte: start, lte: end },
      },
      select: {
        groupId: true,
        sessionDate: true,
        startTime: true,
      },
    }),
    prisma.swimSession.findMany({
      where: { groupId: { in: groupIds }, ...untouchedSessionWhere(today) },
      select: {
        id: true,
        groupId: true,
        sessionDate: true,
        startTime: true,
        location: true,
        actualCoachId: true,
      },
    }),
  ]);

  const existingKeySet = new Set(
    existingSessions.map(
      (s) => `${s.groupId}|${s.sessionDate.toISOString().split("T")[0]}|${s.startTime}`
    )
  );

  const sessionEntriesToCreate: Array<{
    groupId: string;
    sessionDate: Date;
    startTime: string;
    location: string | null;
    plannedCoachId: string | null;
    actualCoachId: string | null;
    status: string;
  }> = [];

  const staleIds: string[] = [];
  const changes = new Map<string, { ids: string[]; data: Prisma.SwimSessionUncheckedUpdateManyInput }>();

  for (const group of groups) {
    const allSlots = parseScheduleSlots(group.schedule || "");
    const slots = allSlots.filter(
      (s) => s.time && DAY_NAME_TO_INDEX[(s.day || "").trim().toLowerCase()] !== undefined
    );
    // An unreadable timetable says nothing about which sessions are right: leave them alone.
    if (slots.length === 0) continue;

    let leadCoachId = group.staff[0]?.coachId || null;
    if (!leadCoachId && group.coachName) {
      const normalizedTarget = group.coachName.trim().toLowerCase();
      const matchedCoach = allCoaches.find((c) => {
        const cName = c.name.trim().toLowerCase();
        return (
          cName === normalizedTarget ||
          cName.startsWith(normalizedTarget) ||
          normalizedTarget.startsWith(cName)
        );
      });
      if (matchedCoach) {
        leadCoachId = matchedCoach.id;
      }
    }

    for (const s of untouchedSessions.filter((u) => u.groupId === group.id)) {
      const slot = slots.find(
        (x) =>
          x.time === s.startTime &&
          DAY_NAME_TO_INDEX[x.day.trim().toLowerCase()] === s.sessionDate.getUTCDay()
      );
      if (!slot) {
        // Today's session may already have taken place at the old time.
        // A slot that cannot be read may be this session's own.
        if (s.sessionDate > today && slots.length === allSlots.length) staleIds.push(s.id);
        continue;
      }
      // A coach name that matches nobody is not a reason to take the session away from its coach.
      const coachId = leadCoachId || !group.coachName ? leadCoachId : s.actualCoachId;
      const location = slot.location || s.location;
      if (coachId === s.actualCoachId && location === s.location) continue;
      const key = `${coachId}|${location}`;
      const change = changes.get(key) ?? {
        ids: [],
        data: { location, plannedCoachId: coachId, actualCoachId: coachId },
      };
      change.ids.push(s.id);
      changes.set(key, change);
    }

    // Iterate day-by-day from start to end
    const cursor = new Date(start);
    while (cursor <= end) {
      if (!isDateExcluded(cursor)) {
        const dayOfWeek = cursor.getUTCDay();
        const dateKey = cursor.toISOString().split("T")[0];

        for (const slot of slots) {
          if (!slot.day || !slot.time) continue;
          const targetDayIdx = DAY_NAME_TO_INDEX[slot.day.trim().toLowerCase()];
          if (targetDayIdx === dayOfWeek) {
            const compositeKey = `${group.id}|${dateKey}|${slot.time}`;
            if (!existingKeySet.has(compositeKey)) {
              existingKeySet.add(compositeKey);
              sessionEntriesToCreate.push({
                groupId: group.id,
                sessionDate: new Date(cursor),
                startTime: slot.time,
                location: slot.location || null,
                plannedCoachId: leadCoachId,
                actualCoachId: leadCoachId,
                status: "scheduled",
              });
            }
          }
        }
      }
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
  }

  // The conditions are checked again by the database: attendance may have arrived in between.
  if (staleIds.length > 0) {
    await prisma.swimSession.deleteMany({ where: { id: { in: staleIds }, ...untouchedSessionWhere(today) } });
  }
  for (const { ids, data } of changes.values()) {
    await prisma.swimSession.updateMany({ where: { id: { in: ids }, ...untouchedSessionWhere(today) }, data });
  }

  if (sessionEntriesToCreate.length > 0) {
    try {
      await prisma.swimSession.createMany({
        data: sessionEntriesToCreate,
        skipDuplicates: true,
      });
    } catch {
      // Fallback for database engines where skipDuplicates is not supported
      await Promise.all(
        sessionEntriesToCreate.map((entry) =>
          prisma.swimSession.upsert({
            where: {
              groupId_sessionDate_startTime: {
                groupId: entry.groupId,
                sessionDate: entry.sessionDate,
                startTime: entry.startTime,
              },
            },
            create: entry,
            update: {},
          })
        )
      );
    }
  }
}

