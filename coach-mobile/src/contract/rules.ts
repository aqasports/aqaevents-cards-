/** Pure rules of the session screen, kept apart from the UI so the web test run can cover them. */

interface ScannableSwimmer {
  memberId: string;
  swimId?: string | null;
  cardCode?: string | null;
  publicToken?: string | null;
}

/** A printed card holds a link (.../swim/card/<token>); older codes hold the id itself. */
export function findScannedSwimmer<T extends ScannableSwimmer>(rows: T[], data: string): T | undefined {
  const path = data.trim().split(/[?#]/)[0].replace(/\/+$/, "");
  const code = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  if (!code) return undefined;
  return rows.find((r) =>
    [r.publicToken, r.cardCode, r.swimId, r.memberId].some((v) => v?.toLowerCase() === code)
  );
}

interface EvaluationFields {
  bars: { basics: number; crawl: number; backstroke: number; breaststroke: number; butterfly: number };
  lastTouchedBar: string;
  badgeKey?: string | null;
  wordFromCoach: string;
  observation: string;
  sessionVolumeMeters: string;
  record50m: string;
  recordApnea: string;
  weightKg: string;
  heightCm: string;
  honorRequestType?: string | null;
}

/** True when the coach changed something worth saving as an evaluation. */
export function hasEvaluationChange(now: EvaluationFields, loaded: EvaluationFields): boolean {
  const snapshot = (v: EvaluationFields) =>
    JSON.stringify([
      v.bars.basics,
      v.bars.crawl,
      v.bars.backstroke,
      v.bars.breaststroke,
      v.bars.butterfly,
      v.lastTouchedBar,
      v.badgeKey ?? null,
      v.wordFromCoach.trim(),
      v.observation.trim(),
      v.sessionVolumeMeters.trim(),
      v.record50m.trim(),
      v.recordApnea.trim(),
      v.weightKg.trim(),
      v.heightCm.trim(),
      v.honorRequestType ?? null,
    ]);
  return snapshot(now) !== snapshot(loaded);
}

const SERVER_MESSAGES: Record<string, string> = {
  EMPTY_ATTENDANCE: "errors.empty_attendance",
  SESSION_NOT_READY_FOR_EVALUATION: "errors.session_not_ready",
  HONOR_BADGE_LOCKED: "errors.honor_locked",
};

/** Translation key for a server refusal code, or null to show the server's own text. */
export function serverMessageKey(code: unknown): string | null {
  return typeof code === "string" ? SERVER_MESSAGES[code] ?? null : null;
}

type Bars = EvaluationFields["bars"];

/** Same rule as the server: distance counts once the basics are started and a stroke is worked on. */
export function canHaveVolume(bars: Bars, lastTouchedBar: string): boolean {
  return (
    bars.basics >= 1 &&
    (lastTouchedBar !== "basics" ||
      bars.crawl > 0 ||
      bars.backstroke > 0 ||
      bars.breaststroke > 0 ||
      bars.butterfly > 0)
  );
}

/**
 * Only the bars the coach moved. A swimmer added from another group is shown at 0 because their real
 * scores are not on the phone: sending those zeros would erase them.
 */
export function changedBars(now: Bars, loaded: Bars | undefined): Partial<Bars> {
  if (!loaded) return now;
  return Object.fromEntries(
    Object.entries(now).filter(([key, value]) => value !== loaded[key as keyof Bars])
  ) as Partial<Bars>;
}
