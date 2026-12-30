import type { MemberProgressResponse, MemberSession } from "../contract";
import { absenceKey } from "../state/sessions";

const HOUR_MS = 60 * 60 * 1000;
const EARLIEST_HOUR = 8;
const RENEWAL_DAYS_BEFORE = 3;

export type Reminder = { id: string; at: Date; swimmerId: string } & (
  | { kind: "session"; session: MemberSession }
  | { kind: "renewal"; validUntil: string }
);

/**
 * What this phone should remind about for one swimmer: each known session 2 hours before (at 19:00 the
 * evening before when that would ring before 8:00), and the plan's end once, 3 days before at 18:00.
 */
export function planReminders(progress: MemberProgressResponse, absences: string[], now: Date): Reminder[] {
  const swimmerId = progress.swimmer.id;
  const plan: Reminder[] = [];

  for (const session of progress.upcoming ?? []) {
    const key = absenceKey(swimmerId, session);
    if (absences.includes(key)) continue;
    const at = new Date(new Date(session.startsAt).getTime() - 2 * HOUR_MS);
    if (at.getHours() < EARLIEST_HOUR) {
      at.setDate(at.getDate() - 1);
      at.setHours(19, 0, 0, 0);
    }
    plan.push({ id: `session|${key}`, at, swimmerId, kind: "session", session });
  }

  const validUntil = progress.card?.validUntil;
  if (validUntil) {
    const at = new Date(`${validUntil}T18:00:00`);
    at.setDate(at.getDate() - RENEWAL_DAYS_BEFORE);
    plan.push({ id: `renewal|${swimmerId}|${validUntil}`, at, swimmerId, kind: "renewal", validUntil });
  }

  return plan.filter((r) => r.at > now);
}
