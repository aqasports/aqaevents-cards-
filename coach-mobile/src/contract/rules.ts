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

interface TimedSession {
  sessionDate: string;
  startTime: string;
  endTime: string;
  isCompleted: boolean;
  isCancelled: boolean;
}

/**
 * The session the coach needs now, by the phone's own date and time: the one running (live), else the
 * next one of the week. Closed and cancelled sessions are skipped. When several run or start together,
 * the coach's own comes first.
 */
export function findCurrentSession<T extends TimedSession>(
  sessions: T[],
  now: Date,
  isMine: (session: T) => boolean
): { session: T; live: boolean } | null {
  const pad = (n: number) => String(n).padStart(2, "0");
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const clock = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const start = (s: T) => s.startTime.padStart(5, "0");
  // A session that ends after midnight runs until the end of the day.
  const end = (s: T) => (s.endTime.padStart(5, "0") > start(s) ? s.endTime.padStart(5, "0") : "24:00");
  const mineFirst = (a: T, b: T) => Number(isMine(b)) - Number(isMine(a));

  const open = sessions.filter((s) => !s.isCompleted && !s.isCancelled);
  const live = open
    .filter((s) => s.sessionDate === today && start(s) <= clock && clock < end(s))
    .sort((a, b) => mineFirst(a, b) || start(b).localeCompare(start(a)));
  if (live[0]) return { session: live[0], live: true };

  const at = (s: T) => `${s.sessionDate} ${start(s)}`;
  const upcoming = open
    .filter((s) => at(s) > `${today} ${clock}`)
    .sort((a, b) => at(a).localeCompare(at(b)) || mineFirst(a, b));
  return upcoming[0] ? { session: upcoming[0], live: false } : null;
}

/** Coaches whose groups the head coach wants to see; null shows every group. */
export type GroupScope = string[] | null;

/** Ticking the last coach off shows every group again: an empty app would look broken. */
export function toggleGroupScope(scope: GroupScope, coachId: string): GroupScope {
  if (!scope) return [coachId];
  const next = scope.includes(coachId) ? scope.filter((id) => id !== coachId) : [...scope, coachId];
  return next.length > 0 ? next : null;
}

/** Forgets chosen coaches who left the club; with nobody left, every group shows again. */
export function knownGroupScope(scope: GroupScope, coachIds: string[]): GroupScope {
  const known = scope?.filter((id) => coachIds.includes(id)) ?? [];
  return known.length > 0 ? known : null;
}

/**
 * Groups, sessions and swimmers of the chosen coaches. A session the head coach runs in person always
 * stays. Data saved by an older version has no coach ids: it is shown whole.
 */
export function applyGroupScope<
  G extends { id: string; coachIds?: string[] },
  S extends { groupId: string; actualCoachId?: string | null },
  M extends { groupId?: string | null; groupIds?: string[] },
>(
  data: { groups: G[]; sessions: S[]; swimmers: M[] },
  scope: GroupScope,
  myId: string
): { groups: G[]; sessions: S[]; swimmers: M[] } {
  if (!scope) return data;
  const groups = data.groups.filter((g) => !g.coachIds || g.coachIds.some((id) => scope.includes(id)));
  const shown = new Set(groups.map((g) => g.id));
  return {
    groups,
    sessions: data.sessions.filter((s) => shown.has(s.groupId) || s.actualCoachId === myId),
    swimmers: data.swimmers.filter((m) => (m.groupIds ?? [m.groupId ?? ""]).some((id) => shown.has(id))),
  };
}
