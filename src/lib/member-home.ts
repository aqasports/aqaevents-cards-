/** What the members app shows on Home and in the card wallet: group status, sessions to come, card. */
import QRCode from "qrcode";
import { matchGroupCoaches } from "@/lib/coach-rbac";
import { coachThreadsEnabled } from "@/lib/member-chat";
import { MEMBER_WEEK_DAYS, type MemberCard, type MemberSession } from "@/lib/member-contract";
import { decodeMemberGroupIds, getMemberPaymentSituation } from "@/lib/swim-groups";
import { toMemberScheduleSlots } from "@/lib/swim-member-progress";
import { getCardTier } from "@/lib/swim-pricing";
import { isDateExcluded, toMidnightUTC } from "@/lib/swim-sessions";
import { getEffectiveSubscriptionEnd } from "@/lib/swim-subscription";

const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_MS = 60 * 60 * 1000;
// Algeria is UTC+1 all year.
const ALGIERS_OFFSET_MS = 60 * 60 * 1000;
// Long enough to reach past Ramadan and Eid, when there are no sessions.
const LOOKAHEAD_DAYS = 60;
const MAX_SESSIONS = 6;

/** "none" without a group: many swimmers are marked "proposed" before staff has placed them anywhere. */
export function memberGroupStatus(member: {
  groupStatus: string;
  groupId: string | null;
  notes: string | null;
}): string {
  return decodeMemberGroupIds(member.notes, member.groupId).length > 0 ? member.groupStatus : "none";
}

export function algiersToday(now: Date = new Date()): Date {
  return toMidnightUTC(new Date(now.getTime() + ALGIERS_OFFSET_MS));
}

export interface SessionGroup {
  id: string;
  name: string;
  schedule: string;
  active: boolean;
  coachName: string | null;
  staff: Array<{ coachId: string; role: string }>;
}

/**
 * The next sessions from the groups' timetables, without the cancelled ones and the Ramadan / Eid
 * break. Read-only: session rows are only created when a coach opens the coach app.
 */
export function upcomingSessions(params: {
  groups: SessionGroup[];
  cancelled: Array<{ groupId: string; sessionDate: Date; startTime: string }>;
  coaches: Array<{ id: string; name: string }>;
  now?: Date;
}): MemberSession[] {
  const now = params.now ?? new Date();
  const today = algiersToday(now);
  const cancelled = new Set(
    params.cancelled.map((c) => `${c.groupId}|${c.sessionDate.toISOString().slice(0, 10)}|${c.startTime}`)
  );
  const groups = params.groups
    .filter((g) => g.active)
    .map((g) => {
      const matched = matchGroupCoaches(g, params.coaches);
      const lead = matched.find((c) => g.staff.some((s) => s.role === "lead" && s.coachId === c.id)) ?? matched[0];
      return {
        id: g.id,
        name: g.name,
        slots: toMemberScheduleSlots(g.schedule),
        coachName: g.coachName?.trim() || lead?.name || null,
        coachId: coachThreadsEnabled() ? lead?.id ?? null : null,
      };
    });

  const sessions: MemberSession[] = [];
  for (let i = 0; i < LOOKAHEAD_DAYS && sessions.length < MAX_SESSIONS; i++) {
    const day = new Date(today.getTime() + i * DAY_MS);
    if (isDateExcluded(day)) continue;
    const weekDay = MEMBER_WEEK_DAYS[(day.getUTCDay() + 6) % 7];
    const date = day.toISOString().slice(0, 10);
    const ofDay: MemberSession[] = [];
    for (const group of groups) {
      for (const slot of group.slots) {
        if (slot.day !== weekDay || !slot.time || cancelled.has(`${group.id}|${date}|${slot.time}`)) continue;
        const startsAt = new Date(`${date}T${slot.time}:00Z`).getTime() - ALGIERS_OFFSET_MS;
        // A typing mistake in a timetable (29:00) must not break the whole reply.
        if (Number.isNaN(startsAt) || startsAt + SESSION_MS <= now.getTime()) continue;
        ofDay.push({
          startsAt: new Date(startsAt).toISOString(),
          date,
          time: slot.time,
          location: slot.location,
          groupName: group.name,
          coachName: group.coachName,
          coachId: group.coachId,
        });
      }
    }
    sessions.push(...ofDay.sort((a, b) => a.startsAt.localeCompare(b.startsAt)));
  }
  return sessions.slice(0, MAX_SESSIONS);
}

/** Large enough to stay sharp full screen on a phone. */
export function cardQr(url: string): Promise<string> {
  return QRCode.toDataURL(url, { width: 600, margin: 1 });
}

/** Same plan, end date and payment rules as the public card page (src/app/swim/card/[token]/page.tsx). */
export async function buildMemberCard(
  member: NonNullable<Parameters<typeof getMemberPaymentSituation>[0]>,
  card: { publicToken: string; status: string } | null
): Promise<MemberCard> {
  const end = getEffectiveSubscriptionEnd(member);
  const situation = getMemberPaymentSituation({ ...member, subscriptionEnd: end });
  return {
    tier: getCardTier(member.formula, member.duration, situation.isAssigned).tierId,
    validUntil: situation.isAssigned ? end.toISOString().slice(0, 10) : null,
    paymentStatus: situation.isLinkedToPayment ? situation.effectivePaymentStatus : null,
    // This exact address is what the coach app and the printed cards use.
    qrDataUrl:
      card?.status === "active" ? await cardQr(`https://aqasports.com/swim/card/${card.publicToken}`) : null,
  };
}
