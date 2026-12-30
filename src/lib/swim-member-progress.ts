/**
 * Swimmer progress shared by the coach app (GET /api/coach/members/[id]) and the members app
 * (GET /api/members/swimmers/[id]/progress), so both show the same bars, badges and stage.
 * Moved unchanged from the coach route; src/app/api/coach/members/[id]/coach-member-profile.test.ts
 * guards that the coach output did not change.
 */
import {
  AQA_BIOMECHANICAL_DOMAINS,
  AQA_SUIVI_BADGES,
  aggregateSwimmerCumulativeBilan,
  computeSwimmerSuiviProgression,
  getSkillsForCategory,
} from "@/lib/swim-skills";
import { extractFirstName, parseScheduleSlots } from "@/lib/swim-groups";
import type { MemberProgressResponse, MemberWeekDay } from "@/lib/member-contract";

export function buildSkillLabelLookup(category: string): Map<string, string> {
  const map = new Map<string, string>();
  const catCatalog = getSkillsForCategory(category);
  for (const s of catCatalog.skills) {
    map.set(s.key, s.labelFr || s.label);
  }
  for (const domain of AQA_BIOMECHANICAL_DOMAINS) {
    for (const item of domain.items) {
      map.set(item.key, item.labelFr || item.label);
    }
  }
  return map;
}

/** One SwimTechReview row. Only skills, metrics, recommendedLevel and createdAt are required. */
export interface TechReviewRow {
  id?: string;
  memberId?: string;
  coachId?: string | null;
  sessionId?: string | null;
  kind?: string;
  skills: string | null;
  metrics: string | null;
  strengths?: string | null;
  improvements?: string | null;
  nextGoals?: string | null;
  recommendedLevel: string | null;
  createdAt: Date;
  coach?: { id: string; name: string } | null;
}

/** Parses one review's JSON into the shape the coach app has always received. */
export function shapeTechReview(
  r: TechReviewRow,
  ctx: { skillLabelMap: Map<string, string>; memberLevel: string }
) {
  const { skillLabelMap } = ctx;
  let parsedSkillsPayload: unknown = null;
  let rawMetrics: Array<{ key: string; value: number; unit: string }> = [];

  if (r.skills) {
    try {
      parsedSkillsPayload = JSON.parse(r.skills);
    } catch {
      parsedSkillsPayload = null;
    }
  }

  if (r.metrics) {
    try {
      const mParsed = JSON.parse(r.metrics);
      if (Array.isArray(mParsed)) {
        rawMetrics = mParsed;
      } else if (mParsed && typeof mParsed === "object") {
        const mObj = mParsed as Record<string, unknown>;
        if (Number(mObj.time25mSec || mObj.chrono25mFreestyle) > 0) {
          rawMetrics.push({
            key: "chrono25mFreestyle",
            value: Number(mObj.time25mSec || mObj.chrono25mFreestyle),
            unit: "s",
          });
        }
        if (Number(mObj.time50mSec || mObj.chrono50mFreestyle || mObj.record50m) > 0) {
          rawMetrics.push({
            key: "chrono50mFreestyle",
            value: Number(mObj.time50mSec || mObj.chrono50mFreestyle || mObj.record50m),
            unit: "s",
          });
        }
        if (Number(mObj.maxDistanceM || mObj.maxDistanceMeters || mObj.sessionVolumeMeters) > 0) {
          rawMetrics.push({
            key: "maxDistanceMeters",
            value: Number(mObj.maxDistanceM || mObj.maxDistanceMeters || mObj.sessionVolumeMeters),
            unit: "m",
          });
        }
      }
    } catch {
      rawMetrics = [];
    }
  }

  // Build unified skillsJson object with _meta for progression calculation
  const skillsJsonRecord: Record<string, unknown> = {};
  const normalizedSkillsList: Array<{
    key: string;
    skillKey: string;
    label: string;
    score: number;
  }> = [];

  if (Array.isArray(parsedSkillsPayload)) {
    for (const item of parsedSkillsPayload) {
      if (item && typeof item === "object") {
        const rec = item as Record<string, unknown>;
        const k = String(rec.key || rec.skillKey || "skill");
        if (k === "_meta") {
          skillsJsonRecord._meta = rec;
          continue;
        }
        const score = Math.max(1, Math.min(5, Number(rec.score) || 1));
        const label = String(rec.label || skillLabelMap.get(k) || k);
        normalizedSkillsList.push({ key: k, skillKey: k, label, score });
        skillsJsonRecord[k] = score;
      }
    }
  } else if (parsedSkillsPayload && typeof parsedSkillsPayload === "object") {
    const obj = parsedSkillsPayload as Record<string, unknown>;
    for (const [k, v] of Object.entries(obj)) {
      if (k === "_meta" && v && typeof v === "object") {
        skillsJsonRecord._meta = v;
        continue;
      }
      if (k === "bars" && v && typeof v === "object") {
        skillsJsonRecord.bars = v;
        continue;
      }
      if (k === "lastTouchedBar" && typeof v === "string") {
        skillsJsonRecord.lastTouchedBar = v;
        continue;
      }
      if (typeof v === "number" || typeof v === "string") {
        const score = Math.max(1, Math.min(5, Number(v) || 1));
        const label = skillLabelMap.get(k) || k;
        normalizedSkillsList.push({ key: k, skillKey: k, label, score });
        skillsJsonRecord[k] = score;
      } else if (v && typeof v === "object" && !Array.isArray(v)) {
        skillsJsonRecord[k] = v;
        const nested = v as Record<string, unknown>;
        for (const [subKey, subVal] of Object.entries(nested)) {
          const score = Math.max(1, Math.min(5, Number(subVal) || 1));
          const label = skillLabelMap.get(subKey) || subKey;
          normalizedSkillsList.push({
            key: subKey,
            skillKey: subKey,
            label,
            score,
          });
        }
      }
    }
  }

  const existingMeta =
    skillsJsonRecord._meta && typeof skillsJsonRecord._meta === "object"
      ? (skillsJsonRecord._meta as Record<string, unknown>)
      : {};

  const findMetricVal = (keys: string[]): number | null => {
    for (const m of rawMetrics) {
      if (keys.includes(m.key) && Number(m.value) > 0) {
        return Number(m.value);
      }
    }
    return null;
  };

  const matchedBadgeFromRecommended = r.recommendedLevel
    ? AQA_SUIVI_BADGES.find(
        (b) =>
          b.key.toLowerCase() === r.recommendedLevel?.toLowerCase() ||
          b.label.toLowerCase() === r.recommendedLevel?.toLowerCase()
      )
    : undefined;

  skillsJsonRecord._meta = {
    ...existingMeta,
    awardedBadgeKey:
      existingMeta.awardedBadgeKey || matchedBadgeFromRecommended?.key || null,
    recommendedLevel: existingMeta.recommendedLevel || r.recommendedLevel || null,
    chrono25mFreestyle:
      existingMeta.chrono25mFreestyle ??
      findMetricVal(["chrono25mFreestyle", "time25mSec", "time_25m_free"]),
    chrono50mFreestyle:
      existingMeta.chrono50mFreestyle ??
      existingMeta.record50m ??
      findMetricVal(["chrono50mFreestyle", "record50m", "time50mSec", "time_50m_free"]),
    maxDistanceMeters:
      existingMeta.maxDistanceMeters ??
      existingMeta.sessionVolumeMeters ??
      findMetricVal(["maxDistanceMeters", "sessionVolumeMeters", "maxDistanceM", "continuous_distance"]),
  };

  const revProg = computeSwimmerSuiviProgression(skillsJsonRecord, 1);
  const overallLevel =
    revProg.meta.recommendedLevel ||
    r.recommendedLevel ||
    revProg.badgeLabel ||
    ctx.memberLevel ||
    "Starter";
  const evaluatorNotes = revProg.meta.observation || r.strengths || "";

  return {
    id: r.id,
    memberId: r.memberId,
    coachId: r.coachId,
    coachName: r.coach?.name ?? "Coach AQA",
    sessionId: r.sessionId,
    kind: r.kind,
    skills: normalizedSkillsList,
    skillsJson: skillsJsonRecord,
    bars: revProg.bars,
    lastTouchedBar: revProg.lastTouchedBar,
    categoryAverages: revProg.categoryAverages,
    avgSkillScore: revProg.avgSkillScore,
    badgeKey: revProg.badgeKey,
    badgeLabel: revProg.badgeLabel,
    badgeAsset: revProg.badgeAsset,
    stageKey: revProg.stageKey,
    stageLabel: revProg.stageLabel,
    stageAsset: revProg.stageAsset,
    meta: revProg.meta,
    metrics: rawMetrics,
    generalNotes: evaluatorNotes,
    strengths: r.strengths,
    evaluatorNotes,
    improvements: r.improvements,
    nextGoals: r.nextGoals,
    recommendedLevel: overallLevel,
    overallLevel,
    createdAt: r.createdAt.toISOString(),
  };
}

export type ShapedTechReview = ReturnType<typeof shapeTechReview>;

/**
 * Current progression (from the newest review), cumulative bilan (all reviews) and every badge
 * unlocked so far. `shapedReviews` must be newest first.
 */
export function summarizeTechReviews(shapedReviews: ShapedTechReview[]) {
  const latestSkillsJson = shapedReviews[0]?.skillsJson ?? null;
  const progression = computeSwimmerSuiviProgression(
    latestSkillsJson,
    shapedReviews.length
  );

  const cumulativeBilan = aggregateSwimmerCumulativeBilan(
    shapedReviews.map((r) => ({
      skills: r.skillsJson,
      metrics: r.metrics,
      strengths: r.strengths,
    }))
  );

  // Combine unlocked badges across all historical reviews as well
  const allUnlockedSet = new Set<string>(progression.unlockedBadges);
  for (const rev of shapedReviews) {
    if (rev.badgeKey) {
      const bMatch = AQA_SUIVI_BADGES.find((b) => b.key === rev.badgeKey);
      if (bMatch) {
        for (const b of AQA_SUIVI_BADGES) {
          if (b.order <= bMatch.order) {
            allUnlockedSet.add(b.key);
          }
        }
      }
    }
  }
  const unlockedBadges = AQA_SUIVI_BADGES.filter((b) => allUnlockedSet.has(b.key)).map(
    (b) => b.key
  );

  const earnedBadges = AQA_SUIVI_BADGES.map((b) => ({
    ...b,
    unlocked: unlockedBadges.includes(b.key),
  }));

  return { progression, cumulativeBilan, unlockedBadges, earnedBadges };
}

function positive(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Best times (lowest) and longest distance (highest) across all reviews. */
export function bestReviewRecords(shapedReviews: ShapedTechReview[]): {
  chrono25mSec: number | null;
  chrono50mSec: number | null;
  maxDistanceMeters: number | null;
} {
  let chrono25mSec: number | null = null;
  let chrono50mSec: number | null = null;
  let maxDistanceMeters: number | null = null;

  for (const review of shapedReviews) {
    const meta = review.skillsJson._meta as Record<string, unknown> | undefined;
    const c25 = positive(meta?.chrono25mFreestyle);
    const c50 = positive(meta?.chrono50mFreestyle);
    const dist = positive(meta?.maxDistanceMeters);
    if (c25 !== null && (chrono25mSec === null || c25 < chrono25mSec)) chrono25mSec = c25;
    if (c50 !== null && (chrono50mSec === null || c50 < chrono50mSec)) chrono50mSec = c50;
    if (dist !== null && (maxDistanceMeters === null || dist > maxDistanceMeters)) maxDistanceMeters = dist;
  }

  return { chrono25mSec, chrono50mSec, maxDistanceMeters };
}

// ---------------------------------------------------------------------------
// Members app progress (read-only; the only coach text is the word written for the family)
// ---------------------------------------------------------------------------

const FRENCH_DAY_TO_KEY: Record<string, MemberWeekDay> = {
  lundi: "monday",
  mardi: "tuesday",
  mercredi: "wednesday",
  jeudi: "thursday",
  vendredi: "friday",
  samedi: "saturday",
  dimanche: "sunday",
};

/** "Samedi 18:00 + Mercredi 18:00 · Azal" -> day keys the app can translate. */
export function toMemberScheduleSlots(schedule: string | null | undefined) {
  return parseScheduleSlots(schedule || "")
    .filter((slot) => slot.day || slot.time)
    .map((slot) => ({
      day: FRENCH_DAY_TO_KEY[slot.day.toLowerCase()] ?? null,
      time: slot.time,
      location: slot.location,
    }));
}

/** Same rule as the coach app: late counts as present, everything else as absent. */
export function isPresentAttendance(status: string | null | undefined): boolean {
  const norm = (status || "").trim().toLowerCase();
  return norm === "present" || norm === "late";
}

// Since this day the coach app labels this field "visible sur le dossier membre" ("visible par la
// famille" since 2026-12-29). Words first written before it stay private.
const COACH_WORD_VISIBLE_SINCE = new Date("2026-11-10T00:00:00Z");

/**
 * The latest word the coach wrote for the family. Each review copies the previous word when the
 * coach leaves it alone, so the author and the day are those of the first review that has it.
 * `shaped` must be newest first.
 */
function latestCoachWord(
  shaped: ShapedTechReview[],
  coaches: Array<{ id: string; name: string }>
): MemberProgressResponse["coachWord"] {
  let text = "";
  let first: ShapedTechReview | null = null;
  for (const review of shaped) {
    const raw = (review.skillsJson._meta as Record<string, unknown> | undefined)?.wordFromCoach;
    const word = typeof raw === "string" ? raw.trim() : "";
    if (!word) continue;
    if (first && word !== text) break;
    text = word;
    first = review;
  }
  if (!first || new Date(first.createdAt) < COACH_WORD_VISIBLE_SINCE) return null;
  return {
    text,
    coachName: coaches.find((c) => c.id === first.coachId)?.name ?? null,
    date: first.createdAt,
  };
}

export interface MemberProgressInput {
  member: {
    id: string;
    swimId: string;
    fullName: string;
    category: string;
    level: string;
    photoUrl: string | null;
    attendances: Array<{
      status: string;
      session: { sessionDate: Date; startTime: string; group: { name: string } | null };
    }>;
    techReviews: TechReviewRow[];
  };
  groups: Array<{ id: string; name: string; level: string; schedule: string }>;
  attendanceCounts: Array<{ status: string; _count: { _all: number } }>;
  apneaPresenceCounts: Array<{ status: string; _count: { _all: number } }>;
  apneaRecordMax: Array<{ kind: string; _max: { value: number | null } }>;
  /** To name the author of the coach's word. */
  coaches?: Array<{ id: string; name: string }>;
  now?: Date;
}

/** Builds the members-app progress reply. Contains no technical observation, notes, phone or payments. */
export function buildMemberProgress(input: MemberProgressInput): MemberProgressResponse {
  const { member } = input;
  const skillLabelMap = buildSkillLabelLookup(member.category);
  const shaped = member.techReviews.map((r) =>
    shapeTechReview(r, { skillLabelMap, memberLevel: member.level })
  );
  const { progression, cumulativeBilan, unlockedBadges } = summarizeTechReviews(shaped);
  const best = bestReviewRecords(shaped);

  let present = 0;
  let absent = 0;
  let excused = 0;
  for (const row of [...input.attendanceCounts, ...input.apneaPresenceCounts]) {
    if (isPresentAttendance(row.status)) present += row._count._all;
    else if (row.status === "excused") excused += row._count._all;
    else absent += row._count._all;
  }
  const total = present + absent;

  const apneaMax = (kind: string) => {
    const value = input.apneaRecordMax.find((r) => r.kind === kind)?._max.value ?? null;
    return value !== null && value > 0 ? value : null;
  };

  return {
    swimmer: {
      id: member.id,
      swimId: member.swimId,
      fullName: member.fullName,
      firstName: extractFirstName(member.fullName),
      category: member.category,
      photoUrl: member.photoUrl ?? null,
    },
    groups: input.groups.map((g) => ({
      id: g.id,
      name: g.name,
      level: g.level,
      slots: toMemberScheduleSlots(g.schedule),
    })),
    stageKey: progression.stageKey,
    badgeKey: progression.badgeKey,
    unlockedBadgeKeys: unlockedBadges,
    bars: cumulativeBilan.bars,
    lastTouchedBar: cumulativeBilan.lastTouchedBar,
    reviewCount: shaped.length,
    lastReviewAt: member.techReviews[0]?.createdAt.toISOString() ?? null,
    coachWord: latestCoachWord(shaped, input.coaches ?? []),
    attendance: {
      present,
      absent,
      excused,
      total,
      rate: total > 0 ? Math.round((present / total) * 100) : null,
      recent: member.attendances.map((a) => ({
        date: a.session.sessionDate.toISOString().slice(0, 10),
        time: a.session.startTime,
        groupName: a.session.group?.name ?? null,
        // Apps installed before "excused" existed only accept these two values.
        status: isPresentAttendance(a.status) ? ("present" as const) : ("absent" as const),
        ...(a.status === "excused" ? { excused: true } : {}),
      })),
    },
    records: {
      chrono25mSec: best.chrono25mSec,
      chrono50mSec: best.chrono50mSec ?? cumulativeBilan.record50m,
      maxDistanceMeters: best.maxDistanceMeters,
      totalDistanceMeters: cumulativeBilan.totalDistanceMeters,
      apneaStaticSec: apneaMax("static"),
      apneaDynamicMeters: apneaMax("dynamic"),
    },
    generatedAt: (input.now ?? new Date()).toISOString(),
  };
}
