import { MEMBER_WEEK_DAYS, type MemberGroupOption, type MemberSession, type MemberWeekDay } from "../contract";

const SESSION_MS = 60 * 60 * 1000;

/** The first session that has not ended, so a saved reply opened later still shows the right one. */
export function nextSession(upcoming: MemberSession[] | undefined, now: Date): MemberSession | null {
  return upcoming?.find((s) => new Date(s.startsAt).getTime() + SESSION_MS > now.getTime()) ?? null;
}

/** Whole days from the phone's date to "YYYY-MM-DD": 0 today, 1 tomorrow, negative in the past. */
export function daysUntil(date: string, now: Date): number {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((new Date(`${date}T00:00:00Z`).getTime() - today) / 86_400_000);
}

/** Sorts groups by their first session of the week, or by their session on `day` when one is chosen. */
export function slotOrder(slots: MemberGroupOption["slots"], day: MemberWeekDay | null): string {
  const keys = slots
    .filter((s) => !day || s.day === day)
    .map((s) => `${s.day ? MEMBER_WEEK_DAYS.indexOf(s.day) : 8} ${s.time.padStart(5, "0")}`);
  return keys.sort()[0] ?? "9";
}

export function absenceKey(swimmerId: string, session: MemberSession): string {
  return `${swimmerId}|${session.startsAt}|${session.groupName}`;
}
