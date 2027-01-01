// AQA Swim Groups Domain Utilities
// Production-grade helpers for group naming, types, time slots, and solid tracking.
// Standard Western Arabic numerals only. No emojis.

import {
  getEffectiveMemberPaymentStatus,
  getStarterBillingCycles,
  isStarterFormula,
  type EffectivePaymentStatus,
} from "./swim-subscription";
import { termPaid } from "./swim-billing";

export type SwimGroupType = "G10" | "MAX5" | "indiv";

export const SWIM_GROUP_TYPES: readonly SwimGroupType[] = ["G10", "MAX5", "indiv"] as const;

export const SWIM_GROUP_DEFAULT_CAPACITIES: Record<SwimGroupType, number> = {
  G10: 10,
  MAX5: 5,
  indiv: 1,
};

export const FRENCH_DAYS = [
  "Lundi",
  "Mardi",
  "Mercredi",
  "Jeudi",
  "Vendredi",
  "Samedi",
  "Dimanche",
] as const;

export const FRENCH_MONTHS = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
] as const;

export type FrenchMonth = (typeof FRENCH_MONTHS)[number];

export function getCurrentFrenchMonth(): string {
  const now = new Date();
  return FRENCH_MONTHS[now.getMonth()];
}

export function normalizeMonth(monthStr?: string | null): string {
  if (!monthStr) return "";
  const cleaned = monthStr
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  for (const fm of FRENCH_MONTHS) {
    const normFm = fm
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    if (cleaned.includes(normFm)) {
      return normFm;
    }
  }

  return cleaned;
}

export const DEFAULT_SWIM_LOCATIONS = [
  "Azal",
  "Piscine Kouba",
  "Bassin 25m",
  "Piscine El Biar",
  "Piscine 1er Mai",
] as const;

export const SWIM_TIME_SLOTS = [
  "06:00",
  "06:30",
  "07:00",
  "07:30",
  "08:00",
  "08:30",
  "09:00",
  "09:30",
  "10:00",
  "10:30",
  "11:00",
  "11:30",
  "12:00",
  "12:30",
  "13:00",
  "13:30",
  "14:00",
  "14:30",
  "15:00",
  "15:30",
  "16:00",
  "16:30",
  "17:00",
  "17:30",
  "18:00",
  "18:30",
  "19:00",
  "19:30",
  "20:00",
  "20:30",
  "21:00",
  "21:30",
  "22:00",
] as const;

// ─── Swimmer Level Constants ──────────────────────────────────────────────────

export const SWIM_LEVELS = ["new_aqa", "old_aqa"] as const;
export type SwimLevel = (typeof SWIM_LEVELS)[number];

export const SWIM_LEVEL_LABELS: Record<string, string> = {
  new_aqa: "New AQA Member",
  old_aqa: "Old AQA Member",
  // Legacy values - backward compatible display
  beginner: "New AQA Member",
  intermediate: "Old AQA Member",
  advanced: "Old AQA Member",
};

/**
 * Returns a human-readable label for a swim level value.
 * Handles both new values (new_aqa, old_aqa) and legacy values
 * (beginner, intermediate, advanced) for backward compatibility.
 */
export function getSwimLevelLabel(level: string): string {
  return SWIM_LEVEL_LABELS[level] ?? level;
}

/**
 * Determines whether a swimmer level belongs to an "old member".
 * Platform rule: only old members ("old_aqa", "intermediate", "advanced")
 * are authorized to view group tables and cohort member names.
 */
export function isOldSwimMember(level: string | null | undefined): boolean {
  if (!level) return false;
  const l = level.toLowerCase().trim();
  return l === "old_aqa" || l === "intermediate" || l === "advanced";
}

// ─── Group Name Generation ────────────────────────────────────────────────────

/**
 * Generates group name according to specification:
 * (first three letters of french day name)
 * (space)
 * (time)
 * (space)
 * (7 first letters from coach name)
 * (space)
 * (4 first letters from loc name)
 *
 * Example: Lundi + 18:00 + Karim Benali + Azal -> "Lun 18:00 Karim B Azal"
 */
export function generateSwimGroupName(
  day?: string | null,
  time?: string | null,
  coachName?: string | null,
  locationName?: string | null
): string {
  const dayPart = day ? day.trim().slice(0, 3) : "";
  const timePart = time ? time.trim() : "";
  const coachPart = coachName ? coachName.trim().slice(0, 7) : "";
  const locPart = locationName ? locationName.trim().slice(0, 4) : "";

  return [dayPart, timePart, coachPart, locPart].filter(Boolean).join(" ");
}

/**
 * Generates a dual-slot group name for kids (enfants) groups that meet on two
 * different days per week.
 *
 * Format: "Sam 18:00+Mer 18:00 CoachNa Loca"
 * Example: Samedi 18:00 + Mercredi 18:00 + Karim Benali + Azal
 *          -> "Sam 18:00+Mer 18:00 Karim B Azal"
 */
export function generateKidsGroupName(
  day1?: string | null,
  time1?: string | null,
  day2?: string | null,
  time2?: string | null,
  coachName?: string | null,
  locationName?: string | null
): string {
  const d1 = day1 ? day1.trim().slice(0, 3) : "";
  const t1 = time1 ? time1.trim() : "";
  const d2 = day2 ? day2.trim().slice(0, 3) : "";
  const t2 = time2 ? time2.trim() : "";
  const coachPart = coachName ? coachName.trim().slice(0, 7) : "";
  const locPart = locationName ? locationName.trim().slice(0, 4) : "";

  const slot1 = [d1, t1].filter(Boolean).join(" ");
  const slot2 = [d2, t2].filter(Boolean).join(" ");
  const slotPart = slot2 ? `${slot1}+${slot2}` : slot1;

  return [slotPart, coachPart, locPart].filter(Boolean).join(" ");
}

/**
 * Builds a schedule string for storage.
 *
 * Single slot: "Samedi 18:00 · Azal"
 * Dual slot:   "Samedi 18:00 + Mercredi 18:00 · Azal"
 */
export function buildScheduleString(
  day1: string,
  time1: string,
  locationName: string,
  day2?: string | null,
  time2?: string | null
): string {
  const slot1 = `${day1} ${time1}`;
  if (day2 && time2) {
    return `${slot1} + ${day2} ${time2} · ${locationName}`;
  }
  return `${slot1} · ${locationName}`;
}

/**
 * Parses a schedule string into an array of day/time/location slot objects.
 * Returns 1 slot for standard groups, 2 slots for dual-day kids groups.
 *
 * Supports formats:
 *   "Samedi 18:00 · Azal"                    -> 1 slot
 *   "Samedi 18:00 + Mercredi 18:00 · Azal"   -> 2 slots
 *   Legacy plain text fallback for older records.
 */
export function parseScheduleSlots(
  schedule: string
): { day: string; time: string; location: string }[] {
  if (!schedule) return [{ day: "", time: "", location: "" }];

  // Extract location (everything after the last middle dot)
  const dotIdx = schedule.lastIndexOf("\u00b7");
  const rawLocation = dotIdx !== -1 ? schedule.slice(dotIdx + 1).trim() : "";
  const location =
    rawLocation === "Bassin Olympique" || rawLocation === "Piscine Olympique"
      ? "Azal"
      : rawLocation;
  const slotsPart = dotIdx !== -1 ? schedule.slice(0, dotIdx).trim() : schedule;

  function extractDayTime(part: string): { day: string; time: string } {
    let day = "";
    let time = "";
    for (const d of FRENCH_DAYS) {
      if (part.toLowerCase().includes(d.toLowerCase())) {
        day = d;
        break;
      }
    }
    const timeMatch = part.match(/\b([0-2]?[0-9]:[0-5][0-9])\b/);
    if (timeMatch) {
      time = timeMatch[1].padStart(5, "0");
    }
    return { day, time };
  }

  // Check for dual-slot: " + " surrounded by spaces between the two slots
  const plusMatch = slotsPart.match(/^(.+?)\s\+\s(.+)$/);
  if (plusMatch) {
    const slot1 = extractDayTime(plusMatch[1]);
    const slot2 = extractDayTime(plusMatch[2]);
    return [
      { ...slot1, location },
      { ...slot2, location },
    ];
  }

  // Single slot
  const single = extractDayTime(slotsPart);
  return [{ ...single, location }];
}

// ─── Solid Group Encoding ─────────────────────────────────────────────────────

const SOLID_TAG = "[SOLID]";

export function encodeSolidNotes(notes: string | null | undefined, isSolid: boolean): string | null {
  const raw = notes ?? "";
  const cleaned = raw.replace(SOLID_TAG, "").trim();
  if (isSolid) {
    return cleaned ? `${SOLID_TAG} ${cleaned}` : SOLID_TAG;
  }
  return cleaned.length > 0 ? cleaned : null;
}

export function decodeSolidNotes(notes: string | null | undefined): { isSolid: boolean; cleanNotes: string } {
  if (!notes) {
    return { isSolid: false, cleanNotes: "" };
  }
  const isSolid = notes.includes(SOLID_TAG);
  const cleanNotes = notes.replace(SOLID_TAG, "").trim();
  return { isSolid, cleanNotes };
}

// ─── Multi-Group Member Encoding ──────────────────────────────────────────────

const GROUPS_REGEX = /\[GROUPS:([^\]]+)\]/;
const GROUPS_REGEX_GLOBAL = /\[GROUPS:[^\]]+\]/g;

/**
 * Encodes an array of assigned group IDs into the member's notes field.
 * Safely preserves any other tags (such as [SOLID] or text notes).
 */
export function encodeMemberGroupIds(notes: string | null | undefined, groupIds: string[]): string | null {
  const raw = notes ?? "";
  const cleaned = raw.replace(GROUPS_REGEX_GLOBAL, "").trim();
  const validIds = Array.from(new Set(groupIds.map((id) => id?.trim()).filter(Boolean) as string[]));

  if (validIds.length === 0) {
    return cleaned.length > 0 ? cleaned : null;
  }

  const tag = `[GROUPS:${validIds.join(",")}]`;
  if (cleaned.length > 0) {
    return `${tag} ${cleaned}`;
  }
  return tag;
}

/**
 * Decodes all assigned group IDs for a member from their notes field and primary groupId.
 * Returns a unique ordered list of group IDs.
 *
 * When primaryGroupId is explicitly null or empty string, the member is unassigned/disassigned
 * and any leftover [GROUPS:...] tag in notes is treated as stale and ignored.
 * When primaryGroupId is non-empty, additional IDs from [GROUPS:...] are included only if
 * [GROUPS:...] also contains primaryGroupId (preventing stale tags after single-group transfers).
 */
export function decodeMemberGroupIds(notes: string | null | undefined, primaryGroupId?: string | null): string[] {
  if (primaryGroupId !== undefined) {
    const cleanPrimary = primaryGroupId ? primaryGroupId.trim() : "";
    if (!cleanPrimary) {
      return [];
    }

    const result: string[] = [cleanPrimary];
    if (notes) {
      const match = notes.match(GROUPS_REGEX);
      if (match && match[1]) {
        const parsedIds = match[1]
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        if (parsedIds.includes(cleanPrimary)) {
          for (const id of parsedIds) {
            if (!result.includes(id)) {
              result.push(id);
            }
          }
        }
      }
    }
    return result;
  }

  const result: string[] = [];
  if (notes) {
    const match = notes.match(GROUPS_REGEX);
    if (match && match[1]) {
      const parsedIds = match[1]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      for (const id of parsedIds) {
        if (!result.includes(id)) {
          result.push(id);
        }
      }
    }
  }

  return result;
}

/**
 * Resolves all groups a member belongs to, primary first, then the secondary ones from notes.
 */
export function resolveMemberGroups<G extends { id: string }>(
  member: { groupId: string | null; notes: string | null; group?: G | null },
  allGroups: G[]
): G[] {
  const groupIds = decodeMemberGroupIds(member.notes, member.groupId);
  if (groupIds.length === 0) return member.group ? [member.group] : [];

  const groupMap = new Map(allGroups.map((g) => [g.id, g]));
  if (member.group) groupMap.set(member.group.id, member.group);
  return groupIds.map((id) => groupMap.get(id)).filter((g): g is G => Boolean(g));
}

/** Swimmers per group who hold it as a second or third group; the database count only has the first. */
export function countSecondaryByGroup(
  members: Array<{ groupId: string | null; notes: string | null }>
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const m of members) {
    for (const id of decodeMemberGroupIds(m.notes, m.groupId)) {
      if (id !== m.groupId) counts[id] = (counts[id] || 0) + 1;
    }
  }
  return counts;
}

/** A swimmer's open groups folded into one entry, for list cells, CSV rows and messages. */
export function combinedGroup<
  G extends { id: string; name: string; schedule?: string; coachName?: string | null; active?: boolean },
>(member: { groupId?: string | null; notes?: string | null; group?: G | null }, allGroups: G[]): G | null {
  const open = resolveMemberGroups(
    { groupId: member.groupId ?? null, notes: member.notes ?? null, group: member.group },
    allGroups
  ).filter((g) => g.active !== false);
  if (member.groupId === null || open.length === 0) return null;
  if (open.length === 1) return open[0];
  return {
    ...open[0],
    name: open.map((g) => g.name).join(" + "),
    schedule: open.map((g) => g.schedule).filter(Boolean).join(" / "),
    coachName: joinCoachNames(open) || null,
  };
}

/** Archived groups are hidden on cards, unless the member has no other group. */
export function visibleGroups<G extends { active?: boolean }>(groups: G[]): G[] {
  const active = groups.filter((g) => g.active !== false);
  return active.length > 0 ? active : groups;
}

export function joinCoachNames(groups: Array<{ coachName?: string | null }>): string {
  return [...new Set(groups.map((g) => g.coachName).filter(Boolean))].join(" · ");
}

/**
 * Extracts only the first name (prénom) which is the first word before SPACE for privacy.
 */
export function extractFirstName(fullName?: string | null): string {
  if (!fullName) return "";
  const trimmed = fullName.trim();
  const spaceIdx = trimmed.indexOf(" ");
  if (spaceIdx === -1) return trimmed;
  return trimmed.substring(0, spaceIdx).trim();
}

// ─── Pool Paid Admin Label Encoding ──────────────────────────────────────────

export const POOL_PAID_TAG = "[POOLPAID]";

/**
 * Checks whether a member profile has been marked with the poolpaid label.
 * Production Rule: After the 1st of every month all poolpaid reset.
 * The system waits until we confirm a RealFinalPool (bordereau definitif)
 * to label the client as poolpaid.
 *
 * If targetMonth is omitted, defaults to the current active calendar month.
 * Any client without a confirmed RealFinalPool for the target month returns false.
 */
export function isMemberPoolPaid(notes?: string | null, targetMonth?: string): boolean {
  if (!notes) return false;
  if (!notes.includes("[POOLPAID")) return false;

  const effectiveMonth = targetMonth?.trim() || getCurrentFrenchMonth();
  const normEffective = normalizeMonth(effectiveMonth);
  if (!normEffective) return false;

  // Extract all [POOLPAID...] tags
  const matches = notes.matchAll(/\[POOLPAID(?::([^\]]+))?\]/g);

  for (const match of matches) {
    const recordedMonth = match[1]?.trim();
    if (!recordedMonth) {
      // Legacy naked [POOLPAID] tag without a month resets after the 1st of the month.
      // It does not label the client as poolpaid; the system waits for RealFinalPool confirmation.
      continue;
    }

    // Support comma/semicolon/slash separated months, e.g. [POOLPAID:Octobre,Novembre] or [POOLPAID:Novembre 2026]
    const candidates = recordedMonth
      .split(/[,;\/]/)
      .map((part) => part.trim())
      .filter(Boolean);

    const list = candidates.length > 0 ? candidates : [recordedMonth];
    for (const cand of list) {
      const normCand = normalizeMonth(cand);
      if (
        normCand === normEffective ||
        normEffective.includes(normCand) ||
        normCand.includes(normEffective)
      ) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Encodes or removes the [POOLPAID:Month] tag in member notes.
 * When isPoolPaid is true, adds confirmation for the given month (defaulting to current French month).
 * When isPoolPaid is false, removes the tag for the given month (or all poolpaid tags if no month given).
 * Safely preserves user notes and other tags ([SOLID], [DEBT:...], [GROUPS:...], [PERKS:...]).
 */
export function encodePoolPaidNotes(
  notes: string | null | undefined,
  isPoolPaid: boolean,
  month?: string
): string | null {
  const raw = notes ?? "";
  const effectiveMonth = month && month.trim().length > 0 ? month.trim() : (month === undefined ? "" : getCurrentFrenchMonth());
  const normEffective = effectiveMonth ? normalizeMonth(effectiveMonth) : "";

  // Collect existing months from any [POOLPAID:...] tags
  const existingMonths: string[] = [];
  const matches = raw.matchAll(/\[POOLPAID(?::([^\]]+))?\]/g);
  for (const match of matches) {
    if (match[1]) {
      const parts = match[1].split(/[,;\/]/).map((p) => p.trim()).filter(Boolean);
      for (const p of parts) {
        if (!existingMonths.some((em) => normalizeMonth(em) === normalizeMonth(p))) {
          existingMonths.push(p);
        }
      }
    }
  }

  // Clean all [POOLPAID...] tags from raw string
  const cleaned = raw.replace(/\[POOLPAID(?::[^\]]*)?\]/g, "").trim().replace(/\s{2,}/g, " ");

  if (!isPoolPaid) {
    if (normEffective) {
      // Remove only this specific month
      const remaining = existingMonths.filter((em) => normalizeMonth(em) !== normEffective);
      if (remaining.length === 0) {
        return cleaned.length > 0 ? cleaned : null;
      }
      const tag = `[POOLPAID:${remaining.join(",")}]`;
      return cleaned.length > 0 ? `${tag} ${cleaned}` : tag;
    }
    // Remove all poolpaid tags
    return cleaned.length > 0 ? cleaned : null;
  }

  // Adding poolpaid confirmation
  if (normEffective) {
    if (!existingMonths.some((em) => normalizeMonth(em) === normEffective)) {
      existingMonths.push(effectiveMonth);
    }
    const tag = `[POOLPAID:${existingMonths.join(",")}]`;
    return cleaned.length > 0 ? `${tag} ${cleaned}` : tag;
  }

  // Fallback when no month was specified
  const defaultMonth = getCurrentFrenchMonth();
  const defaultNorm = normalizeMonth(defaultMonth);
  if (!existingMonths.some((em) => normalizeMonth(em) === defaultNorm)) {
    existingMonths.push(defaultMonth);
  }
  const tag = `[POOLPAID:${existingMonths.join(",")}]`;
  return cleaned.length > 0 ? `${tag} ${cleaned}` : tag;
}

// ─── Swimmer Assignment & Debt Utilities ─────────────────────────────────────
// Rule: In AQA Swim, we wait payment only from clients assigned to a group.
// Non-assigned clients are NOT automatically linked to payment situation
// unless we explicitly set/add debt (ancien unsettled payment).

export const SWIM_DEBT_TAG_PREFIX = "[DEBT";

export interface ParsedSwimDebt {
  hasDebt: boolean;
  amount: number;
  reason: string;
}

/**
 * Checks whether a swimmer is assigned to at least one active group.
 */
export function isMemberAssignedToGroup(
  member:
    | {
        groupId?: string | null;
        effectiveGroup?: { id: string; active?: boolean } | null;
        effectivelyUnassigned?: boolean;
        groups?: Array<{ id: string; active?: boolean }>;
        group?: { id: string; active?: boolean } | null;
      }
    | null
    | undefined
): boolean {
  if (!member) return false;
  if (member.effectivelyUnassigned) return false;
  if (member.effectiveGroup && member.effectiveGroup.active !== false) return true;
  if (Array.isArray(member.groups) && member.groups.length > 0) {
    return member.groups.some((g) => g.active !== false);
  }
  if (member.group && member.group.active !== false) return true;
  if (member.groupId && member.groupId.trim().length > 0) return true;
  return false;
}

/**
 * Parses [DEBT:amount:reason] or [DEBT:amount] from member notes.
 */
export function parseDebtFromNotes(notes?: string | null): ParsedSwimDebt {
  if (!notes || !notes.includes("[DEBT")) {
    return { hasDebt: false, amount: 0, reason: "" };
  }

  // Matches [DEBT:5000:Reason text here] or [DEBT:5000] or [DEBT]
  const match = notes.match(/\[DEBT(?::(\d+)(?::([^\]]*))?)?\]/);
  if (!match) {
    return { hasDebt: false, amount: 0, reason: "" };
  }

  const rawAmount = match[1] ? parseInt(match[1], 10) : 0;
  const reason = match[2]?.trim() || "";
  return {
    hasDebt: true,
    amount: isNaN(rawAmount) ? 0 : rawAmount,
    reason,
  };
}

/**
 * Encodes [DEBT:amount:reason] into member notes without corrupting other tags.
 */
export function encodeDebtInNotes(
  notes: string | null | undefined,
  amount: number,
  reason?: string | null
): string {
  const raw = notes ?? "";
  const cleaned = raw.replace(/\[DEBT(?::[^\]]*)?\]/g, "").trim().replace(/\s{2,}/g, " ");
  const cleanReason = (reason || "").replace(/[\[\]]/g, "").trim();
  const safeAmount = Math.max(0, Math.round(amount));
  const tag = cleanReason
    ? `[DEBT:${safeAmount}:${cleanReason}]`
    : `[DEBT:${safeAmount}]`;

  if (cleaned.length > 0) {
    return `${tag} ${cleaned}`;
  }
  return tag;
}

/**
 * Removes [DEBT...] tag from member notes.
 */
export function removeDebtFromNotes(notes: string | null | undefined): string | null {
  if (!notes) return null;
  const cleaned = notes.replace(/\[DEBT(?::[^\]]*)?\]/g, "").trim().replace(/\s{2,}/g, " ");
  return cleaned.length > 0 ? cleaned : null;
}

/** The price a renewal of the same length may reuse. 0 when it also holds an old debt: use the official price. */
export function renewablePriceDA(member: {
  priceDA?: number | null;
  notes?: string | null;
  duration?: string | null;
  formula?: string | null;
}): number {
  // A monthly price never holds the old debt.
  const holdsDebt = parseDebtFromNotes(member.notes).hasDebt && !isStarterFormula(member.duration, member.formula);
  return holdsDebt ? 0 : member.priceDA ?? 0;
}

export interface MemberPaymentSituation {
  isAssigned: boolean;
  isLinkedToPayment: boolean;
  isDebtOnly: boolean;
  effectivePriceDA: number;
  totalPaid: number;
  debt: number;
  hasDebt: boolean;
  debtDetails: ParsedSwimDebt;
  effectivePaymentStatus: EffectivePaymentStatus;
  isAfterCutoff: boolean;
  isNextMonthPaid: boolean;
  sidePocketDA?: number;
  linkedEventCard?: string | null;
  currentDueMonthKey?: string;
  currentDueMonthLabel?: string;
  nextUpcomingMonthKey?: string;
  nextUpcomingMonthLabel?: string;
}

/**
 * Calculates whether a member is in the payment situation, their effective tariff,
 * their balance, and their effective payment status (including the Starter 25th cutoff rule).
 *
 * Rules:
 * 1. Assigned clients to a group are automatically linked to payment situation.
 *    For Starter (1m) subscribers who have reached/crossed the 25th cutoff without paying
 *    for the renewal month, effectivePaymentStatus becomes "unpaid" and debt reflects the
 *    unpaid monthly renewal tariff.
 * 2. Non-assigned clients are NOT automatically linked to payment situation
 *    UNLESS an explicit debt is set (ancien unsettled payment).
 */
export function getMemberPaymentSituation(
  member: {
    groupId?: string | null;
    effectiveGroup?: { id: string; active?: boolean } | null;
    effectivelyUnassigned?: boolean;
    groups?: Array<{ id: string; active?: boolean }>;
    group?: { id: string; active?: boolean } | null;
    duration?: string | null;
    formula?: string | null;
    paymentStatus?: string | null;
    dateOfStart?: Date | string | null;
    subscriptionStart?: Date | string | null;
    subscriptionEnd?: Date | string | null;
    notes?: string | null;
    priceDA?: number;
    payments?: Array<{ id?: string; amount: number; notes?: string | null; paidAt?: Date | string | null }>;
  } | null | undefined,
  referenceDate: Date = new Date()
): MemberPaymentSituation {
  if (!member) {
    return {
      isAssigned: false,
      isLinkedToPayment: false,
      isDebtOnly: false,
      effectivePriceDA: 0,
      totalPaid: 0,
      debt: 0,
      hasDebt: false,
      debtDetails: { hasDebt: false, amount: 0, reason: "" },
      effectivePaymentStatus: "unpaid",
      isAfterCutoff: false,
      isNextMonthPaid: false,
    };
  }

  const isAssigned = isMemberAssignedToGroup(member);
  const debtDetails = parseDebtFromNotes(member.notes);
  const totalPaid = termPaid(member.payments, member.notes);

  // Case 1: Assigned to a group -> automatically linked to payment situation
  if (isAssigned) {
    const effectivePriceDA = member.priceDA ?? 0;
    const isStarter = isStarterFormula(member.duration, member.formula);

    if (isStarter) {
      const eff = getEffectiveMemberPaymentStatus(member, referenceDate);
      const billing = getStarterBillingCycles(member, referenceDate);
      const ancientDebt = debtDetails.hasDebt ? debtDetails.amount : 0;

      if (eff.isAfterCutoff) {
        if (eff.isNextMonthPaid) {
          return {
            isAssigned: true,
            isLinkedToPayment: true,
            isDebtOnly: false,
            effectivePriceDA,
            totalPaid,
            debt: ancientDebt,
            hasDebt: ancientDebt > 0,
            debtDetails,
            effectivePaymentStatus: "paid",
            isAfterCutoff: true,
            isNextMonthPaid: true,
            sidePocketDA: billing.sidePocketDA,
            linkedEventCard: billing.linkedEventCard,
            currentDueMonthKey: billing.currentDueMonthKey,
            currentDueMonthLabel: billing.currentDueMonthLabel,
            nextUpcomingMonthKey: billing.nextUpcomingMonthKey,
            nextUpcomingMonthLabel: billing.nextUpcomingMonthLabel,
          };
        }
        const renewalPaid = eff.nextMonthAmount || 0;
        const monthlyTariff = effectivePriceDA > 0 ? effectivePriceDA : 7800;
        const debt = Math.max(0, monthlyTariff - renewalPaid) + ancientDebt;
        return {
          isAssigned: true,
          isLinkedToPayment: true,
          isDebtOnly: false,
          effectivePriceDA,
          totalPaid,
          debt,
          hasDebt: debt > 0 || eff.effectiveStatus !== "paid",
          debtDetails,
          effectivePaymentStatus: eff.effectiveStatus,
          isAfterCutoff: true,
          isNextMonthPaid: false,
          sidePocketDA: billing.sidePocketDA,
          linkedEventCard: billing.linkedEventCard,
          currentDueMonthKey: billing.currentDueMonthKey,
          currentDueMonthLabel: billing.currentDueMonthLabel,
          nextUpcomingMonthKey: billing.nextUpcomingMonthKey,
          nextUpcomingMonthLabel: billing.nextUpcomingMonthLabel,
        };
      }

      const debt = billing.totalDebtDA + ancientDebt;
      const effectivePaymentStatus: EffectivePaymentStatus =
        debt === 0 && (totalPaid > 0 || eff.effectiveStatus === "paid")
          ? "paid"
          : totalPaid > 0 && debt > 0
          ? "partial"
          : eff.effectiveStatus;
      return {
        isAssigned: true,
        isLinkedToPayment: true,
        isDebtOnly: false,
        effectivePriceDA,
        totalPaid,
        debt,
        hasDebt: debt > 0,
        debtDetails,
        effectivePaymentStatus,
        isAfterCutoff: false,
        isNextMonthPaid: eff.isNextMonthPaid,
        sidePocketDA: billing.sidePocketDA,
        linkedEventCard: billing.linkedEventCard,
        currentDueMonthKey: billing.currentDueMonthKey,
        currentDueMonthLabel: billing.currentDueMonthLabel,
        nextUpcomingMonthKey: billing.nextUpcomingMonthKey,
        nextUpcomingMonthLabel: billing.nextUpcomingMonthLabel,
      };
    }

    const debt = Math.max(0, effectivePriceDA - totalPaid);
    const rawStatus = (member.paymentStatus || "unpaid").toLowerCase().trim();
    const effectivePaymentStatus: EffectivePaymentStatus =
      effectivePriceDA > 0
        ? debt === 0 && (totalPaid >= effectivePriceDA || rawStatus === "paid")
          ? "paid"
          : totalPaid > 0 || rawStatus === "partial"
          ? "partial"
          : "unpaid"
        : rawStatus === "paid"
        ? "paid"
        : rawStatus === "partial"
        ? "partial"
        : "unpaid";

    return {
      isAssigned: true,
      isLinkedToPayment: true,
      isDebtOnly: false,
      effectivePriceDA,
      totalPaid,
      debt,
      hasDebt: debt > 0,
      debtDetails,
      effectivePaymentStatus,
      isAfterCutoff: false,
      isNextMonthPaid: false,
    };
  }

  // Case 2: Non-assigned client
  // Only linked to payment situation if explicit debt is set (ancien unsettled payment)
  const hasExplicitDebt = debtDetails.hasDebt;

  if (hasExplicitDebt) {
    const debtAmount = debtDetails.amount > 0 ? debtDetails.amount : (member.priceDA || 0);
    const debt = Math.max(0, debtAmount - totalPaid);
    return {
      isAssigned: false,
      isLinkedToPayment: true,
      isDebtOnly: true,
      effectivePriceDA: debtAmount,
      totalPaid,
      debt,
      hasDebt: debt > 0,
      debtDetails,
      effectivePaymentStatus: debt === 0 ? "paid" : totalPaid > 0 ? "partial" : "unpaid",
      isAfterCutoff: false,
      isNextMonthPaid: false,
    };
  }

  // Unassigned without explicit debt -> NOT linked to payment situation
  return {
    isAssigned: false,
    isLinkedToPayment: false,
    isDebtOnly: false,
    effectivePriceDA: 0,
    totalPaid,
    debt: 0,
    hasDebt: false,
    debtDetails,
    effectivePaymentStatus: "unpaid",
    isAfterCutoff: false,
    isNextMonthPaid: false,
  };
}

/**
 * Computes remaining places for a single swim group.
 * Ensures result is never negative (overbooked group yields 0 remaining places).
 */
export function calculateGroupRemainingPlaces(
  capacity?: number | null,
  swimmersCount?: number | null
): number {
  const safeCapacity = capacity && capacity > 0 ? capacity : 10;
  const count = swimmersCount && swimmersCount > 0 ? swimmersCount : 0;
  return Math.max(0, safeCapacity - count);
}

/**
 * Computes the total remaining places across active swim groups.
 */
export function calculateTotalRemainingPlaces(
  groups: Array<{ active: boolean; capacity?: number | null; _count?: { swimmers: number } | null }>
): number {
  return groups
    .filter((g) => g.active)
    .reduce((acc, g) => acc + calculateGroupRemainingPlaces(g.capacity, g._count?.swimmers), 0);
}



