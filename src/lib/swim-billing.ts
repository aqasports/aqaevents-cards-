/**
 * Rules shared by everything that writes a swimmer's balance.
 *
 * A term is a new paying period opened by an upgrade or a renewal. It is recorded in the
 * swimmer notes as [TERM:start:priorDA:previousStart:recordedAt], where priorDA is the money
 * that belongs to earlier terms. The last tag is the current term.
 */
import { calculateSwimPrice } from "./swim-pricing";

export interface BillingPayment {
  amount?: number | null;
  notes?: string | null;
}

export function usedSidePocket(notes?: string | null): number {
  return Number(/\[USED_SIDE_POCKET:(\d+)\]/.exec(notes || "")?.[1] || 0);
}

/** What a payment covers toward a tariff: cash plus pocket money. A deposit covers nothing yet. */
export function tariffCredit(payment: BillingPayment): number {
  if (/\[SIDE_POCKET_DEPOSIT:\d+\]/.test(payment.notes || "")) return 0;
  return (payment.amount || 0) + usedSidePocket(payment.notes);
}

export function totalCredit(payments?: BillingPayment[] | null): number {
  return (payments ?? []).reduce((sum, p) => sum + tariffCredit(p), 0);
}

export function paidMonthKey(notes?: string | null): string | null {
  return /\[(?:NEXT_MONTH|MONTH):(\d{4}-\d{2})\]/.exec(notes || "")?.[1] ?? null;
}

// ─── Term markers ─────────────────────────────────────────────────────────────

export type TermTransitionKind = "upgrade" | "renewal";

export interface TermMarker {
  start: string;
  priorDA: number;
  previousStart: string;
  recordedAt: number;
  previousDuration?: string;
  previousPriceDA?: number;
  previousEnd?: string;
  kind?: TermTransitionKind;
}

const TERM_RE =
  /\[TERM:(\d{4}-\d{2}-\d{2}):(\d+):(\d{4}-\d{2}-\d{2}):(\d+)(?::(1m|3m|6m|9m):(\d+):(\d{4}-\d{2}-\d{2}):(upgrade|renewal))?\]/g;

const encodeTerm = (t: TermMarker) => {
  const base = `${t.start}:${t.priorDA}:${t.previousStart}:${t.recordedAt}`;
  if (
    t.previousDuration &&
    /^(?:1m|3m|6m|9m)$/.test(t.previousDuration) &&
    t.previousPriceDA !== undefined &&
    t.previousEnd &&
    /^\d{4}-\d{2}-\d{2}$/.test(t.previousEnd) &&
    t.kind
  ) {
    return `[TERM:${base}:${t.previousDuration}:${Math.max(0, Math.round(t.previousPriceDA))}:${t.previousEnd}:${t.kind}]`;
  }
  return `[TERM:${base}]`;
};

export function parseTermMarkers(notes?: string | null): TermMarker[] {
  return [...(notes || "").matchAll(TERM_RE)].map((m) => ({
    start: m[1]!,
    priorDA: Number(m[2]),
    previousStart: m[3]!,
    recordedAt: Number(m[4]),
    ...(m[5] && m[6] && m[7] && m[8]
      ? {
          previousDuration: m[5],
          previousPriceDA: Number(m[6]),
          previousEnd: m[7],
          kind: m[8] as TermTransitionKind,
        }
      : {}),
  }));
}

/** Resolves nominal months (1, 3, 6, 9) from duration code or formula name. */
export function resolveDurationMonths(duration?: string | null, formula?: string | null): 1 | 3 | 6 | 9 {
  const d = (duration || "").toLowerCase().trim();
  const f = (formula || "").toLowerCase().trim();
  if (d === "1m" || d.includes("starter") || f.includes("starter")) return 1;
  if (d === "9m" || f.includes("diamond") || f.includes("diamant") || f.includes("econom")) return 9;
  if (d === "6m" || f.includes("gold") || f.includes("recommand")) return 6;
  if (d === "3m" || f.includes("silver") || f.includes("decouvert") || f.includes("découvert")) return 3;
  return 3;
}

/** Resolves canonical duration code ("1m" | "3m" | "6m" | "9m"). */
export function normalizeDurationCode(duration?: string | null, formula?: string | null): "1m" | "3m" | "6m" | "9m" {
  return `${resolveDurationMonths(duration, formula)}m` as "1m" | "3m" | "6m" | "9m";
}

export function currentTerm(notes?: string | null): TermMarker | null {
  return parseTermMarkers(notes).at(-1) ?? null;
}

export function appendTermMarker(notes: string | null | undefined, marker: TermMarker): string {
  return [(notes || "").trim(), encodeTerm(marker)].filter(Boolean).join(" | ");
}

/** Rewrites each marker through `change`; returning null removes it. */
export function mapTermMarkers(
  notes: string | null | undefined,
  change: (marker: TermMarker) => TermMarker | null
): string {
  let index = 0;
  const markers = parseTermMarkers(notes);
  return (notes || "")
    .replace(TERM_RE, () => {
      const next = change(markers[index++]!);
      return next ? encodeTerm(next) : "";
    })
    .replace(/\|\s*(?=\|)/g, "")
    .replace(/^\s*\|\s*|\s*\|\s*$/g, "")
    .trim();
}

/** Money received for the current term. */
export function termPaid(payments: BillingPayment[] | null | undefined, notes?: string | null): number {
  return Math.max(0, totalCredit(payments) - (currentTerm(notes)?.priorDA ?? 0));
}

// ─── Price from the real groups ───────────────────────────────────────────────

/** "2x G10 + MAX5 Silver (3m)" -> ["G10", "G10", "MAX5"]. Names that are not group levels are skipped. */
export function formulaToLevels(formula?: string | null): string[] {
  return (formula || "")
    .replace(/\([^)]*\)/g, "")
    .split("+")
    .flatMap((part) => {
      const times = Number(/(\d)\s*x/i.exec(part)?.[1] || 1);
      const level = /max/i.test(part) ? "MAX5" : /indiv/i.test(part) ? "INDIVID" : /g10/i.test(part) ? "G10" : null;
      return level ? Array<string>(times).fill(level) : [];
    });
}

export function swimPriceFor(input: {
  category?: string | null;
  levels: string[];
  duration?: string | null;
  formula?: string | null;
}): number {
  const category = input.category || "homme";
  // Kids and apnea tariffs depend on the formula name and duration, not on group levels.
  if (/^(enfants|apnea|apnee)$/i.test(category)) {
    return calculateSwimPrice({ category, groupType: input.formula, duration: input.duration });
  }
  const levels = input.levels.length ? input.levels : ["G10"];
  return calculateSwimPrice({ category, groupTypes: levels, duration: input.duration });
}

// ─── Hand edited notes ────────────────────────────────────────────────────────

const SYSTEM_TAG_RE = /\[(?:SIDE_POCKET|TERM|PERKS|AQA_EVENT_CARD|NEXT_MONTH_PAID):[^\]]*\]/g;

/** Screens send the whole notes field back, so the stored system tags always win. */
export function keepSystemTags(submitted: string | null | undefined, stored: string | null | undefined): string | null {
  const text = (submitted || "")
    .replace(SYSTEM_TAG_RE, "")
    .replace(/\|\s*(?=\|)/g, "")
    .replace(/^\s*\|\s*|\s*\|\s*$/g, "")
    .trim();
  const merged = [text, ...((stored || "").match(SYSTEM_TAG_RE) ?? [])].filter(Boolean).join(" | ");
  return merged || null;
}
