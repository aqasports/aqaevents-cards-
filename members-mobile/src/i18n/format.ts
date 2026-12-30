import { MEMBER_WEEK_DAYS, type MemberGroupOption } from "../contract";

type Translate = (key: string, params?: Record<string, string | number>) => string;

const pad = (n: number) => String(n).padStart(2, "0");

/** A day stays as it is; a date-time gives the day in the phone's time zone, like formatClock. */
function localDay(value: string): string {
  const date = new Date(value);
  if (value.length <= 10 || Number.isNaN(date.getTime())) return value.slice(0, 10);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "2026-11-18" or an ISO date-time -> "18/11/2026" (digits 0-9 in every language). */
export function formatDate(value: string): string {
  const [y, m, d] = localDay(value).split("-");
  return y && m && d ? `${d}/${m}/${y}` : value;
}

/** 2800 -> "2 800". The space does not break, so the number stays whole in Arabic text too. */
export function formatAmount(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+$)/g, "\u00A0");
}

/** ISO date-time -> "HH:mm" in the phone's time zone. */
export function formatClock(iso: string): string {
  const date = new Date(iso);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Message time, as in the coach app: "14:05" today, "18/11 14:05" this year, "18/11/2025 14:05" before. */
export function formatChatStamp(iso: string, now: Date = new Date()): string {
  const day = formatDate(iso);
  if (day === formatDate(now.toISOString())) return formatClock(iso);
  return `${day.endsWith(`/${now.getFullYear()}`) ? day.slice(0, 5) : day} ${formatClock(iso)}`;
}

/** "Saturday 18:00 (Azal), Wednesday 17:30 (Azal)" in the app language. */
export function formatGroupSlots(t: Translate, slots: MemberGroupOption["slots"]): string {
  return slots
    .map((slot) =>
      [slot.day ? t(`days.${slot.day}`) : "", slot.time, slot.location ? `(${slot.location})` : ""]
        .filter(Boolean)
        .join(" ")
    )
    .join(", ");
}

/** "2027-01-02" -> "Samedi 2 janvier" (weekday) or "2 janvier 2027" (year), in the app language. */
export function formatLongDate(t: Translate, value: string, show: "weekday" | "year"): string {
  const date = new Date(`${localDay(value)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  const day = date.getUTCDate() === 1 ? t("date.first") : String(date.getUTCDate());
  const text = `${day} ${t(`months.${date.getUTCMonth() + 1}`)}`;
  return show === "year"
    ? `${text} ${date.getUTCFullYear()}`
    : `${t(`days.${MEMBER_WEEK_DAYS[(date.getUTCDay() + 6) % 7]}`)} ${text}`;
}
